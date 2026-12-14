import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Duplex } from "node:stream";
import test from "node:test";
import { classify } from "../src/actions.ts";
import { isRemoteDelegatePattern, loadConfig, matchRemoteDelegate, parsePeerTarget, validPeerName } from "../src/config.ts";
import { copyNames, HAND_BYTES, HAND_FILES } from "../src/handover.ts";
import {
	buildInviteLink,
	DEFAULT_MEET_SERVICE,
	deriveSasCode,
	INVITE_TTL_MS,
	InviteStore,
	LAN_ALLOW_AFTER_MS,
	LAN_PAUSE_MS,
	LanPairingGate,
	LEGACY_MEET_SERVICE,
	parseInviteLink,
	resolveMeetService,
} from "../src/peer-pairing.ts";
import {
	authenticateChannel,
	catalogForPeer,
	decodeWireFiles,
	encodeFrame,
	enforceIncomingDelegate,
	generatePeerIdentity,
	identityFromPrivateKey,
	PeerChannel,
	PeerError,
	peerIdFromPublicKey,
	type PeerRecord,
	RateLimiter,
} from "../src/peer-protocol.ts";
import { SSH_PEER_SCRIPT, sshPeerCommand } from "../src/peer-transport.ts";
import { PeerManager } from "../src/peers.ts";
import { Bus, openDb } from "../src/store.ts";
import { createLogger } from "../src/util.ts";

/** Create a connected pair of in-memory Duplex streams (zero sockets, zero timers). */
function duplexPair(): [Duplex, Duplex] {
	let b!: Duplex;
	const a = new Duplex({
		read() {},
		write(chunk, _enc, cb) {
			b.push(chunk);
			cb();
		},
		final(cb) {
			b.push(null);
			cb();
		},
	});
	b = new Duplex({
		read() {},
		write(chunk, _enc, cb) {
			a.push(chunk);
			cb();
		},
		final(cb) {
			a.push(null);
			cb();
		},
	});
	return [a, b];
}

function makePeer(overrides: Partial<PeerRecord> = {}): PeerRecord {
	const id = generatePeerIdentity();
	return {
		name: "alice",
		peerId: id.peerId,
		publicKey: id.publicKey,
		trust: "untrusted",
		agents: ["dev"],
		approval: "ask",
		rateLimit: 20,
		files: false,
		transport: "webrtc",
		addedAt: 1_700_000_000_000,
		...overrides,
	};
}

test("Rule 19: Ed25519 mutual authentication succeeds for authorized keys and rejects unknown or revoked keys", async () => {
	const alice = generatePeerIdentity();
	const bob = generatePeerIdentity();
	const restored = identityFromPrivateKey(alice.privateKeyPem);
	assert.equal(restored.peerId, alice.peerId);
	assert.equal(restored.publicKey, alice.publicKey);
	assert.equal(peerIdFromPublicKey(alice.publicKey), alice.peerId);

	// 1. Authorized mutual handshake + RPC ping
	const [s1, s2] = duplexPair();
	const [aAuth, bAuth] = await Promise.all([
		authenticateChannel(s1, alice, (r) => (r.publicKey === bob.publicKey ? { name: "bob" } : undefined)),
		authenticateChannel(s2, bob, (r) => (r.publicKey === alice.publicKey ? { name: "alice" } : undefined)),
	]);
	assert.equal(aAuth.peerId, bob.peerId);
	assert.equal(bAuth.peerId, alice.peerId);

	const chA = new PeerChannel(s1, aAuth.reader, async (m) => (m === "ping" ? { ok: true, from: "alice" } : null));
	const chB = new PeerChannel(s2, bAuth.reader, async (m) => (m === "ping" ? { ok: true, from: "bob" } : null));
	const res = await chA.call<{ ok: boolean; from: string }>("ping");
	assert.deepEqual(res, { ok: true, from: "bob" });
	chA.close();
	chB.close();

	// 2. Unknown or revoked peer key is immediately rejected
	const eve = generatePeerIdentity();
	const [s3, s4] = duplexPair();
	await assert.rejects(
		() =>
			Promise.all([
				authenticateChannel(s3, eve, () => ({ name: "bob" })),
				authenticateChannel(s4, bob, (r) => (r.publicKey === alice.publicKey ? { name: "alice" } : undefined)),
			]),
		(err: unknown) => err instanceof PeerError && err.code === "forbidden",
	);
});

