import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Duplex } from "node:stream";
import { describe, it } from "node:test";
import {
	ArtifactUploadManager,
	DEFAULT_A2A_ARTIFACT_COLLABORATOR_READ_RATE,
	DEFAULT_A2A_ARTIFACT_COLLABORATOR_WRITE_RATE,
	MAX_SHARED_BOARD_ARTIFACT_BYTES,
} from "../src/a2a-artifacts.ts";
import { applySetting, checkSetting } from "../src/admin.ts";
import { ArtifactStore, DEFAULT_ARTIFACT_QUOTA_BYTES } from "../src/artifacts.ts";
import { loadConfig } from "../src/config.ts";
import { authenticateChannel, encodeFrame, FrameReader, MAX_FRAME_BYTES, PeerError } from "../src/peer-protocol.ts";
import { harness, mockMsg, type Harness } from "./support/harness.ts";

function duplexPair(): [Duplex, Duplex] {
	let a!: Duplex;
	let b!: Duplex;
	a = new Duplex({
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
	a.on("close", () => {
		if (!b.destroyed) b.destroy();
	});
	b.on("close", () => {
		if (!a.destroyed) a.destroy();
	});
	return [a, b];
}

function wireRemoteShareDialer(host: Harness, guest: Harness) {
	guest.pine.remoteShares.setDialer(async () => {
		const [c, s] = duplexPair();
		void (async () => {
			const auth = await authenticateChannel(s, host.pine.peers.identity, (ri) => host.pine.shares.prepareGuestAuth(ri));
			const grant = host.pine.shares.commitGuestAuth(auth.meta);
			host.pine.shares.attachGuestChannel(grant, s, auth.reader);
		})().catch(() => {
			if (!s.destroyed) s.destroy();
		});
		return c;
	});
}

function makeFakeMp4(sizeBytes: number): Buffer {
	const buf = crypto.randomBytes(sizeBytes);
	// ISO BMFF / MP4 ftyp header so sniffArtifactMime detects video/mp4
	const header = Buffer.from([
		0x00, 0x00, 0x00, 0x18,
		0x66, 0x74, 0x79, 0x70, // "ftyp"
		0x69, 0x73, 0x6f, 0x6d, // "isom"
		0x00, 0x00, 0x02, 0x00,
		0x69, 0x73, 0x6f, 0x6d,
		0x6d, 0x70, 0x34, 0x31,
	]);
	header.copy(buf, 0);
	return buf;
}

describe("FrameReader O(n) streaming", () => {
	it("reassembles 1-byte fragmented headers/bodies, multi-frame packets, and large frames without quadratic copying", async () => {
		const [writer, readerStream] = duplexPair();
		const reader = new FrameReader(readerStream);

		// 1. Fragmented 1-byte chunks spanning both header and payload
		const small = encodeFrame({ type: "hello", n: 1 });
		for (let i = 0; i < small.length; i++) {
			writer.write(small.subarray(i, i + 1));
		}
		assert.deepEqual(await reader.next(), { type: "hello", n: 1 });

		// 2. Multiple frames concatenated in a single write
		const f1 = encodeFrame({ seq: 1 });
		const f2 = encodeFrame({ seq: 2 });
		const f3 = encodeFrame({ seq: 3 });
		writer.write(Buffer.concat([f1, f2, f3]));
		assert.deepEqual(await reader.next(), { seq: 1 });
		assert.deepEqual(await reader.next(), { seq: 2 });
		assert.deepEqual(await reader.next(), { seq: 3 });

		// 3. Large frames (simulating 256 KiB base64 chunks = ~350 KiB JSON frames) split into 4 KiB packets
		const bigPayload = "A".repeat(256 * 1024);
		const bigFrame = encodeFrame({ chunk: bigPayload });
		for (let off = 0; off < bigFrame.length; off += 4096) {
			writer.write(bigFrame.subarray(off, Math.min(off + 4096, bigFrame.length)));
		}
		const decoded = (await reader.next()) as { chunk: string };
		assert.equal(decoded.chunk.length, 256 * 1024);

		// 4. Rejects invalid frame length (> MAX_FRAME_BYTES) cleanly
		const badHeader = Buffer.allocUnsafe(4);
		badHeader.writeUInt32BE(MAX_FRAME_BYTES + 1, 0);
		writer.write(badHeader);
		await assert.rejects(
			() => reader.next(),
			(err: unknown) => err instanceof PeerError && err.code === "bad_request",
		);
	});
});

describe("ArtifactStore agent-board scope & cleanup.artifactsMb", () => {
	it("isolates agent-board artifacts by (agent, board), deletes on removeAgentBoard, and enforces live 4096 MiB / dynamic quota", (t) => {
		assert.equal(DEFAULT_ARTIFACT_QUOTA_BYTES, 4096 * 1024 * 1024);
		assert.equal(MAX_SHARED_BOARD_ARTIFACT_BYTES, 256 * 1024 * 1024);
		assert.equal(DEFAULT_A2A_ARTIFACT_COLLABORATOR_READ_RATE, 8192);
		assert.equal(DEFAULT_A2A_ARTIFACT_COLLABORATOR_WRITE_RATE, 8192);

		const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pine-art-scope-"));
		t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

		let now = 1_000_000;
		let dynamicQuota = 100 * 1024;
		const store = new ArtifactStore({
			dir: path.join(tmpDir, "artifacts"),
			quotaBytes: () => dynamicQuota,
			now: () => (now += 1000),
		});

		const a1 = store.stageFromBuffer(makeFakeMp4(32 * 1024), {
			name: "reel-1.mp4",
			scope: { kind: "agent-board", agent: "social", board: "pr-reels", fromPeer: "collab-mac" },
		});
		const a2 = store.stageFromBuffer(makeFakeMp4(32 * 1024), {
			name: "reel-2.mp4",
			scope: { kind: "agent-board", agent: "social", board: "other-board" },
		});

		assert.equal(a1.mediaType, "video/mp4");
		assert.equal(store.canRead(a1.id, { agentBoards: [{ agent: "social", board: "pr-reels" }] }), true);
		assert.equal(store.canRead(a1.id, { agentBoards: [{ agent: "social", board: "other-board" }] }), false);
		assert.equal(store.canRead(a1.id, { agentBoards: [{ agent: "dev", board: "pr-reels" }] }), false);
		assert.equal(store.canRead(a1.id, { conversation: { agent: "social", session: "main" } }), false);
		assert.equal(store.listAgentBoard("social", "pr-reels").length, 1);

		// Reload from disk preserves agent-board scope
		const reloaded = new ArtifactStore({ dir: path.join(tmpDir, "artifacts") });
		assert.equal(reloaded.canRead(a1.id, { agentBoards: [{ agent: "social", board: "pr-reels" }] }), true);
		assert.equal(reloaded.canRead(a1.id, { agentBoards: [{ agent: "social", board: "other-board" }] }), false);

		// Dynamic quota reduction via setQuotaBytes evicts oldest LRU blob immediately
		const a3 = store.stageFromBuffer(makeFakeMp4(32 * 1024), {
			name: "reel-3.mp4",
			scope: { kind: "agent-board", agent: "social", board: "pr-reels" },
		});
		assert.equal(store.totalBytes(), 96 * 1024);
		const evicted = store.setQuotaBytes(64 * 1024);
		assert.equal(evicted, 1);
		assert.equal(store.get(a1.id), undefined);
		assert.ok(store.get(a2.id));
		assert.ok(store.get(a3.id));

		// removeAgentBoard unlinks remaining blobs for that board only
		const removed = store.removeAgentBoard("social", "pr-reels");
		assert.equal(removed, 1);
		assert.equal(fs.existsSync(store.blobPath(a3.id)), false);
		assert.ok(store.get(a2.id));
	});

	it("defaults cleanup.artifactsMb to 4096, rejects 0, and updates live via applySetting", async (t) => {
		const h = await harness({
			agents: { main: { persona: "# Main\n", agent: { mode: "auto" } } },
		});
		t.after(() => h.close());
		assert.equal(h.pine.cfg.cleanup.artifactsMb, 4096);
		assert.equal(h.pine.artifacts.quotaBytes(), 4096 * 1024 * 1024);
		assert.equal(h.pine.remoteShares.artifacts.quotaBytes(), 4096 * 1024 * 1024);

		// Live update via applySetting updates both ArtifactStores without restart
		const checked = checkSetting(h.pine.cfg, "cleanup.artifactsMb", "2048", []);
		applySetting(h.pine.cfg, checked);
		assert.equal(h.pine.cfg.cleanup.artifactsMb, 2048);
		assert.equal(h.pine.artifacts.quotaBytes(), 2048 * 1024 * 1024);
		assert.equal(h.pine.remoteShares.artifacts.quotaBytes(), 2048 * 1024 * 1024);

		// Invalid value 0 rejected by loadConfig
		const badHome = fs.mkdtempSync(path.join(os.tmpdir(), "pine-cfg-art-"));
		t.after(() => fs.rmSync(badHome, { recursive: true, force: true }));
		fs.writeFileSync(path.join(badHome, "pine.json"), JSON.stringify({ cleanup: { artifactsMb: 0 } }));
		assert.throws(() => loadConfig(badHome), /cleanup\.artifactsMb/);
	});

	it("rejects tampered SHA-256 and >256 MiB uploads in ArtifactUploadManager with zero temp leaks", (t) => {
		const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pine-upload-mgr-"));
		t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
		const store = new ArtifactStore({ dir: path.join(tmpDir, "artifacts") });
		const mgr = new ArtifactUploadManager(store);

		// > 256 MiB rejected immediately
		assert.throws(
			() =>
				mgr.begin(
					"grant-1",
					{ name: "huge.mp4", bytes: MAX_SHARED_BOARD_ARTIFACT_BYTES + 1, sha256: "a".repeat(64) },
					{ scope: { kind: "agent-board", agent: "social", board: "pr-reels" } },
				),
			(err: unknown) => err instanceof PeerError && err.code === "bad_request",
		);

		// Tampered SHA-256 rejected on commit and cleans temp file
		const payload = makeFakeMp4(4096);
		const badSha = "0".repeat(64);
		const began = mgr.begin(
			"grant-1",
			{ name: "tampered.mp4", bytes: payload.length, sha256: badSha },
			{ scope: { kind: "agent-board", agent: "social", board: "pr-reels" } },
		);
		mgr.chunk("grant-1", { uploadId: began.uploadId, offset: 0, dataBase64: payload.toString("base64") });
		assert.throws(
			() => mgr.commit("grant-1", { uploadId: began.uploadId }),
			(err: unknown) => err instanceof PeerError && err.code === "bad_request" && /sha256/i.test(err.message),
		);
		const leftovers = fs.readdirSync(store.dir).filter((f) => f.startsWith(".tmp-"));
		assert.deepEqual(leftovers, []);
	});
});

describe("Chunked P2P binary/video board streaming on exposed agent boards (Tier 1)", () => {
	it("streams multi-chunk video upload/download on exposed pr-reels, enforces unexpose & viewer ACLs, HTTP 206 Range, and online takeover", async (t) => {
		const host = await harness({
			pine: { http: { host: "127.0.0.1", port: 0, token: "host-stream-tok" } },
			agents: {
				social: { persona: "# Host Social\n", agent: { mode: "auto" } },
			},
		});
		const collab = await harness({
			pine: { http: { host: "127.0.0.1", port: 0, token: "collab-stream-tok" } },
			agents: {
				worker: { persona: "# Collab Worker\n", agent: { mode: "auto" } },
			},
		});
		const viewer = await harness({
			pine: { http: { host: "127.0.0.1", port: 0, token: "viewer-stream-tok" } },
			agents: {
				main: { persona: "# Viewer\n", agent: { mode: "auto" } },
			},
		});
		t.after(async () => {
			await viewer.close();
			await collab.close();
			await host.close();
		});

		// Create scope: "agent" board `pr-reels` on host and expose it in social/main
		host.pine.agents.ensureConversation("social", "main");
		const prReels = host.pine.agents.boards.ensure("agent", "social", "", "pr-reels");
		host.pine.shares.setRoomExposedBoards("social", "main", ["pr-reels"]);

		// Redeem collaborator & viewer grants
		wireRemoteShareDialer(host, collab);
		wireRemoteShareDialer(host, viewer);
		const collabInvite = host.pine.shares.createInvite("social", "main", {
			service: "https://pine.example",
			peerId: host.pine.peers.identity.peerId,
			role: "collaborator",
		});
		const viewerInvite = host.pine.shares.createInvite("social", "main", {
			service: "https://pine.example",
			peerId: host.pine.peers.identity.peerId,
			role: "viewer",
		});
		const collabShare = await collab.pine.remoteShares.redeem(collabInvite.link, { displayName: "collab-mac" });
		const viewerShare = await viewer.pine.remoteShares.redeem(viewerInvite.link, { displayName: "viewer-mac" });

		// Create a multi-chunk 1.25 MiB synthetic MP4 (5 x 256 KiB chunks) on collaborator's disk
		const videoBuf = makeFakeMp4(5 * 256 * 1024 + 137);
		const videoSha = crypto.createHash("sha256").update(videoBuf).digest("hex");
		const videoPath = path.join(collab.pine.cfg.dataDir, "sample-reel.mp4");
		fs.writeFileSync(videoPath, videoBuf);

		// 1. Viewer cannot upload to exposed board (403 forbidden)
		await assert.rejects(
			() => viewer.pine.remoteShares.uploadBoardFile(viewerShare.id, videoPath, { board: "pr-reels", scope: "agent" }),
			(err: unknown) => err instanceof PeerError && err.code === "forbidden",
		);

		// 2. Collaborator streams multi-chunk MP4 disk-to-disk to host's exposed `pr-reels` board
		const uploaded = await collab.pine.remoteShares.uploadBoardFile(collabShare.id, videoPath, {
			board: "pr-reels",
			scope: "agent",
			name: "pr-919-reel.mp4",
		});
		assert.equal(uploaded.name, "pr-919-reel.mp4");
		assert.equal(uploaded.mediaType, "video/mp4");
		assert.equal(uploaded.bytes, videoBuf.length);
		assert.equal(uploaded.sha256, videoSha);

		// Host ArtifactStore holds it strictly under agent-board (social, pr-reels)
		const hostRec = host.pine.artifacts.get(uploaded.id);
		assert.ok(hostRec);
		assert.equal(hostRec.scope.kind, "agent-board");
		assert.equal(hostRec.scope.agent, "social");
		assert.equal(hostRec.scope.board, "pr-reels");
		assert.equal(
			crypto.createHash("sha256").update(fs.readFileSync(host.pine.artifacts.blobPath(uploaded.id))).digest("hex"),
			videoSha,
		);

		// 3. Collaborator attaches uploaded artifact to a task on exposed `pr-reels`
		const posted = await collab.pine.remoteShares.boardPost(collabShare.id, {
			board: "pr-reels",
			scope: "agent",
			kind: "task",
			text: "Publish PR #919 reel",
			artifactIds: [uploaded.id],
		});
		assert.equal(posted.item.artifacts?.length, 1);
		assert.equal(posted.item.artifacts?.[0]?.id, uploaded.id);
		assert.equal(posted.item.artifacts?.[0]?.mediaType, "video/mp4");
		assert.equal(posted.item.artifacts?.[0]?.expired, undefined);

		// Host boardView projects agent-board artifacts cleanly (not expired)
		const hostView = host.pine.agents.boardView(prReels.id);
		assert.ok(hostView);
		const hostTask = hostView.tasks.find((x) => x.id === posted.item.id);
		assert.equal(hostTask?.artifacts?.length, 1);
		assert.equal(hostTask?.artifacts?.[0]?.id, uploaded.id);
		assert.equal(hostTask?.artifacts?.[0]?.expired, undefined);

		// 4. Collaborator pulls artifact back via Control API HTTP Range (206 Partial Content) for <video> scrubbing
		const collabBase = `http://127.0.0.1:${collab.pine.http!.port}`;
		const rangeRes = await fetch(`${collabBase}/shares/remote/${collabShare.id}/artifacts/${uploaded.id}?inline=1`, {
			headers: {
				Authorization: "Bearer collab-stream-tok",
				Range: "bytes=0-65535",
			},
		});
		assert.equal(rangeRes.status, 206);
		assert.equal(rangeRes.headers.get("accept-ranges"), "bytes");
		assert.equal(rangeRes.headers.get("content-type"), "video/mp4");
		assert.equal(rangeRes.headers.get("content-range"), `bytes 0-65535/${videoBuf.length}`);
		const partial = Buffer.from(await rangeRes.arrayBuffer());
		assert.equal(partial.length, 65536);
		assert.ok(partial.equals(videoBuf.subarray(0, 65536)));

		// Verify full disk-cached blob on collaborator matches SHA-256 byte-for-byte
		const cachedPath = collab.pine.remoteShares.artifacts.blobPath(uploaded.id);
		assert.equal(crypto.createHash("sha256").update(fs.readFileSync(cachedPath)).digest("hex"), videoSha);

		// 5. Online Take over as host copies the agent-board video artifact into the new local host room
		const takenOver = await collab.pine.remoteShares.takeOverAsHost(collabShare.id, {
			board: "pr-reels",
			scope: "agent",
			agent: "worker",
		});
		assert.equal(takenOver.offline, false);
		assert.equal(takenOver.copiedArtifacts, 1);
		assert.equal(takenOver.missingArtifacts, 0);
		const forkedView = collab.pine.agents.boardView(takenOver.boardId);
		assert.equal(forkedView?.tasks[0]?.artifacts?.length, 1);
		assert.equal(forkedView?.tasks[0]?.artifacts?.[0]?.sha256, videoSha);

		// 6. Unexposing `pr-reels` immediately revokes guest download & upload access (403 forbidden)
		host.pine.shares.setRoomExposedBoards("social", "main", []);
		// Remove cached copy on collaborator so fetchArtifact hits host's a2a.artifact_read
		collab.pine.remoteShares.artifacts.remove(uploaded.id);
		await assert.rejects(
			() => collab.pine.remoteShares.fetchArtifact(collabShare.id, uploaded.id),
			(err: unknown) => err instanceof PeerError && err.code === "forbidden",
		);
		await assert.rejects(
			() => collab.pine.remoteShares.uploadBoardFile(collabShare.id, videoPath, { board: "pr-reels", scope: "agent" }),
			(err: unknown) => err instanceof PeerError && err.code === "forbidden",
		);

		// 7. Removing the host's agent board deletes its staged blobs immediately
		assert.ok(host.pine.artifacts.get(uploaded.id));
		const removed = host.pine.agents.boardRemove(prReels.id);
		assert.equal(removed.removed, true);
		assert.equal(host.pine.artifacts.get(uploaded.id), undefined);
		assert.equal(fs.existsSync(host.pine.artifacts.blobPath(uploaded.id)), false);
	});

	it("lets a collaborator local worker attach workspace files directly via board_done(files) on share:<id>/pr-reels and via HTTP upload", async (t) => {
		const host = await harness({
			pine: { http: { host: "127.0.0.1", port: 0, token: "host-worker-tok" } },
			agents: {
				social: { persona: "# Host Social\n", agent: { mode: "auto" } },
			},
		});
		const collab = await harness({
			pine: { http: { host: "127.0.0.1", port: 0, token: "collab-worker-tok" } },
			agents: {
				worker: { persona: "# Collab Worker\n", agent: { mode: "auto" } },
			},
		});
		t.after(async () => {
			await collab.close();
			await host.close();
		});

		host.pine.agents.ensureConversation("social", "main");
		const prReels = host.pine.agents.boards.ensure("agent", "social", "", "pr-reels");
		host.pine.shares.setRoomExposedBoards("social", "main", ["pr-reels"]);
		const job = host.pine.agents.boards.post(prReels, {
			kind: "task",
			text: "Render demo reel for PR #919",
			by: "owner",
			trust: "owner",
		});

		wireRemoteShareDialer(host, collab);
		const inv = host.pine.shares.createInvite("social", "main", {
			service: "https://pine.example",
			peerId: host.pine.peers.identity.peerId,
			role: "collaborator",
		});
		const share = await collab.pine.remoteShares.redeem(inv.link, { displayName: "collab-worker-mac" });

		// Write a multi-chunk MP4 inside collaborator worker's workspace
		const workerWs = collab.pine.cfg.agents.worker.workspace;
		const reelBuf = makeFakeMp4(3 * 256 * 1024 + 99);
		const reelSha = crypto.createHash("sha256").update(reelBuf).digest("hex");
		fs.writeFileSync(path.join(workerWs, "rendered-reel.mp4"), reelBuf);

		// Drive collaborator's local worker via mock LLM tool calls: board_claim -> board_done(files: ["rendered-reel.mp4"])
		const boardRef = `share:${share.id}/pr-reels`;
		const done = await collab.pine.agents.run({
			agent: "worker",
			session: "reel-worker",
			trust: "owner",
			prompt: mockMsg([
				{ tools: [{ name: "board_claim", args: { board: boardRef, id: job.id } }] },
				{
					tools: [
						{
							name: "board_done",
							args: {
								board: boardRef,
								id: job.id,
								outcome: "done",
								result: "Rendered final PR #919 reel",
								files: ["rendered-reel.mp4"],
							},
						},
					],
				},
				{ text: "Done and attached reel." },
			]),
		});
		assert.equal(done.status, "done");

		// Verify host task is settled with the streamed video/mp4 artifact scoped to agent-board (social, pr-reels)
		const settled = host.pine.agents.boards.item(job.id);
		assert.equal(settled?.state, "done");
		assert.equal(settled?.trust, "untrusted");
		assert.equal(settled?.artifacts?.length, 1);
		const art = settled!.artifacts![0];
		assert.equal(art.name, "rendered-reel.mp4");
		assert.equal(art.mediaType, "video/mp4");
		assert.equal(art.bytes, reelBuf.length);
		assert.equal(art.sha256, reelSha);
		const hostRec = host.pine.artifacts.get(art.id);
		assert.equal(hostRec?.scope.kind, "agent-board");

		// Also verify Control API POST /shares/remote/boards/upload + POST /shares/remote/boards/post(artifactIds)
		const collabBase = `http://127.0.0.1:${collab.pine.http!.port}`;
		const upRes = await fetch(`${collabBase}/shares/remote/boards/upload`, {
			method: "POST",
			headers: { Authorization: "Bearer collab-worker-tok", "Content-Type": "application/json" },
			body: JSON.stringify({
				shareId: share.id,
				board: "pr-reels",
				scope: "agent",
				path: path.join(workerWs, "rendered-reel.mp4"),
				name: "http-uploaded-reel.mp4",
			}),
		});
		assert.equal(upRes.status, 200);
		const upJson = (await upRes.json()) as { artifact: { id: string; sha256: string; mediaType: string } };
		assert.equal(upJson.artifact.sha256, reelSha);
		assert.equal(upJson.artifact.mediaType, "video/mp4");

		const postRes = await fetch(`${collabBase}/shares/remote/boards/post`, {
			method: "POST",
			headers: { Authorization: "Bearer collab-worker-tok", "Content-Type": "application/json" },
			body: JSON.stringify({
				shareId: share.id,
				board: "pr-reels",
				scope: "agent",
				kind: "note",
				text: "Uploaded alternate cut via HTTP",
				artifactIds: [upJson.artifact.id],
			}),
		});
		assert.equal(postRes.status, 200);
		const postJson = (await postRes.json()) as { item: { artifacts?: Array<{ id: string; name: string }> } };
		assert.equal(postJson.item.artifacts?.[0]?.id, upJson.artifact.id);
		assert.equal(postJson.item.artifacts?.[0]?.name, "http-uploaded-reel.mp4");
	});
});
