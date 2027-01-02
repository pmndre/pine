// Tier 1 security invariant tests for standalone P2P surface sharing (Canvas, Design, Board, Artifacts).
// Pure Node, in-memory Duplex streams, injectable clock — zero network sockets, zero timers.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Duplex } from "node:stream";
import { describe, it } from "node:test";
import { ArtifactStore } from "../src/artifacts.ts";
import { Boards } from "../src/boards.ts";
import type { CanvasDoc, SharedDesignPin, SharedDesignSnapshot } from "../src/canvas.ts";
import { parseLiveShareLink, type ShareRole, type ShareTarget } from "../src/live-links.ts";
import { authenticateChannel, generatePeerIdentity, PeerChannel, PeerError } from "../src/peer-protocol.ts";
import { type GuestSnapshot, type ShareDataProvider, ShareManager } from "../src/shares.ts";
import { Bus, openDb } from "../src/store.ts";
import type { Task, TranscriptEntry } from "../src/types.ts";
import { createLogger } from "../src/util.ts";

const isForbidden = (e: unknown): boolean => e instanceof PeerError && e.code === "forbidden";

function duplexPair(): [Duplex, Duplex] {
	let a!: Duplex;
	let b!: Duplex;
	a = new Duplex({
		read() {},
		write(chunk, _enc, cb) {
			if (!b.destroyed) b.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
			cb();
		},
		final(cb) {
			if (!b.destroyed) b.push(null);
			cb();
		},
		destroy(err, cb) {
			if (!b.destroyed) b.destroy();
			cb(err);
		},
	});
	b = new Duplex({
		read() {},
		write(chunk, _enc, cb) {
			if (!a.destroyed) a.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
			cb();
		},
		final(cb) {
			if (!a.destroyed) a.push(null);
			cb();
		},
		destroy(err, cb) {
			if (!a.destroyed) a.destroy();
			cb(err);
		},
	});
	return [a, b];
}