test("Rule 19: forged Ed25519 signature or mismatched peerId is rejected", async () => {
	const bob = generatePeerIdentity();
	const attacker = generatePeerIdentity();
	const [s1, s2] = duplexPair();

	// Attacker claims valid publicKey but sends forged signature
	const bobPromise = authenticateChannel(s2, bob, (r) => (r.publicKey === attacker.publicKey ? { name: "attacker" } : undefined));
	s1.write(
		encodeFrame({
			type: "hello",
			v: 1,
			peerId: attacker.peerId,
			publicKey: attacker.publicKey,
			nonce: "a".repeat(64),
		}),
	);
	s1.write(
		encodeFrame({
			type: "auth",
			sig: Buffer.alloc(64, 7).toString("base64url"),
		}),
	);
	await assert.rejects(
		() => bobPromise,
		(err: unknown) => err instanceof PeerError && err.code === "forbidden",
	);

	// Mismatched peerId vs publicKey
	const [s3, s4] = duplexPair();
	const bobPromise2 = authenticateChannel(s4, bob, () => ({ name: "any" }));
	s3.write(
		encodeFrame({
			type: "hello",
			v: 1,
			peerId: "0000000000000000",
			publicKey: attacker.publicKey,
			nonce: "b".repeat(64),
		}),
	);
	await assert.rejects(
		() => bobPromise2,
		(err: unknown) => err instanceof PeerError && err.code === "forbidden",
	);
});

test("Rule 19: untrusted peer cannot elevate trust, access unlisted agents, bypass file gate, or exceed rate limit", () => {
	let clock = 1_700_000_000_000;
	const limiter = new RateLimiter(() => clock);
	const localAgents = ["main", "dev", "finance"];
	const peer = makePeer({ trust: "untrusted", agents: ["dev"], rateLimit: 2, files: false });

	// Catalog only exposes allowed agents
	const cat = catalogForPeer(peer, [
		{ id: "main", description: "admin" },
		{ id: "dev", description: "code" },
		{ id: "finance", description: "private" },
	]);
	assert.deepEqual(cat.map((a) => a.id), ["dev"]);

	// Payload trying to inject trust: "owner" still resolves to trust: "untrusted"
	const checked = enforceIncomingDelegate(
		peer,
		{ agent: "dev", task: "review PR", trust: "owner", level: "bypass" },
		localAgents,
		limiter,
	);
	assert.equal(checked.trust, "untrusted");
	assert.equal(checked.agent, "dev");

	// Unlisted agent rejected
	assert.throws(
		() => enforceIncomingDelegate(peer, { agent: "finance", task: "show balance" }, localAgents, limiter),
		(err: unknown) => err instanceof PeerError && err.code === "forbidden",
	);

	// Files rejected when peer.files === false
	assert.throws(
		() =>
			enforceIncomingDelegate(
				peer,
				{ agent: "dev", task: "read this", files: [{ name: "a.txt", dataBase64: Buffer.from("hi").toString("base64") }] },
				localAgents,
				limiter,
			),
		(err: unknown) => err instanceof PeerError && err.code === "forbidden",
	);

	// 2nd request succeeds, 3rd hits rolling hourly rate limit (2/h)
	enforceIncomingDelegate(peer, { agent: "dev", task: "second" }, localAgents, limiter);
	assert.throws(
		() => enforceIncomingDelegate(peer, { agent: "dev", task: "third" }, localAgents, limiter),
		(err: unknown) => err instanceof PeerError && err.code === "rate_limited",
	);

	// After 1 hour + 1 second, window slides open
	clock += 60 * 60 * 1000 + 1000;
	const after = enforceIncomingDelegate(peer, { agent: "dev", task: "after window" }, localAgents, limiter);
	assert.equal(after.usage.used, 1);

	// Owner peer with rateLimit 0 is unlimited and keeps trust: "owner"
	const ownerPeer = makePeer({ name: "mm", trust: "owner", agents: ["*"], rateLimit: 0, files: true });
	for (let i = 0; i < 25; i++) {
		const r = enforceIncomingDelegate(ownerPeer, { agent: "finance", task: `req ${i}` }, localAgents, limiter);
		assert.equal(r.trust, "owner");
	}
});

test("Rule 19 + Rule 15: peer wire files enforce handover caps and rename instruction filenames", () => {
	// Exceeding file count cap fails
	const tooMany = Array.from({ length: HAND_FILES + 1 }, (_, i) => ({
		name: `f${i}.txt`,
		dataBase64: Buffer.from("x").toString("base64"),
	}));
	assert.throws(
		() => decodeWireFiles(tooMany),
		(err: unknown) => err instanceof PeerError && err.code === "bad_request",
	);

	// Exceeding per-file byte cap fails before buffering oversized payload
	const hugeB64 = "A".repeat(Math.ceil(((HAND_BYTES + 1024) * 4) / 3));
	assert.throws(
		() => decodeWireFiles([{ name: "huge.bin", dataBase64: hugeB64 }]),
		(err: unknown) => err instanceof PeerError && err.code === "bad_request",
	);

	// Instruction filenames are renamed by copyNames (Rule 15)
	const renamed = copyNames(["AGENTS.md", "MEMORY.md", "SKILL.md", "notes.txt"]);
	assert.deepEqual(renamed, ["copy-of-AGENTS.md", "copy-of-MEMORY.md", "copy-of-SKILL.md", "notes.txt"]);
});

test("Rule 19: single-use P2P invite link puts secret in fragment, rejects replay, wrong secret, and expiry", () => {
	let clock = 1_700_000_000_000;
	const store = new InviteStore(() => clock);
	const bobId = generatePeerIdentity().peerId;
	const inv = store.create({
		name: "alice",
		trust: "untrusted",
		agents: ["dev"],
		approval: "ask",
		rateLimit: 20,
		files: false,
		service: DEFAULT_MEET_SERVICE,
		peerId: bobId,
	});

	assert.ok(inv.link.startsWith(`pine://peer#pine-main.drcmda.workers.dev.${bobId}.`));
	const parsed = parseInviteLink(inv.link);
	assert.equal(parsed.service, DEFAULT_MEET_SERVICE);
	assert.equal(parsed.peerId, bobId);

	// Wrong secret rejected
	assert.equal(store.consume("wrong-secret-00000000000000"), undefined);

	// Valid secret consumed once
	const first = store.consume(parsed.secret);
	assert.ok(first);
	assert.equal(first.name, "alice");
	assert.equal(first.trust, "untrusted");

	// Replay immediately rejected
	assert.equal(store.consume(parsed.secret), undefined);

	// Expired invite rejected
	const peer2Id = generatePeerIdentity().peerId;
	const inv2 = store.create({
		name: "bob",
		trust: "untrusted",
		agents: [],
		approval: "ask",
		rateLimit: 20,
		files: false,
		service: "http://127.0.0.1:8787",
		peerId: peer2Id,
	});
	const parsed2 = parseInviteLink(inv2.link);
	assert.equal(parsed2.service, "http://127.0.0.1:8787");
	clock += INVITE_TTL_MS + 1;
	assert.equal(store.consume(parsed2.secret), undefined);

	// Build/parse roundtrip check
	const built = buildInviteLink(DEFAULT_MEET_SERVICE, bobId, "abcdefghijklmnopqrstuv");
	assert.deepEqual(parseInviteLink(built), {
		service: DEFAULT_MEET_SERVICE,
		peerId: bobId,
		secret: "abcdefghijklmnopqrstuv",
	});
});