function makeFixture() {
	const dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "pine-share-targets-test-"));
	let now = 1_700_000_000_000;
	const db = openDb(dir);
	const bus = new Bus(db, createLogger("error", "bus", () => {}));
	const boards = new Boards(db);
	const artifacts = new ArtifactStore({ dir: path.join(dir, "artifacts"), now: () => now });

	// Private conversation transcript that must NEVER leak through standalone surface shares.
	const tasks: Task[] = [
		{
			id: 1,
			agent: "dev",
			session: "sess-1",
			kind: "prompt",
			prompt: "PRIVATE_CONVERSATION_PROMPT",
			status: "done",
			priority: 5,
			created: now,
			result: "PRIVATE_CONVERSATION_REPLY",
			hops: 0,
			depth: 0,
			meta: {},
		},
	];
	const transcripts = new Map<number, TranscriptEntry[]>([
		[
			1,
			[
				{ kind: "user", text: "PRIVATE_CONVERSATION_PROMPT" },
				{ kind: "text", text: "PRIVATE_CONVERSATION_REPLY" },
			],
		],
	]);

	// Two canvases in the same conversation (target + sibling).
	const canvases = new Map<string, CanvasDoc>([
		[
			"app-1",
			{
				id: "app-1",
				title: "Shared App",
				html: "<h1>Shared App</h1>",
				version: 1,
				versions: [],
				rev: 1,
				state: { count: 0 },
				errors: [],
				errorCount: 0,
				updatedBy: { id: "host", kind: "host", name: "Host" },
				updatedAt: now,
			},
		],
		[
			"secret-app",
			{
				id: "secret-app",
				title: "Sibling Secret App",
				html: "<h1>SECRET</h1>",
				version: 1,
				versions: [],
				rev: 1,
				state: { secret: "DO_NOT_LEAK" },
				errors: [],
				errorCount: 0,
				updatedBy: { id: "host", kind: "host", name: "Host" },
				updatedAt: now,
			},
		],
	]);

	// Session design + Agent-scoped design.
	const designPins = new Map<string, SharedDesignPin[]>([
		["session:mockups", [{ id: "p-host", file: "home.html", x: 0.25, y: 0.5, note: "Host pin", at: now }]],
		["agent:brand-kit", []],
	]);

	const makeDesignSnapshot = (workspace: string, scope: "session" | "agent"): SharedDesignSnapshot | undefined => {
		const key = `${scope}:${workspace}`;
		if (!designPins.has(key)) return undefined;
		return {
			workspace,
			scope,
			name: workspace === "brand-kit" ? "Brand Kit" : "Mockups",
			activeFile: "home.html",
			frames: [{ file: "home.html", label: "Home", kind: "html", x: 0, y: 0, width: 800, height: 600, html: "<main>Hi</main>" }],
			pins: [...(designPins.get(key) ?? [])],
			updatedAt: now,
		};
	};

	// Boards: local target board, local sibling board, and agent-scoped board.
	const localBoard = boards.ensure("local", "dev", "sess-1", "sprint");
	const siblingBoard = boards.ensure("local", "dev", "sess-1", "private-board");
	const agentBoard = boards.ensure("agent", "dev", "", "release-train");

	// Artifacts: one attached to localBoard, one unattached conversation artifact, one on siblingBoard, one on agentBoard.
	const boardArt = artifacts.stageFromBuffer(Buffer.from("BOARD_FILE_CONTENT"), {
		name: "spec.txt",
		mediaType: "text/plain",
		scope: { kind: "conversation", agent: "dev", session: "sess-1" },
	});
	const unattachedArt = artifacts.stageFromBuffer(Buffer.from("UNATTACHED_SECRET"), {
		name: "secret.txt",
		mediaType: "text/plain",
		scope: { kind: "conversation", agent: "dev", session: "sess-1" },
	});
	const siblingArt = artifacts.stageFromBuffer(Buffer.from("SIBLING_BOARD_SECRET"), {
		name: "sibling.txt",
		mediaType: "text/plain",
		scope: { kind: "conversation", agent: "dev", session: "sess-1" },
	});
	const agentBoardArt = artifacts.stageFromBuffer(Buffer.from("AGENT_BOARD_FILE"), {
		name: "release.txt",
		mediaType: "text/plain",
		scope: { kind: "agent-board", agent: "dev", board: "release-train" },
	});

	const toRef = (rec: typeof boardArt) => ({
		id: rec.id,
		name: rec.name,
		mediaType: rec.mediaType,
		bytes: rec.bytes,
		sha256: rec.sha256,
	});
	boards.post(localBoard, { kind: "task", text: "Ship feature", by: "owner", trust: "owner", artifacts: [toRef(boardArt)] });
	boards.post(siblingBoard, { kind: "task", text: "Sibling secret task", by: "owner", trust: "owner", artifacts: [toRef(siblingArt)] });
	boards.post(agentBoard, { kind: "task", text: "Cut release", by: "owner", trust: "owner", artifacts: [toRef(agentBoardArt)] });

	const hostId = generatePeerIdentity();
	const ownerPeerId = generatePeerIdentity();

	// Safe host workspace for zero-copy local file & folder deliverables + forbidden host directory.
	const safeDir = path.join(dir, "safe-workspace");
	const forbiddenDir = path.join(dir, "closed-pine-config");
	fs.mkdirSync(path.join(safeDir, "release-pack", "sub"), { recursive: true });
	fs.mkdirSync(forbiddenDir, { recursive: true });
	const localFilePath = path.join(safeDir, "demo.txt");
	fs.writeFileSync(localFilePath, "ZERO_COPY_LOCAL_FILE");
	const localFolderPath = path.join(safeDir, "release-pack");
	fs.writeFileSync(path.join(localFolderPath, "sub", "readme.txt"), "FOLDER_ENTRY_CONTENT");
	const forbiddenFilePath = path.join(forbiddenDir, "token.txt");
	fs.writeFileSync(forbiddenFilePath, "CLOSED_DAEMON_SECRET");
	try {
		fs.symlinkSync(forbiddenFilePath, path.join(localFolderPath, "escape-link.txt"));
	} catch {
		// Symlinks may be unavailable on some platforms; test checks presence before asserting.
	}

	const localFileArt = artifacts.registerLocal({
		name: "demo.txt",
		kind: "file",
		localPath: localFilePath,
		mediaType: "text/plain",
		bytes: Buffer.byteLength("ZERO_COPY_LOCAL_FILE"),
		agent: "dev",
		session: "sess-1",
	});
	const localFolderArt = artifacts.registerLocal({
		name: "release-pack",
		kind: "folder",
		localPath: localFolderPath,
		mediaType: "inode/directory",
		bytes: Buffer.byteLength("FOLDER_ENTRY_CONTENT"),
		fileCount: 1,
		entries: [{ name: "sub/readme.txt", bytes: Buffer.byteLength("FOLDER_ENTRY_CONTENT") }],
		agent: "dev",
		session: "sess-1",
	});
	const forbiddenLocalArt = artifacts.registerLocal({
		name: "token.txt",
		kind: "file",
		localPath: forbiddenFilePath,
		mediaType: "text/plain",
		bytes: Buffer.byteLength("CLOSED_DAEMON_SECRET"),
		agent: "dev",
		session: "sess-1",
	});

	const provider: ShareDataProvider = {
		hasAgent: (a) => a === "dev",
		agentMeta: (a) => ({ id: a, color: "#4f86f7" }),
		conversationInfo: (agent, session) => (agent === "dev" && session === "sess-1" ? { session, name: "Private Dev Chat" } : undefined),
		listTasks: (agent, session) => tasks.filter((t) => t.agent === agent && t.session === session),
		transcript: (id) => {
			const task = tasks.find((t) => t.id === id);
			return task ? { task, entries: transcripts.get(id) ?? [] } : undefined;
		},
		liveEvents: () => ({ events: [], running: [] }),
		taskImage: () => undefined,
		toolImage: () => undefined,
		hostName: () => "Host Mac",
		boards,
		peerTrust: (peerId) => ({ owner: peerId === ownerPeerId.peerId, peerName: "Owner Mac", files: true }),
		isSafeLocalArtifactPath: (filePath, _agent) => {
			const realSafe = fs.realpathSync(safeDir);
			try {
				const real = fs.realpathSync(filePath);
				return real === realSafe || real.startsWith(realSafe + path.sep);
			} catch {
				return false;
			}
		},
		canvasState: () => ({
			open: true,
			activeId: "app-1",
			items: [...canvases.values()].map((c) => ({
				id: c.id,
				title: c.title,
				version: c.version,
				rev: c.rev,
				errorCount: c.errorCount,
				updatedBy: c.updatedBy,
				updatedAt: c.updatedAt,
			})),
		}),
		canvasGet: (_a, _s, id) => canvases.get(id),
		canvasPatch: (_a, _s, opts) => {
			const doc = canvases.get(opts.id);
			if (!doc) throw new Error("missing canvas");
			for (const op of opts.ops) {
				if (op.op === "set" && typeof op.path === "string") doc.state[op.path] = op.value;
			}
			doc.rev += 1;
			return { id: doc.id, rev: doc.rev, state: { ...doc.state } };
		},
		designSnapshot: (_a, _s, target) => {
			if (!target) return makeDesignSnapshot("mockups", "session");
			return makeDesignSnapshot(target.workspace, target.scope);
		},
		designAddGuestPin: (_a, _s, opts) => {
			const key = `${opts.scope}:${opts.workspace}`;
			const list = designPins.get(key);
			if (!list) throw new Error("unknown design workspace");
			if (opts.file !== "home.html") throw new Error(`frame "${opts.file}" not found`);
			const pin: SharedDesignPin = {
				id: `gp-${list.length + 1}`,
				file: opts.file,
				x: opts.x,
				y: opts.y,
				note: opts.note,
				at: now,
				author: opts.author,
				...(opts.authorColor ? { authorColor: opts.authorColor } : {}),
			};
			list.push(pin);
			return pin;
		},
	};

	const shares = new ShareManager({ dataDir: dir, bus, artifacts, now: () => now, provider });

	const openStreams: Duplex[] = [];
	const connect = async (opts: {
		secret: string;
		identity?: ReturnType<typeof generatePeerIdentity>;
		device?: string;
		onNotify?: (method: string, params: unknown) => void;
	}) => {
		const guestId = opts.identity ?? generatePeerIdentity();
		const [c, s] = duplexPair();
		openStreams.push(c, s);
		let grantId = "";
		const server = (async () => {
			const auth = await authenticateChannel(s, hostId, (ri) => shares.prepareGuestAuth(ri));
			const grant = shares.commitGuestAuth(auth.meta);
			grantId = grant.id;
			shares.attachGuestChannel(grant, s, auth.reader);
		})();
		server.catch(() => {});
		const auth = await authenticateChannel(
			c,
			guestId,
			() => ({ accept: true, peerId: hostId.peerId, publicKey: hostId.publicKey }),
			{ purpose: "share", shareSecret: opts.secret, device: opts.device ?? "Guest Browser" },
		);
		await server;
		const channel = new PeerChannel(c, auth.reader, async () => undefined, opts.onNotify);
		return { channel, grantId, guestId };
	};

	return {
		dir,
		db,
		bus,
		boards,
		artifacts,
		canvases,
		shares,
		hostId,
		ownerPeerId,
		boardArt,
		unattachedArt,
		siblingArt,
		agentBoardArt,
		localFileArt,
		localFolderArt,
		forbiddenLocalArt,
		localFolderPath,
		advanceMs: (ms: number) => {
			now += ms;
		},
		connect,
		cleanup: () => {
			for (const s of openStreams) if (!s.destroyed) s.destroy();
			shares.stop();
			db.close();
			fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
		},
	};
}