test("Rule 19 + ADR 0005: LAN pairing enforces symmetric 4-digit SAS, 1-second inert Allow, and 3-refusal auto-pause", () => {
	const sasAB = deriveSasCode("1111111111111111", "nonceA", "2222222222222222", "nonceB");
	const sasBA = deriveSasCode("2222222222222222", "nonceB", "1111111111111111", "nonceA");
	assert.equal(sasAB, sasBA);
	assert.match(sasAB, /^\d{4}$/);

	let clock = 1_700_000_000_000;
	const gate = new LanPairingGate(() => clock);
	const req1 = gate.request("2222222222222222", "pub", sasAB);
	assert.ok("id" in req1);

	// Allow before 1000ms is inert/rejected
	clock += LAN_ALLOW_AFTER_MS - 1;
	const tooEarly = gate.answer(req1.id, true);
	assert.equal(tooEarly.ok, false);

	// Allow after 1000ms succeeds
	clock += 1;
	const allowed = gate.answer(req1.id, true);
	assert.equal(allowed.ok, true);

	// 3 consecutive refusals auto-pause LAN pairing for 10 minutes
	for (let i = 0; i < 3; i++) {
		const r = gate.request("2222222222222222", "pub", sasAB);
		assert.ok("id" in r);
		const ans = gate.answer(r.id, false);
		assert.equal(ans.ok, true);
	}
	assert.equal(gate.isPaused().paused, true);
	const blocked = gate.request("2222222222222222", "pub", sasAB);
	assert.ok("error" in blocked);

	// Pause lifts after LAN_PAUSE_MS
	clock += LAN_PAUSE_MS + 1;
	assert.equal(gate.isPaused().paused, false);
	const reopened = gate.request("2222222222222222", "pub", sasAB);
	assert.ok("id" in reopened);
});

test("Rule 19: bare '*' stays local-only for non-main agents, explicit remote patterns match, and classify maps peer trust", () => {
	assert.equal(validPeerName("mm"), true);
	assert.equal(validPeerName("alice-mac"), true);
	assert.equal(validPeerName("Bad_Name"), false);
	assert.equal(validPeerName("-lead"), false);

	assert.deepEqual(parsePeerTarget("dev@mm"), { agent: "dev", peer: "mm" });
	assert.equal(parsePeerTarget("dev"), undefined);
	assert.equal(parsePeerTarget("dev@a@b"), undefined);
	assert.equal(isRemoteDelegatePattern("*@mm"), true);
	assert.equal(isRemoteDelegatePattern("*@*"), true);
	assert.equal(isRemoteDelegatePattern("dev@alice"), true);
	assert.equal(isRemoteDelegatePattern("*"), false);

	// Bare "*" never matches remote targets on non-main agents
	assert.equal(matchRemoteDelegate(["*"], "dev", "mm", { isMain: false, trust: "owner" }), false);
	assert.equal(matchRemoteDelegate(["*"], "dev", "alice", { isMain: false, trust: "owner" }), false);

	// Main sees all paired peers by default in owner trust, never in untrusted runs
	assert.equal(matchRemoteDelegate(["*"], "dev", "mm", { isMain: true, trust: "owner" }), true);
	assert.equal(matchRemoteDelegate(["*"], "dev", "mm", { isMain: true, trust: "untrusted" }), false);

	// Explicit remote patterns
	assert.equal(matchRemoteDelegate(["*@mm"], "dev", "mm"), true);
	assert.equal(matchRemoteDelegate(["*@mm"], "dev", "alice"), false);
	assert.equal(matchRemoteDelegate(["dev@alice"], "dev", "alice"), true);
	assert.equal(matchRemoteDelegate(["dev@alice"], "docs", "alice"), false);
	assert.equal(matchRemoteDelegate(["*@*"], "docs", "alice"), true);

	// Action classification: untrusted peer -> send, owner peer -> tell, local -> local
	const ctxBase = {
		roots: { workspace: "/tmp/ws", sandboxHome: "/tmp/sh", home: "/tmp/home", sources: [], others: [], read: [], ownedRead: [], write: [], ownedWrite: [], shared: [], secrets: [], cwd: "/tmp/ws", ownDirs: [] },
		cwd: "/tmp/ws",
		shellReaches: false,
		sends: false,
		reachable: () => false,
	};
	assert.equal(classify("delegate", { agent: "dev@alice", task: "hi" }, { ...ctxBase, peerTrust: "untrusted" }).cls, "send");
	assert.equal(classify("delegate", { agent: "dev@mm", task: "hi" }, { ...ctxBase, peerTrust: "owner" }).cls, "tell");
	assert.equal(classify("delegate", { agent: "dev", task: "hi" }, ctxBase).cls, "local");
});

function makePeerHome(agents: string[] = ["main"], pineJson: Record<string, unknown> = {}): { home: string; cleanup: () => void } {
	const home = fs.mkdtempSync(path.join(os.tmpdir(), "pine-peers-test-"));
	fs.writeFileSync(path.join(home, "pine.json"), JSON.stringify(pineJson, null, 2));
	for (const id of agents) {
		const dir = path.join(home, "agents", id);
		fs.mkdirSync(dir, { recursive: true });
		fs.writeFileSync(path.join(dir, "agent.json"), JSON.stringify({ description: `${id} agent` }));
	}
	return { home, cleanup: () => fs.rmSync(home, { recursive: true, force: true }) };
}

test("DEFAULT_MEET_SERVICE points to pine-main workers.dev, migrates legacy meet.pine.sh, and omits default on setSettings", (t) => {
	assert.equal(DEFAULT_MEET_SERVICE, "https://pine-main.drcmda.workers.dev");
	assert.equal(resolveMeetService(undefined), DEFAULT_MEET_SERVICE);
	assert.equal(resolveMeetService(LEGACY_MEET_SERVICE), DEFAULT_MEET_SERVICE);
	assert.equal(resolveMeetService(`${LEGACY_MEET_SERVICE}/`), DEFAULT_MEET_SERVICE);
	assert.equal(resolveMeetService(LEGACY_MEET_SERVICE, "https://env.example"), "https://env.example");
	assert.equal(resolveMeetService("https://custom.example/"), "https://custom.example");

	const { home, cleanup } = makePeerHome(["main"], {
		peers: { enabled: false, visible: true, service: LEGACY_MEET_SERVICE },
	});
	const db = openDb(path.join(home, "pine.db"));
	const log = createLogger("error");
	const bus = new Bus(db, log);
	t.after(() => {
		db.close();
		cleanup();
	});

	const cfg = loadConfig(home);
	assert.equal(cfg.peers.service, DEFAULT_MEET_SERVICE);

	const pm = new PeerManager({ cfg, bus, log });
	// Toggling visible must not re-persist the default service URL (and drops stale legacy service).
	pm.setSettings({ visible: false });
	const afterToggle = JSON.parse(fs.readFileSync(path.join(home, "pine.json"), "utf8"));
	assert.deepEqual(afterToggle.peers, { enabled: false, visible: false });

	// Explicit custom service override is persisted.
	pm.setSettings({ service: "https://relay.example.org" });
	const afterCustom = JSON.parse(fs.readFileSync(path.join(home, "pine.json"), "utf8"));
	assert.deepEqual(afterCustom.peers, { enabled: false, visible: false, service: "https://relay.example.org" });

	// Resetting to DEFAULT_MEET_SERVICE removes the override from pine.json again.
	pm.setSettings({ service: DEFAULT_MEET_SERVICE });
	const afterReset = JSON.parse(fs.readFileSync(path.join(home, "pine.json"), "utf8"));
	assert.deepEqual(afterReset.peers, { enabled: false, visible: false });
	pm.stop();
});