describe("Standalone P2P surface sharing security invariants (Tier 1)", () => {
	it("Canvas standalone share: zero chat leakage, strict canvasId confinement, viewer vs interact", async () => {
		const f = makeFixture();
		try {
			const target: ShareTarget = { kind: "canvas", canvasId: "app-1" };
			const inv = f.shares.createInvite("dev", "sess-1", {
				service: "https://pine.example",
				peerId: f.hostId.peerId,
				role: "viewer",
				target,
			});
			assert.equal(inv.expiresAt, 0, "standalone surface invites default to permanent (expiresAt: 0)");
			const secret = parseLiveShareLink(inv.link)!.secret;

			const received: Array<{ method: string; params: unknown }> = [];
			const { channel, grantId } = await f.connect({
				secret,
				onNotify: (method, params) => received.push({ method, params }),
			});

			const snap = (await channel.call("share.snapshot", {})) as GuestSnapshot;
			assert.deepEqual(snap.target, target);
			assert.deepEqual(snap.turns, [], "must never leak conversation turns");
			assert.equal(snap.canvas?.items.length, 1);
			assert.equal(snap.canvas?.items[0]?.id, "app-1");

			// Target canvas readable; sibling canvas forbidden.
			const docRes = (await channel.call("share.canvas_get", { id: "app-1" })) as { doc: CanvasDoc };
			assert.equal(docRes.doc.id, "app-1");
			await assert.rejects(() => channel.call("share.canvas_get", { id: "secret-app" }), isForbidden);

			// Chat, write, send, design, board, media all strictly forbidden.
			for (const [method, params] of [
				["share.post", { text: "hello" }],
				["share.ask", { agent: "dev", text: "hi" }],
				["share.canvas_write", { id: "app-1", html: "<h1>pwn</h1>" }],
				["share.canvas_send", { id: "app-1", text: "ping agent" }],
				["share.design_get", {}],
				["share.board_list", {}],
				["share.board_read", { board: "sprint" }],
				["share.media", { ref: "task:1:0" }],
			] as const) {
				await assert.rejects(() => channel.call(method, params), isForbidden, `${method} must be forbidden`);
			}

			// Viewer cannot patch state.
			await assert.rejects(() => channel.call("share.canvas_patch", { id: "app-1", ops: [{ op: "set", path: "count", value: 1 }] }), isForbidden);

			// Upgrade grant live to "interact": canvas_patch allowed ONLY on target canvas; chat/write still forbidden.
			f.shares.updateGrantRole(grantId, "interact");
			const patched = (await channel.call("share.canvas_patch", {
				id: "app-1",
				ops: [{ op: "set", path: "count", value: 42 }],
			})) as { rev: number; state: Record<string, unknown> };
			assert.equal(patched.state.count, 42);
			await assert.rejects(() => channel.call("share.canvas_patch", { id: "secret-app", ops: [{ op: "set", path: "x", value: 1 }] }), isForbidden);
			await assert.rejects(() => channel.call("share.canvas_write", { id: "app-1", html: "<h1>no</h1>" }), isForbidden);
			await assert.rejects(() => channel.call("share.post", { text: "still no" }), isForbidden);

			// Bus conversation events must NOT push share.event to standalone canvas guests.
			f.bus.publish("agent/dev/sess-1/message", { text: "SECRET_LIVE_MESSAGE" });
			assert.equal(received.some((m) => m.method === "share.event"), false);

			// Sibling canvas change notifications must NOT leak to this guest.
			f.shares.notifyCanvasChanged("dev", "sess-1", { kind: "state", id: "secret-app", rev: 2, state: { secret: "LEAK" }, by: { id: "host", kind: "host", name: "Host" } });
			assert.equal(received.some((m) => m.method === "share.canvas"), false);
		} finally {
			f.cleanup();
		}
	});

	it("Design standalone share (session & agent-scoped): zero chat leakage, viewer vs interact guest pins", async () => {
		const f = makeFixture();
		try {
			// Agent-scoped design works with empty session.
			const target: ShareTarget = { kind: "design", workspace: "brand-kit", scope: "agent" };
			const inv = f.shares.createInvite("dev", "", {
				service: "https://pine.example",
				peerId: f.hostId.peerId,
				role: "viewer",
				target,
			});
			const secret = parseLiveShareLink(inv.link)!.secret;
			const { channel, grantId } = await f.connect({ secret, device: "Designer Alice" });

			const snap = (await channel.call("share.snapshot", {})) as GuestSnapshot;
			assert.deepEqual(snap.target, target);
			assert.deepEqual(snap.turns, []);
			assert.equal(snap.hasDesign, true);
			assert.equal(snap.canvas, undefined);
			assert.equal(snap.boards, undefined);

			// Viewer can read target design, cannot drop pin, cannot touch chat/canvas/board.
			const got = (await channel.call("share.design_get", {})) as { snapshot: SharedDesignSnapshot };
			assert.equal(got.snapshot.workspace, "brand-kit");
			await assert.rejects(() => channel.call("share.design_pin", { file: "home.html", x: 0.4, y: 0.6, note: "Fix padding" }), isForbidden);
			await assert.rejects(() => channel.call("share.post", { text: "no" }), isForbidden);
			await assert.rejects(() => channel.call("share.canvas_list", {}), isForbidden);

			// Upgrade to "interact": can drop pin on valid frame, invalid frame rejected.
			f.shares.updateGrantRole(grantId, "interact");
			const added = (await channel.call("share.design_pin", {
				file: "home.html",
				x: 0.3,
				y: 0.7,
				note: "Bump contrast",
			})) as { pin: SharedDesignPin };
			assert.equal(added.pin.note, "Bump contrast");
			assert.equal(added.pin.author, "Designer Alice");

			const after = (await channel.call("share.design_get", {})) as { snapshot: SharedDesignSnapshot };
			assert.equal(after.snapshot.pins?.length, 1);
			assert.equal(after.snapshot.pins?.[0]?.note, "Bump contrast");

			await assert.rejects(
				() => channel.call("share.design_pin", { file: "nonexistent.html", x: 0.5, y: 0.5, note: "bad" }),
				PeerError,
			);
		} finally {
			f.cleanup();
		}
	});

	it("Board standalone share (local & agent-scoped): strict board/artifact confinement, viewer vs collaborator, never owner", async () => {
		const f = makeFixture();
		try {
			// Local board viewer: strictly confined to target board and artifacts attached to that board.
			const localTarget: ShareTarget = { kind: "board", board: "sprint", scope: "local" };
			const invViewer = f.shares.createInvite("dev", "sess-1", {
				service: "https://pine.example",
				peerId: f.hostId.peerId,
				role: "viewer",
				target: localTarget,
			});
			const viewerConn = await f.connect({ secret: parseLiveShareLink(invViewer.link)!.secret });

			const snap = (await viewerConn.channel.call("share.snapshot", {})) as GuestSnapshot;
			assert.deepEqual(snap.target, localTarget);
			assert.deepEqual(snap.turns, []);
			assert.equal(snap.boards?.length, 1);
			assert.equal(snap.boards?.[0]?.name, "sprint");

			// Can read target board and its attached artifact.
			const readRes = (await viewerConn.channel.call("share.board_read", { board: "sprint" })) as { items: Array<{ text: string }> };
			assert.equal(readRes.items.length, 1);
			assert.equal(readRes.items[0]?.text, "Ship feature");

			const okChunk = (await viewerConn.channel.call("a2a.artifact_read", {
				artifactId: f.boardArt.id,
				offset: 0,
				length: 1024,
			})) as { dataBase64: string };
			assert.equal(Buffer.from(okChunk.dataBase64, "base64").toString("utf8"), "BOARD_FILE_CONTENT");

			// Sibling board, unattached conversation artifact, and sibling-board artifact are all forbidden.
			await assert.rejects(() => viewerConn.channel.call("share.board_read", { board: "private-board" }), isForbidden);
			await assert.rejects(() => viewerConn.channel.call("a2a.artifact_read", { artifactId: f.unattachedArt.id, offset: 0, length: 1024 }), isForbidden);
			await assert.rejects(() => viewerConn.channel.call("a2a.artifact_read", { artifactId: f.siblingArt.id, offset: 0, length: 1024 }), isForbidden);

			// Viewer cannot mutate board or upload artifacts or chat.
			await assert.rejects(() => viewerConn.channel.call("share.board_mutate", { op: "post", board: "sprint", kind: "task", text: "nope" }), isForbidden);
			await assert.rejects(() => viewerConn.channel.call("share.post", { text: "no chat" }), isForbidden);

			// Agent-scoped board collaborator with session: "" — even connected by a paired owner peer, NEVER escalates to owner!
			const agentTarget: ShareTarget = { kind: "board", board: "release-train", scope: "agent" };
			const invCollab = f.shares.createInvite("dev", "", {
				service: "https://pine.example",
				peerId: f.hostId.peerId,
				role: "collaborator",
				target: agentTarget,
			});
			const collabConn = await f.connect({
				secret: parseLiveShareLink(invCollab.link)!.secret,
				identity: f.ownerPeerId,
				device: "Owner Mac",
			});
			assert.equal(f.shares.isOwnerPeerGrant(collabConn.grantId), false, "standalone surface grant must never escalate to owner peer");
			assert.equal(f.shares.boardAccessOf(collabConn.grantId), "collaborator");

			// Collaborator can post a task on target agent board (forced untrusted/tainted) and read its artifact.
			const posted = (await collabConn.channel.call("share.board_mutate", {
				op: "post",
				board: "release-train",
				scope: "agent",
				kind: "task",
				text: "Verify changelog",
			})) as { item: { id: number; text: string; trust?: string; tainted?: string } };
			assert.equal(posted.item.text, "Verify changelog");
			assert.equal(posted.item.trust, "untrusted");
			assert.ok(posted.item.tainted, "collaborator board writes must stay tainted");

			const agentArtChunk = (await collabConn.channel.call("a2a.artifact_read", {
				artifactId: f.agentBoardArt.id,
				offset: 0,
				length: 1024,
			})) as { dataBase64: string };
			assert.equal(Buffer.from(agentArtChunk.dataBase64, "base64").toString("utf8"), "AGENT_BOARD_FILE");

			// Collaborator cannot perform owner-only remove or access sibling board.
			await assert.rejects(() => collabConn.channel.call("share.board_mutate", { op: "remove", id: posted.item.id }), isForbidden);
			await assert.rejects(() => collabConn.channel.call("share.board_read", { board: "sprint" }), isForbidden);
		} finally {
			f.cleanup();
		}
	});

	it("Permanent links survive clock advance, reject after revoke, and enforce valid roles per target", async () => {
		const f = makeFixture();
		try {
			const canvasTarget: ShareTarget = { kind: "canvas", canvasId: "app-1" };
			const boardTarget: ShareTarget = { kind: "board", board: "sprint", scope: "local" };

			// Invalid role combinations are rejected at invite creation.
			assert.throws(() =>
				f.shares.createInvite("dev", "sess-1", {
					service: "https://pine.example",
					peerId: f.hostId.peerId,
					role: "chat",
					target: canvasTarget,
				}),
			);
			assert.throws(() =>
				f.shares.createInvite("dev", "sess-1", {
					service: "https://pine.example",
					peerId: f.hostId.peerId,
					role: "interact",
					target: boardTarget,
				}),
			);

			const inv = f.shares.createInvite("dev", "sess-1", {
				service: "https://pine.example",
				peerId: f.hostId.peerId,
				role: "interact",
				target: canvasTarget,
			});
			assert.equal(inv.expiresAt, 0);

			// Advance clock by 365 days — permanent invite still works.
			f.advanceMs(365 * 86_400_000);
			const secret = parseLiveShareLink(inv.link)!.secret;
			const conn1 = await f.connect({ secret });
			assert.ok(conn1.grantId);

			// Invalid live role upgrade is rejected.
			assert.throws(() => f.shares.updateGrantRole(conn1.grantId, "chat" as ShareRole));
			assert.throws(() => f.shares.updateGrantRole(conn1.grantId, "collaborator" as ShareRole));

			// Revoking permanent invite immediately blocks future joins.
			assert.equal(f.shares.revokeInvite(inv.id), true);
			await assert.rejects(() => f.connect({ secret }));

			// Corrupted persisted target on disk must be dropped on reload, NEVER widened to a full conversation share.
			const storeFile = path.join(f.dir, "shares", "shares.json");
			const raw = JSON.parse(fs.readFileSync(storeFile, "utf8")) as {
				version: 1;
				invites: Array<Record<string, unknown>>;
				grants: Array<Record<string, unknown>>;
			};
			raw.grants.push({
				id: "corrupt-grant",
				agent: "dev",
				session: "sess-1",
				role: "viewer",
				target: { kind: "canvas", canvasId: "../../evil" },
				publicKey: generatePeerIdentity().publicKey,
				guestId: "evil-guest",
				device: "Evil",
				createdAt: 1_700_000_000_000,
			});
			fs.writeFileSync(storeFile, JSON.stringify(raw));
			const reloaded = new ShareManager({ dataDir: f.dir, bus: f.bus, artifacts: f.artifacts });
			try {
				assert.equal(reloaded.list().some((s) => s.grants.some((g) => g.id === "corrupt-grant")), false);
			} finally {
				reloaded.stop();
			}
		} finally {
			f.cleanup();
		}
	});

	it("Standalone Artifacts target isolates chat/surfaces, strips localPath, and guards local file & folder reads", async () => {
		const f = makeFixture();
		try {
			// Artifacts target only permits "viewer" role.
			assert.throws(() =>
				f.shares.createInvite("dev", "sess-1", {
					service: "https://pine.example",
					peerId: f.hostId.peerId,
					role: "interact",
					target: { kind: "artifacts" },
				}),
			);

			// 1. Pinned single-artifact share only exposes that artifact and rejects sibling artifacts.
			const invSingle = f.shares.createInvite("dev", "sess-1", {
				service: "https://pine.example",
				peerId: f.hostId.peerId,
				role: "viewer",
				target: { kind: "artifacts", artifactId: f.localFileArt.id },
			});
			const singleConn = await f.connect({ secret: parseLiveShareLink(invSingle.link)!.secret });
			const singleSnap = (await singleConn.channel.call("share.snapshot", {})) as GuestSnapshot;
			assert.deepEqual(singleSnap.turns, []);
			assert.equal(singleSnap.title, "demo.txt");
			assert.equal(singleSnap.artifacts?.length, 1);
			assert.equal(singleSnap.artifacts?.[0]?.id, f.localFileArt.id);
			const singleJson = JSON.stringify(singleSnap);
			assert.ok(!singleJson.includes("PRIVATE_CONVERSATION"), "must not leak conversation");
			assert.ok(!singleJson.includes("localPath"), "must never leak host localPath");
			assert.ok(!singleJson.includes(f.dir), "must never leak host filesystem path");

			// Reading the pinned zero-copy local file succeeds.
			const localChunk = (await singleConn.channel.call("a2a.artifact_read", {
				artifactId: f.localFileArt.id,
				offset: 0,
				length: 1024,
			})) as { dataBase64: string; eof: boolean };
			assert.equal(Buffer.from(localChunk.dataBase64, "base64").toString("utf8"), "ZERO_COPY_LOCAL_FILE");
			assert.equal(localChunk.eof, true);

			// Reading a sibling artifact or any non-artifact RPC is forbidden.
			await assert.rejects(() => singleConn.channel.call("a2a.artifact_read", { artifactId: f.boardArt.id, offset: 0, length: 1024 }), isForbidden);
			await assert.rejects(() => singleConn.channel.call("share.post", { text: "no chat" }), isForbidden);
			await assert.rejects(() => singleConn.channel.call("share.canvas_list", {}), isForbidden);
			await assert.rejects(() => singleConn.channel.call("share.design_snapshot", {}), isForbidden);
			await assert.rejects(() => singleConn.channel.call("share.board_list", {}), isForbidden);

			// 2. Collection artifacts share streams staged files, safe local files, and folder entries — and blocks traversal/symlinks/closed paths.
			const invAll = f.shares.createInvite("dev", "sess-1", {
				service: "https://pine.example",
				peerId: f.hostId.peerId,
				role: "viewer",
				target: { kind: "artifacts" },
			});
			const allConn = await f.connect({ secret: parseLiveShareLink(invAll.link)!.secret });
			const allSnap = (await allConn.channel.call("share.snapshot", {})) as GuestSnapshot;
			assert.ok((allSnap.artifacts?.length ?? 0) >= 3);
			const folderMeta = allSnap.artifacts?.find((a) => a.id === f.localFolderArt.id);
			assert.equal(folderMeta?.kind, "folder");
			assert.ok(folderMeta?.entries?.some((e) => e.name === "sub/readme.txt"));
			assert.ok(!JSON.stringify(allSnap).includes("localPath"), "folder metadata must strip localPath");

			// Safe folder entry read succeeds.
			const entryChunk = (await allConn.channel.call("a2a.artifact_read", {
				artifactId: f.localFolderArt.id,
				entry: "sub/readme.txt",
				offset: 0,
				length: 1024,
			})) as { dataBase64: string; eof: boolean };
			assert.equal(Buffer.from(entryChunk.dataBase64, "base64").toString("utf8"), "FOLDER_ENTRY_CONTENT");

			// Traversal, absolute path, symlink escape, and closed daemon config path are all rejected.
			await assert.rejects(
				() => allConn.channel.call("a2a.artifact_read", { artifactId: f.localFolderArt.id, entry: "../demo.txt", offset: 0, length: 1024 }),
				(err: unknown) => err instanceof PeerError,
			);
			await assert.rejects(
				() => allConn.channel.call("a2a.artifact_read", { artifactId: f.localFolderArt.id, entry: "/etc/passwd", offset: 0, length: 1024 }),
				(err: unknown) => err instanceof PeerError,
			);
			if (fs.existsSync(path.join(f.localFolderPath, "escape-link.txt"))) {
				await assert.rejects(
					() => allConn.channel.call("a2a.artifact_read", { artifactId: f.localFolderArt.id, entry: "escape-link.txt", offset: 0, length: 1024 }),
					(err: unknown) => err instanceof PeerError,
				);
			}
			await assert.rejects(
				() => allConn.channel.call("a2a.artifact_read", { artifactId: f.forbiddenLocalArt.id, offset: 0, length: 1024 }),
				(err: unknown) => err instanceof PeerError,
			);
		} finally {
			f.cleanup();
		}
	});
});