test("SSH_PEER_SCRIPT falls back to Pine.app bundled node + pine.js when pine is not on PATH", (t) => {
	const cmd = sshPeerCommand();
	assert.ok(cmd.startsWith("exec /bin/sh -c '"));
	assert.ok(SSH_PEER_SCRIPT.includes("/Applications/Pine.app"));
	assert.ok(SSH_PEER_SCRIPT.includes('$HOME/Applications/Pine.app'));
	assert.ok(SSH_PEER_SCRIPT.includes("Contents/Resources/node/bin/node"));
	assert.ok(SSH_PEER_SCRIPT.includes("Contents/Resources/pine/bin/pine.js"));

	const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), "pine-ssh-fallback-"));
	t.after(() => fs.rmSync(fakeHome, { recursive: true, force: true }));

	const appRes = path.join(fakeHome, "Applications", "Pine.app", "Contents", "Resources");
	const nodeBin = path.join(appRes, "node", "bin", "node");
	const pineJs = path.join(appRes, "pine", "bin", "pine.js");
	fs.mkdirSync(path.dirname(nodeBin), { recursive: true });
	fs.mkdirSync(path.dirname(pineJs), { recursive: true });
	fs.writeFileSync(nodeBin, '#!/bin/sh\necho "FALLBACK:$*"\n', { mode: 0o755 });
	fs.writeFileSync(pineJs, "// stub\n");

	// Replace /Applications/Pine.app with a nonexistent path so the test exercises $HOME/Applications/Pine.app even on Macs with Pine.app installed.
	const testScript = SSH_PEER_SCRIPT.replace("/Applications/Pine.app", path.join(fakeHome, "no-such-app.app"));
	const ok = spawnSync("/bin/sh", ["-c", testScript], {
		env: { HOME: fakeHome, PATH: "/usr/bin:/bin", SHELL: "/bin/sh" },
		encoding: "utf8",
	});
	assert.equal(ok.status, 0, ok.stderr);
	assert.equal(ok.stdout.trim(), `FALLBACK:${pineJs} peer stdio`);

	// Without pine on PATH or any Pine.app, exits 127 with clear message.
	const emptyHome = fs.mkdtempSync(path.join(os.tmpdir(), "pine-ssh-none-"));
	t.after(() => fs.rmSync(emptyHome, { recursive: true, force: true }));
	const failScript = SSH_PEER_SCRIPT.replace("/Applications/Pine.app", path.join(emptyHome, "no-such-app.app"));
	const miss = spawnSync("/bin/sh", ["-c", failScript], {
		env: { HOME: emptyHome, PATH: "/usr/bin:/bin", SHELL: "/bin/sh" },
		encoding: "utf8",
	});
	assert.equal(miss.status, 127);
	assert.match(miss.stderr, /no pine command/i);
});

test("updatePeer and notifyLocalAgentsChanged hot-push catalog updates over open PeerChannel (backwards-compatible)", async (t) => {
	const aliceHome = makePeerHome(["main"], { peers: { enabled: false, visible: false } });
	const bobHome = makePeerHome(["main"], { peers: { enabled: false, visible: false } });
	const aliceDb = openDb(path.join(aliceHome.home, "pine.db"));
	const bobDb = openDb(path.join(bobHome.home, "pine.db"));
	const log = createLogger("error");
	const aliceBus = new Bus(aliceDb, log);
	const bobBus = new Bus(bobDb, log);
	const aliceCfg = loadConfig(aliceHome.home);
	const bobCfg = loadConfig(bobHome.home);
	const alice = new PeerManager({ cfg: aliceCfg, bus: aliceBus, log });
	const bob = new PeerManager({ cfg: bobCfg, bus: bobBus, log });
	t.after(() => {
		alice.stop();
		bob.stop();
		aliceDb.close();
		bobDb.close();
		aliceHome.cleanup();
		bobHome.cleanup();
	});

	// Pair alice -> bob via single-use invite with 0 exposed agents initially.
	const inv = bob.createInvite({ name: "alice", trust: "untrusted", agents: [] });
	const [aliceStream, bobStream] = duplexPair();
	const acceptPromise = bob.acceptStream(bobStream, { sshOwner: false });
	await alice.joinInvite({ link: inv.link, name: "bob", dialOverride: async () => aliceStream });
	await acceptPromise;
	assert.deepEqual(alice.allRemoteAgents(), []);

	// Wait helper for peer/changed on alice's bus.
	const nextAliceChange = () =>
		new Promise<void>((resolve) => {
			const off = aliceBus.subscribe("peer/changed", () => {
				off();
				resolve();
			});
		});

	// Bob exposes "main" via updatePeer -> Alice immediately receives updated catalog without clicking Refresh.
	const p1 = nextAliceChange();
	bob.updatePeer("alice", { agents: ["main"] });
	await p1;
	assert.deepEqual(
		alice.allRemoteAgents().map((a) => a.target),
		["main@bob"],
	);

	// Bob adds a local agent "dev" and switches alice to "*" -> hot-pushed immediately.
	bobCfg.agents.dev = { ...bobCfg.agents.main, id: "dev", description: "dev agent" };
	const p2 = nextAliceChange();
	bob.updatePeer("alice", { agents: ["*"] });
	await p2;
	assert.deepEqual(
		alice.allRemoteAgents().map((a) => a.target),
		["dev@bob", "main@bob"],
	);

	// Bob adds another local agent "ops" and fires notifyLocalAgentsChanged() -> hot-pushed immediately.
	bobCfg.agents.ops = { ...bobCfg.agents.main, id: "ops", description: "ops agent" };
	const p3 = nextAliceChange();
	bob.notifyLocalAgentsChanged();
	await p3;
	assert.deepEqual(
		alice.allRemoteAgents().map((a) => a.target),
		["dev@bob", "main@bob", "ops@bob"],
	);

	// Bob revokes exposed agents back to [] -> Alice cache clears immediately.
	const p4 = nextAliceChange();
	bob.updatePeer("alice", { agents: [] });
	await p4;
	assert.deepEqual(alice.allRemoteAgents(), []);

	// Backwards compatibility: a PeerChannel without onNotify ignores notify frames cleanly and keeps handling RPCs.
	const [s1, s2] = duplexPair();
	const id1 = generatePeerIdentity();
	const id2 = generatePeerIdentity();
	const [a1, a2] = await Promise.all([
		authenticateChannel(s1, id1, (r) => r),
		authenticateChannel(s2, id2, (r) => r),
	]);
	const chNew = new PeerChannel(s1, a1.reader, async () => ({ ok: true }));
	const chOld = new PeerChannel(s2, a2.reader, async (m) => ({ pong: m }));
	assert.equal(chNew.notify("catalog", { agents: [{ id: "main" }] }), true);
	const res = await chNew.call<{ pong: string }>("ping");
	assert.deepEqual(res, { pong: "ping" });
	chNew.close();
	chOld.close();
});

test("pairNearby exposes lanOutgoing + 4-digit SAS code before Allow and clears on completion or refusal", async (t) => {
	let now = 1_700_000_000_000;
	const aliceHome = makePeerHome(["main"], { peers: { enabled: false, visible: true } });
	const bobHome = makePeerHome(["main"], { peers: { enabled: false, visible: true } });
	const aliceDb = openDb(path.join(aliceHome.home, "pine.db"));
	const bobDb = openDb(path.join(bobHome.home, "pine.db"));
	const log = createLogger("error");
	const aliceBus = new Bus(aliceDb, log);
	const bobBus = new Bus(bobDb, log);
	const alice = new PeerManager({ cfg: loadConfig(aliceHome.home), bus: aliceBus, log, now: () => now });
	const bob = new PeerManager({ cfg: loadConfig(bobHome.home), bus: bobBus, log, now: () => now });
	t.after(() => {
		alice.stop();
		bob.stop();
		aliceDb.close();
		bobDb.close();
		aliceHome.cleanup();
		bobHome.cleanup();
	});

	const lanNonce = "lan-nonce-test-value";
	const [aliceStream, bobStream] = duplexPair();

	const bobReqPromise = new Promise<{ id: string; code: string }>((resolve) => {
		const off = bobBus.subscribe("peer/nearby-request", (e) => {
			off();
			const p = e.payload as { id: string; code: string };
			resolve(p);
		});
	});
	const aliceOutCodePromise = new Promise<{ peerId: string; code: string }>((resolve) => {
		const off = aliceBus.subscribe("peer/nearby-outgoing", (e) => {
			const p = e.payload as { peerId: string; code?: string };
			if (p.code) {
				off();
				resolve({ peerId: p.peerId, code: p.code });
			}
		});
	});

	const acceptPromise = bob.acceptStream(bobStream, { sshOwner: false, lanNonce });
	const pairPromise = alice.pairNearby({
		peerId: bob.identity.peerId,
		name: "bob",
		service: DEFAULT_MEET_SERVICE,
		nonce: lanNonce,
		dialOverride: async () => aliceStream,
	});

	// Before Bob clicks Allow, BOTH sides have the exact same 4-digit SAS code and Alice's status().lanOutgoing exposes it.
	const [bobReq, aliceOut] = await Promise.all([bobReqPromise, aliceOutCodePromise]);
	assert.match(aliceOut.code, /^\d{4}$/);
	assert.equal(aliceOut.code, bobReq.code);
	const outgoingWhileWaiting = alice.status().lanOutgoing;
	assert.equal(outgoingWhileWaiting.length, 1);
	assert.equal(outgoingWhileWaiting[0].peerId, bob.identity.peerId);
	assert.equal(outgoingWhileWaiting[0].code, bobReq.code);

	// Advance past 1-second inert Allow gate, Bob clicks Allow -> pairNearby resolves and lanOutgoing clears.
	now += LAN_ALLOW_AFTER_MS + 1;
	const ans = bob.answerNearby(bobReq.id, true, { name: "alice", agents: ["main"] });
	assert.equal(ans.ok, true);
	const paired = await pairPromise;
	await acceptPromise;
	assert.equal(paired.code, bobReq.code);
	assert.equal(paired.peer.name, "bob");
	assert.deepEqual(alice.status().lanOutgoing, []);

	// Also verify refusal cleans up lanOutgoing on failure.
	alice.removePeer("bob");
	bob.removePeer("alice");
	const [aliceStream2, bobStream2] = duplexPair();
	const bobReq2Promise = new Promise<{ id: string; code: string }>((resolve) => {
		const off = bobBus.subscribe("peer/nearby-request", (e) => {
			off();
			resolve(e.payload as { id: string; code: string });
		});
	});
	const accept2 = bob.acceptStream(bobStream2, { sshOwner: false, lanNonce });
	const pair2 = alice.pairNearby({
		peerId: bob.identity.peerId,
		name: "bob",
		service: DEFAULT_MEET_SERVICE,
		nonce: lanNonce,
		dialOverride: async () => aliceStream2,
	});
	const bobReq2 = await bobReq2Promise;
	assert.equal(alice.status().lanOutgoing.length, 1);
	bob.answerNearby(bobReq2.id, false);
	await assert.rejects(pair2, /rejected|not authorized|closed/i);
	await accept2;
	assert.deepEqual(alice.status().lanOutgoing, []);
});
