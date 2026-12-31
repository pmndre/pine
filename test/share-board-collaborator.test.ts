import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { Duplex } from "node:stream";
import { describe, it } from "node:test";
import { listenProblem, ownListens, RESERVED_TOPICS } from "../src/config.ts";
import { parseRemoteBoardRef } from "../src/live-links.ts";
import { authenticateChannel, PeerError } from "../src/peer-protocol.ts";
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

function wireRemoteShareDialer(host: Harness, guest: Harness, opts?: { offline?: () => boolean; onStream?: (c: Duplex, s: Duplex) => void }) {
	guest.pine.remoteShares.setDialer(async () => {
		if (opts?.offline?.()) throw new PeerError("offline", "host offline");
		const [c, s] = duplexPair();
		opts?.onStream?.(c, s);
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

async function waitFor<T>(fn: () => T | undefined | false, timeoutMs = 3000): Promise<T> {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		const value = fn();
		if (value) return value;
		await new Promise((r) => setTimeout(r, 20));
	}
	throw new Error("timed out waiting for condition");
}

describe("Collaborator shared boards (Tier 1)", () => {
	it("enforces collaborator permission matrix and server-side untrusted taint", async (t) => {
		const host = await harness({
			pine: { http: { host: "127.0.0.1", port: 0, token: "host-collab-token" } },
			agents: {
				social: { persona: "# Host Social\n", agent: { mode: "auto", a2a: { enabled: true } } },
			},
		});
		t.after(() => host.close());
		const collab = await harness({
			pine: { http: { host: "127.0.0.1", port: 0, token: "collab-token" } },
			agents: {
				social: { persona: "# Collab Social\n", agent: { mode: "auto", a2a: { enabled: true } } },
			},
		});
		t.after(() => collab.close());

		wireRemoteShareDialer(host, collab);

		// Seed host room board and forbidden boards (unexposed agent, global, other session).
		host.pine.agents.ensureConversation("social", "collab-room");
		const roomBoardId = host.pine.agents.boards.ensure("local", "social", "collab-room", "");
		const seedOpen = host.pine.agents.boards.post(roomBoardId, { kind: "task", text: "Render clip A", by: "owner", trust: "owner" });
		const seedBlocked = host.pine.agents.boards.post(roomBoardId, { kind: "task", text: "Need intro title", by: "owner", trust: "owner" });
		host.pine.agents.boards.claim(roomBoardId, { holder: "social", run: 1, id: seedBlocked.id });
		host.pine.agents.boards.settle(seedBlocked.id, "blocked", "What title should we use?", { run: 1 });

		const seedBlockedUi = host.pine.agents.boards.post(roomBoardId, { kind: "task", text: "Need outro caption", by: "owner", trust: "owner" });
		host.pine.agents.boards.claim(roomBoardId, { holder: "social", run: 2, id: seedBlockedUi.id });
		host.pine.agents.boards.settle(seedBlockedUi.id, "blocked", "Caption?", { run: 2 });

		const privateAgentBoard = host.pine.agents.boards.ensure("agent", "social", "", "private-agent");
		const privateAgentTask = host.pine.agents.boards.post(privateAgentBoard, { kind: "task", text: "PRIVATE_AGENT", by: "social", trust: "owner" });
		const globalBoard = host.pine.agents.boards.ensure("global", "", "", "global-secret");
		const globalTask = host.pine.agents.boards.post(globalBoard, { kind: "task", text: "PRIVATE_GLOBAL", by: "main", trust: "owner" });

		// Invite unpaired collaborator (NO peer pairing between host and collab).
		const inv = host.pine.shares.createInvite("social", "collab-room", {
			service: "https://pine.example",
			peerId: host.pine.peers.identity.peerId,
			role: "collaborator",
		});
		const joined = await collab.pine.remoteShares.redeem(inv.link, { displayName: "paul" });
		assert.equal(joined.role, "collaborator");
		assert.equal(joined.boardAccess, "collaborator");
		assert.equal(Boolean(joined.ownerRoom), false);

		// Allowed: list & read room board.
		const list = await collab.pine.remoteShares.boardList(joined.id);
		assert.equal(list.boards.length, 1);
		assert.equal(list.boards[0].name, "");

		const read = await collab.pine.remoteShares.boardRead(joined.id);
		assert.equal(read.items.length, 3);

		// Allowed: post task & note on existing board; server forces trust: "untrusted" + tainted regardless of client input.
		const posted = await collab.pine.remoteShares.boardPost(joined.id, {
			agentId: "social",
			kind: "task",
			text: "Cut teaser from Paul",
		});
		const hostPosted = host.pine.agents.boards.item(posted.item.id);
		assert.ok(hostPosted);
		assert.equal(hostPosted.trust, "untrusted");
		assert.equal(hostPosted.tainted, "from collaborator (paul)");
		assert.equal(hostPosted.by, "social:paul");

		// Allowed: claim, progress, settle own runKey; server forces untrusted taint on result.
		const claimed = await collab.pine.remoteShares.boardClaim(joined.id, {
			agentId: "social",
			runKey: "paul-run-1",
			id: seedOpen.id,
		});
		assert.equal(claimed.item?.holder, "social:paul");
		await collab.pine.remoteShares.boardProgress(joined.id, {
			agentId: "social",
			runKey: "paul-run-1",
			id: seedOpen.id,
			progress: { current: 50, total: 100, unit: "%", updatedAt: Date.now() },
		});
		// Another runKey cannot hijack progress or done.
		await assert.rejects(
			() => collab.pine.remoteShares.boardProgress(joined.id, { agentId: "social", runKey: "paul-run-2", id: seedOpen.id, progress: { current: 99, total: 100, updatedAt: Date.now() } }),
			(e: unknown) => e instanceof PeerError,
		);
		await assert.rejects(
			() => collab.pine.remoteShares.boardDone(joined.id, { agentId: "social", runKey: "paul-run-2", id: seedOpen.id, outcome: "done", result: "hijack" }),
			(e: unknown) => e instanceof PeerError,
		);
		const settled = await collab.pine.remoteShares.boardDone(joined.id, {
			agentId: "social",
			runKey: "paul-run-1",
			id: seedOpen.id,
			outcome: "done",
			result: "Rendered cleanly",
		});
		assert.equal(settled.item?.state, "done");
		const hostSettled = host.pine.agents.boards.item(seedOpen.id);
		assert.equal(hostSettled?.trust, "untrusted");
		assert.equal(hostSettled?.tainted, "from collaborator (paul)");

		// Allowed: answer blocked task via op: "answer" AND via UI op: "act" action: "answer" (both force untrusted taint).
		const ans1 = await collab.pine.remoteShares.boardAnswer(joined.id, {
			agentId: "social",
			id: seedBlocked.id,
			text: "Use Pine v0.109",
		});
		assert.equal(ans1.item?.state, "open");
		const ansNote1 = host.pine.agents.boards.items(roomBoardId.id, { about: seedBlocked.id })[0];
		assert.equal(ansNote1?.text, "Use Pine v0.109");
		assert.equal(ansNote1?.trust, "untrusted");
		assert.equal(ansNote1?.tainted, "from collaborator (paul)");

		const ans2 = await collab.pine.remoteShares.boardAct(joined.id, {
			id: seedBlockedUi.id,
			action: "answer",
			text: "Subscribe for more",
		});
		assert.equal(ans2.ok, true);
		assert.equal(host.pine.agents.boards.item(seedBlockedUi.id)?.state, "open");
		const ansNote2 = host.pine.agents.boards.items(roomBoardId.id, { about: seedBlockedUi.id })[0];
		assert.equal(ansNote2?.text, "Subscribe for more");
		assert.equal(ansNote2?.trust, "untrusted");
		assert.equal(ansNote2?.tainted, "from collaborator (paul)");

		// Denied: create new board, remove board/item, admin act (reopen/done/remove), access private agent/global boards.
		await assert.rejects(
			() => collab.pine.remoteShares.boardPost(joined.id, { agentId: "social", board: "new-board", create: true, kind: "task", text: "nope" }),
			(e: unknown) => e instanceof PeerError && e.code === "forbidden",
		);
		await assert.rejects(
			() => collab.pine.remoteShares.boardRemove(joined.id, { agentId: "social", id: posted.item.id }),
			(e: unknown) => e instanceof PeerError && e.code === "forbidden",
		);
		await assert.rejects(
			() => collab.pine.remoteShares.boardRemove(joined.id, { agentId: "social", board: "" }),
			(e: unknown) => e instanceof PeerError && e.code === "forbidden",
		);
		for (const action of ["reopen", "done", "remove"] as const) {
			await assert.rejects(
				() => collab.pine.remoteShares.boardAct(joined.id, { id: posted.item.id, action, text: "no" }),
				(e: unknown) => e instanceof PeerError && e.code === "forbidden",
			);
		}
		for (const forbiddenId of [privateAgentTask.id, globalTask.id]) {
			await assert.rejects(
				() => collab.pine.remoteShares.boardRead(joined.id, { id: forbiddenId }),
				(e: unknown) => e instanceof PeerError && e.code === "forbidden",
			);
		}

		// Taint propagation: when host delegates the collaborator's task to a sub-agent, the sub-agent inherits the collaborator taint.
		host.mock.state.scripts.collabWork = [{ text: "processed collaborator task" }];
		const subTask = await collab.pine.remoteShares.boardPost(joined.id, {
			agentId: "social",
			kind: "task",
			text: "Work item @@REF:collabWork@@",
		});
		const hostPool = await host.pine.agents.run({
			agent: "social",
			session: "collab-room",
			trust: "owner",
			prompt: mockMsg([{ tools: [{ name: "subagent", args: { ids: [subTask.item.id] } }] }]),
		});
		assert.equal(hostPool.status, "done");
		const doerRun = host.pine.tasks.list({ limit: 50 }).find((t) => t.meta.boardTask === subTask.item.id);
		assert.ok(doerRun, "sub-agent run for collaborator task must exist");
		assert.match(doerRun.meta.tainted ?? "", /from collaborator \(paul\)/, "sub-agent working collaborator item must inherit taint");
	});

	it("preserves per-grant owner-peer board access alongside collaborators and enforces live role updates", async (t) => {
		const host = await harness({
			pine: { http: { host: "127.0.0.1", port: 0, token: "host-role-token" } },
			agents: {
				social: { persona: "# Host\n", agent: { mode: "auto", a2a: { enabled: true } } },
			},
		});
		t.after(() => host.close());
		const mm = await harness({
			agents: {
				social: { persona: "# mm\n", agent: { mode: "auto", a2a: { enabled: true } } },
			},
		});
		t.after(() => mm.close());
		const paul = await harness({
			agents: {
				social: { persona: "# paul\n", agent: { mode: "auto", a2a: { enabled: true } } },
			},
		});
		t.after(() => paul.close());

		// Pair host <-> mm as owner peer.
		const peerInv = host.pine.peers.createInvite({ name: "mm", trust: "owner", approval: "auto", agents: ["*"] });
		await mm.pine.peers.joinInvite({
			link: peerInv.link,
			name: "mbp2",
			trust: "owner",
			approval: "auto",
			agents: ["*"],
			dialOverride: async () => {
				const [c, s] = duplexPair();
				void host.pine.peers.acceptStream(s, { sshOwner: false }).catch(() => {});
				return c;
			},
		});
		wireRemoteShareDialer(host, mm);
		wireRemoteShareDialer(host, paul);

		host.pine.agents.ensureConversation("social", "mixed-room");
		const roomBoardId = host.pine.agents.boards.ensure("local", "social", "mixed-room", "");
		const t1 = host.pine.agents.boards.post(roomBoardId, { kind: "task", text: "mm task", by: "owner", trust: "owner" });
		const t2 = host.pine.agents.boards.post(roomBoardId, { kind: "task", text: "paul task", by: "owner", trust: "owner" });

		// mm joins as chat (owner peer) and claims t1.
		const mmInv = host.pine.shares.createInvite("social", "mixed-room", {
			service: "https://pine.example",
			peerId: host.pine.peers.identity.peerId,
			role: "chat",
		});
		const mmJoined = await mm.pine.remoteShares.redeem(mmInv.link, { displayName: "mm" });
		await mm.pine.remoteShares.boardClaim(mmJoined.id, { agentId: "social", runKey: "mm-run", id: t1.id });
		assert.equal(host.pine.agents.boards.item(t1.id)?.state, "taken");

		// Paul joins as viewer first.
		const paulInv = host.pine.shares.createInvite("social", "mixed-room", {
			service: "https://pine.example",
			peerId: host.pine.peers.identity.peerId,
			role: "viewer",
		});
		const paulJoined = await paul.pine.remoteShares.redeem(paulInv.link, { displayName: "paul" });
		assert.equal(paul.pine.remoteShares.boardAccessOf(paulJoined.id), "none");
		await assert.rejects(
			() => paul.pine.remoteShares.boardList(paulJoined.id),
			(e: unknown) => e instanceof PeerError && e.code === "forbidden",
		);

		const hBase = `http://127.0.0.1:${host.pine.http!.port}`;
		const hJson = { Authorization: "Bearer host-role-token", "Content-Type": "application/json" };

		// Promote Paul viewer -> collaborator via HTTP POST /shares/grant/update.
		const promoteRes = await fetch(`${hBase}/shares/grant/update`, {
			method: "POST",
			headers: hJson,
			body: JSON.stringify({ id: paulJoined.grantId, role: "collaborator" }),
		});
		assert.equal(promoteRes.status, 200);

		// Wait for share.meta push to reach Paul.
		await waitFor(() => paul.pine.remoteShares.list().find((s) => s.id === paulJoined.id)?.role === "collaborator");
		assert.equal(paul.pine.remoteShares.boardAccessOf(paulJoined.id), "collaborator");

		// Per-grant coexistence: ownerRoom is false (for reverse A2A), while mm keeps its owner board access & lease on t1!
		assert.equal(host.pine.shares.isOwnerPeerRoom("social", "mixed-room"), false);
		assert.equal(host.pine.agents.boards.item(t1.id)?.state, "taken");
		assert.equal(host.pine.agents.boards.item(t1.id)?.holder, "social:mm");
		const mmCanCreate = await mm.pine.remoteShares.boardPost(mmJoined.id, {
			agentId: "social",
			board: "mm-only-new",
			create: true,
			kind: "task",
			text: "owner peer still admin",
		});
		assert.equal(mmCanCreate.boardName, "mm-only-new");

		// Paul claims t2 as collaborator.
		await paul.pine.remoteShares.boardClaim(paulJoined.id, { agentId: "social", runKey: "paul-run", id: t2.id });
		assert.equal(host.pine.agents.boards.item(t2.id)?.state, "taken");

		// Demote Paul collaborator -> chat: immediately releases Paul's lease on t2 and blocks board RPCs.
		const demoteRes = await fetch(`${hBase}/shares/grant/update`, {
			method: "POST",
			headers: hJson,
			body: JSON.stringify({ id: paulJoined.grantId, role: "chat" }),
		});
		assert.equal(demoteRes.status, 200);
		assert.equal(host.pine.agents.boards.item(t2.id)?.state, "open");
		assert.equal(host.pine.agents.boards.item(t2.id)?.holder, undefined);
		// mm's lease on t1 is still untouched!
		assert.equal(host.pine.agents.boards.item(t1.id)?.state, "taken");

		await waitFor(() => paul.pine.remoteShares.list().find((s) => s.id === paulJoined.id)?.role === "chat");
		await assert.rejects(
			() => paul.pine.remoteShares.boardList(paulJoined.id),
			(e: unknown) => e instanceof PeerError && e.code === "forbidden",
		);

		// Attempting to change paired owner-peer mm's role via /shares/grant/update is rejected (400).
		const mmUpdateRes = await fetch(`${hBase}/shares/grant/update`, {
			method: "POST",
			headers: hJson,
			body: JSON.stringify({ id: mmJoined.grantId, role: "viewer" }),
		});
		assert.equal(mmUpdateRes.status, 400);
	});

	it("exposes host scope:agent boards, publishes metadata-only remote-board events, and supports explicit share:<id>/<board> workers", async (t) => {
		// Validate config topic rules for remote-board.
		assert.ok(RESERVED_TOPICS.includes("remote-board/#"));
		assert.ok(listenProblem("remote-board/sh1/pr-reels/post"), "remote-board is a reserved pine topic");
		assert.deepEqual(parseRemoteBoardRef("share:sh123/pr-reels"), { shareId: "sh123", boardName: "pr-reels" });
		assert.deepEqual(parseRemoteBoardRef("share:sh123/"), { shareId: "sh123", boardName: "" });
		assert.equal(parseRemoteBoardRef("pr-reels"), undefined);

		const host = await harness({
			pine: { http: { host: "127.0.0.1", port: 0, token: "host-exp-token" } },
			agents: {
				social: { persona: "# Host Social\n", agent: { mode: "auto", a2a: { enabled: true } } },
				other: { persona: "# Host Other\n", agent: { mode: "auto" } },
			},
		});
		t.after(() => host.close());
		const guest = await harness({
			pine: { http: { host: "127.0.0.1", port: 0, token: "guest-exp-token" } },
			agents: {
				worker: { persona: "# Local Worker\n", agent: { mode: "auto" } },
			},
		});
		t.after(() => guest.close());

		// Check ownListens against real PineConfig.
		assert.equal(ownListens(guest.pine.cfg, "worker", "remote-board/sh1/pr-reels/post"), "board");
		assert.equal(ownListens(guest.pine.cfg, "worker", "remote-board/sh1/pr-reels/+"), "board");
		assert.equal(ownListens(guest.pine.cfg, "worker", "remote-board/only-two"), undefined);

		wireRemoteShareDialer(host, guest);

		// Create scope:agent "pr-reels" on host social, plus another agent's board & a global board.
		const prReelsId = host.pine.agents.boards.ensure("agent", "social", "", "pr-reels");
		const initialReel = host.pine.agents.boards.post(prReelsId, { kind: "task", text: "Record PR #900 demo", by: "social", trust: "owner" });
		const otherAgentBoard = host.pine.agents.boards.ensure("agent", "other", "", "other-secret");
		host.pine.agents.boards.post(otherAgentBoard, { kind: "task", text: "OTHER_AGENT_SECRET", by: "other", trust: "owner" });
		const globalBoard = host.pine.agents.boards.ensure("global", "", "", "global-board");
		host.pine.agents.boards.post(globalBoard, { kind: "task", text: "GLOBAL_SECRET", by: "main", trust: "owner" });

		host.pine.agents.ensureConversation("social", "reels-room");
		const inv = host.pine.shares.createInvite("social", "reels-room", {
			service: "https://pine.example",
			peerId: host.pine.peers.identity.peerId,
			role: "collaborator",
		});
		const joined = await guest.pine.remoteShares.redeem(inv.link, { displayName: "paul" });

		// Before exposing, pr-reels is invisible.
		assert.deepEqual((await guest.pine.remoteShares.boardList(joined.id)).boards, []);
		assert.equal((await guest.pine.remoteShares.boardRead(joined.id, { board: "pr-reels", scope: "agent" })).items.length, 0);

		// Expose pr-reels via HTTP POST /shares/room/boards: other-agent and global boards are strictly rejected (400).
		const hBase = `http://127.0.0.1:${host.pine.http!.port}`;
		const hJson = { Authorization: "Bearer host-exp-token", "Content-Type": "application/json" };
		const badExp1 = await fetch(`${hBase}/shares/room/boards`, {
			method: "POST",
			headers: hJson,
			body: JSON.stringify({ agent: "social", session: "reels-room", boards: ["other-secret"] }),
		});
		assert.equal(badExp1.status, 400);
		const badExp2 = await fetch(`${hBase}/shares/room/boards`, {
			method: "POST",
			headers: hJson,
			body: JSON.stringify({ agent: "social", session: "reels-room", boards: ["global-board"] }),
		});
		assert.equal(badExp2.status, 400);

		const expRes = await fetch(`${hBase}/shares/room/boards`, {
			method: "POST",
			headers: hJson,
			body: JSON.stringify({ agent: "social", session: "reels-room", boards: ["pr-reels"] }),
		});
		assert.equal(expRes.status, 200);
		const expBody = (await expRes.json()) as { exposedBoards: string[] };
		assert.deepEqual(expBody.exposedBoards, ["pr-reels"]);

		await waitFor(() => guest.pine.remoteShares.list().find((s) => s.id === joined.id)?.exposedBoards?.includes("pr-reels"));

		// Capture guest bus events for remote-board/*.
		const busEvents: Array<{ topic: string; trust?: string; payload: Record<string, unknown> }> = [];
		guest.pine.bus.subscribe("remote-board/#", (ev) => {
			busEvents.push({ topic: ev.topic, trust: ev.trust, payload: ev.payload as Record<string, unknown> });
		});

		// Host posts a new task on pr-reels -> triggers share.board push -> guest emits metadata-only untrusted remote-board event!
		const hostNote = host.pine.agents.boards.post(prReelsId, { kind: "task", text: "SENSITIVE_BODY_NEVER_IN_BUS", by: "social", trust: "owner" });
		host.pine.shares.notifyAgentBoardChanged("social", "pr-reels", {
			boardId: prReelsId.id,
			what: "posted",
			itemId: hostNote.id,
			by: "social",
			tainted: false,
		});

		const ev = await waitFor(() => busEvents.find((e) => e.topic === `remote-board/${joined.id}/pr-reels/posted`));
		assert.equal(ev.trust, "untrusted");
		assert.equal(ev.payload.shareId, joined.id);
		assert.equal(ev.payload.boardName, "pr-reels");
		assert.equal(ev.payload.boardScope, "agent");
		assert.equal(ev.payload.itemId, hostNote.id);
		assert.equal(JSON.stringify(ev.payload).includes("SENSITIVE_BODY_NEVER_IN_BUS"), false);

		// Explicit addressing from a direct local worker turn (NO share.agent_join, NOT a LiveShare canvas session!):
		// Worker reads, claims, reports progress (without repeating board!), and settles initialReel.
		const ref = `share:${joined.id}/pr-reels`;
		const workerRun = await guest.pine.agents.run({
			agent: "worker",
			session: "standalone-worker",
			trust: "owner",
			prompt: mockMsg([
				{ tools: [{ name: "board_read", args: { board: ref } }] },
				{ tools: [{ name: "board_claim", args: { board: ref, id: initialReel.id } }] },
				{ tools: [{ name: "board_progress", args: { id: initialReel.id, current: 1, total: 2, label: "rendering" } }] },
				{ tools: [{ name: "board_done", args: { id: initialReel.id, outcome: "done", result: "MP4 ready" } }] },
				{ text: "all done" },
			]),
		});
		assert.equal(workerRun.status, "done");
		const hostAfterDone = host.pine.agents.boards.item(initialReel.id);
		assert.equal(hostAfterDone?.state, "done");
		assert.equal(hostAfterDone?.result, "MP4 ready");
		assert.equal(hostAfterDone?.trust, "untrusted");
		assert.equal(hostAfterDone?.tainted, "from collaborator (paul)");

		// Worker claims hostNote and exits WITHOUT calling board_done -> releaseAllBoardRuns auto-releases the lease!
		const leakRun = await guest.pine.agents.run({
			agent: "worker",
			session: "standalone-worker-2",
			trust: "owner",
			prompt: mockMsg([
				{ tools: [{ name: "board_claim", args: { board: ref, id: hostNote.id } }] },
				{ text: "exiting without settling" },
			]),
		});
		assert.equal(leakRun.status, "done");
		await waitFor(() => host.pine.agents.boards.item(hostNote.id)?.state === "open");
		assert.equal(host.pine.agents.boards.item(hostNote.id)?.holder, undefined);

		// Unexposing pr-reels immediately releases any collaborator lease on it and blocks further reads.
		await guest.pine.remoteShares.boardClaim(joined.id, { agentId: "worker", runKey: "held-before-unexpose", id: hostNote.id });
		assert.equal(host.pine.agents.boards.item(hostNote.id)?.state, "taken");
		const unexpRes = await fetch(`${hBase}/shares/room/boards`, {
			method: "POST",
			headers: hJson,
			body: JSON.stringify({ agent: "social", session: "reels-room", boards: [] }),
		});
		assert.equal(unexpRes.status, 200);
		assert.equal(host.pine.agents.boards.item(hostNote.id)?.state, "open");
		assert.equal((await guest.pine.remoteShares.boardRead(joined.id, { board: "pr-reels", scope: "agent" })).items.length, 0);
	});

	it("supports Take over as host both online (clean handoff pulling missing artifacts) and offline (outage cache recovery)", async (t) => {
		const host = await harness({
			pine: { http: { host: "127.0.0.1", port: 0, token: "host-to-token" } },
			agents: {
				social: { persona: "# Host\n", agent: { mode: "auto", a2a: { enabled: true } } },
			},
		});
		t.after(() => host.close());
		const guest = await harness({
			pine: { http: { host: "127.0.0.1", port: 0, token: "guest-to-token" } },
			agents: {
				social: { persona: "# Guest\n", agent: { mode: "auto", a2a: { enabled: true } } },
			},
		});
		t.after(() => guest.close());

		let hostOffline = false;
		const activeSockets: Duplex[] = [];
		wireRemoteShareDialer(host, guest, {
			offline: () => hostOffline,
			onStream: (c, s) => {
				activeSockets.push(c, s);
			},
		});

		host.pine.agents.ensureConversation("social", "handoff-room");
		const boardId = host.pine.agents.boards.ensure("local", "social", "handoff-room", "");

		// Stage two real artifacts in host conversation ArtifactStore.
		const art1 = host.pine.artifacts.stageFromBuffer(Buffer.from("SCENE 1: Pine board takeover\n"), {
			scope: { kind: "conversation", agent: "social", session: "handoff-room" },
			name: "script.txt",
			mediaType: "text/plain",
		});
		const art2 = host.pine.artifacts.stageFromBuffer(Buffer.from("SCENE 2: Offline recovery\n"), {
			scope: { kind: "conversation", agent: "social", session: "handoff-room" },
			name: "storyboard.txt",
			mediaType: "text/plain",
		});

		// Seed tasks: open (with art1 + note), taken (depends on open, with art2), blocked, and done (not forked).
		const tOpen = host.pine.agents.boards.post(boardId, {
			kind: "task",
			text: "Draft script",
			by: "owner",
			trust: "owner",
			artifacts: [{ id: art1.id, name: art1.name, mediaType: art1.mediaType, bytes: art1.bytes, sha256: art1.sha256 }],
		});
		host.pine.agents.boards.post(boardId, {
			kind: "note",
			text: "Keep it under 30s",
			about: tOpen.id,
			by: "owner",
			trust: "owner",
		});
		const tTaken = host.pine.agents.boards.post(boardId, {
			kind: "task",
			text: "Render storyboard",
			after: [tOpen.id],
			by: "owner",
			trust: "owner",
			artifacts: [{ id: art2.id, name: art2.name, mediaType: art2.mediaType, bytes: art2.bytes, sha256: art2.sha256 }],
		});
		host.pine.agents.boards.claim(boardId, { holder: "social", run: 10, id: tTaken.id });

		const tBlocked = host.pine.agents.boards.post(boardId, { kind: "task", text: "Pick soundtrack", by: "owner", trust: "owner" });
		host.pine.agents.boards.claim(boardId, { holder: "social", run: 11, id: tBlocked.id });
		host.pine.agents.boards.settle(tBlocked.id, "blocked", "Lo-fi or synth?", { run: 11 });

		const tDone = host.pine.agents.boards.post(boardId, { kind: "task", text: "Old completed task", by: "owner", trust: "owner" });
		host.pine.agents.boards.claim(boardId, { holder: "social", run: 12, id: tDone.id });
		host.pine.agents.boards.settle(tDone.id, "done", "Finished yesterday", { run: 12 });

		const inv = host.pine.shares.createInvite("social", "handoff-room", {
			service: "https://pine.example",
			peerId: host.pine.peers.identity.peerId,
			role: "collaborator",
		});
		const joined = await guest.pine.remoteShares.redeem(inv.link, { displayName: "paul" });

		// Initial read populates persisted local board cache (without pre-caching artifacts).
		const liveRead = await guest.pine.remoteShares.boardRead(joined.id);
		assert.equal(liveRead.cached, undefined);
		assert.equal(liveRead.items.length, 5);
		const cacheFile = path.join(guest.home, "data", "shares", "board-cache", `${joined.id}.json`);
		assert.ok(fs.existsSync(cacheFile), "board cache must be persisted on disk");

		const gBase = `http://127.0.0.1:${guest.pine.http!.port}`;
		const gAuth = { Authorization: "Bearer guest-to-token" };
		const gJson = { ...gAuth, "Content-Type": "application/json" };

		// --- Scenario A: Online Take over as host (clean handoff pulls 100% of active artifacts) ---
		const onlineRes = await fetch(`${gBase}/shares/remote/boards/takeover`, {
			method: "POST",
			headers: gJson,
			body: JSON.stringify({ shareId: joined.id, agent: "social" }),
		});
		assert.equal(onlineRes.status, 200);
		const onlineTakeover = (await onlineRes.json()) as {
			agent: string;
			session: string;
			boardId: number;
			copiedTasks: number;
			copiedNotes: number;
			copiedArtifacts: number;
			missingArtifacts: number;
			offline: boolean;
		};
		assert.equal(onlineTakeover.offline, false);
		assert.equal(onlineTakeover.copiedTasks, 3); // open + taken + blocked (done excluded)
		assert.equal(onlineTakeover.copiedNotes, 1);
		assert.equal(onlineTakeover.copiedArtifacts, 2); // both art1 and art2 pulled on demand!
		assert.equal(onlineTakeover.missingArtifacts, 0);

		const onlineItems = guest.pine.agents.boards.items(onlineTakeover.boardId);
		const forkedOpen = onlineItems.find((i) => i.kind === "task" && i.text === "Draft script");
		const forkedTaken = onlineItems.find((i) => i.kind === "task" && i.text === "Render storyboard");
		const forkedBlocked = onlineItems.find((i) => i.kind === "task" && i.text === "Pick soundtrack");
		const forkedNote = onlineItems.find((i) => i.kind === "note" && i.text === "Keep it under 30s");
		assert.ok(forkedOpen && forkedTaken && forkedBlocked && forkedNote);
		assert.equal(forkedTaken.state, "open", "taken task must be reset to open");
		assert.deepEqual(forkedTaken.after, [forkedOpen.id], "after dependency must be remapped");
		assert.equal(forkedNote.about, forkedOpen.id, "note about must be remapped");
		assert.equal(forkedBlocked.state, "blocked", "blocked task state must be preserved");
		assert.equal(forkedBlocked.result, "Lo-fi or synth?");
		assert.equal(forkedOpen.artifacts?.[0]?.expired, undefined);
		assert.equal(forkedTaken.artifacts?.[0]?.expired, undefined);

		// --- Scenario B: Host goes offline -> boardRead serves local cache & Take over as host recovers from cache ---
		// Seed a 3rd artifact on host, sync board cache via read (NOT downloading art3), then drop host offline!
		const art3 = host.pine.artifacts.stageFromBuffer(Buffer.from("UNCACHED_BYTES"), {
			scope: { kind: "conversation", agent: "social", session: "handoff-room" },
			name: "uncached.bin",
			mediaType: "application/octet-stream",
		});
		host.pine.agents.boards.post(boardId, {
			kind: "task",
			text: "Task with uncached file",
			by: "owner",
			trust: "owner",
			artifacts: [{ id: art3.id, name: art3.name, mediaType: art3.mediaType, bytes: art3.bytes, sha256: art3.sha256 }],
		});
		// Refresh cache while still online (does not download art3 bytes).
		await guest.pine.remoteShares.boardRead(joined.id);

		// Disconnect host.
		hostOffline = true;
		for (const sock of activeSockets) {
			if (!sock.destroyed) sock.destroy();
		}

		// Offline read via Control API returns cached: true with items.
		const cachedHttpRes = await fetch(`${gBase}/shares/remote/${encodeURIComponent(joined.id)}/boards/read`, { headers: gAuth });
		assert.equal(cachedHttpRes.status, 200);
		const cachedBody = (await cachedHttpRes.json()) as { cached?: boolean; items: unknown[] };
		assert.equal(cachedBody.cached, true);
		assert.equal(cachedBody.items.length, 6);

		// Offline Take over as host copies art1 & art2 (already cached from Scenario A) and marks art3 expired/missing.
		const offlineRes = await fetch(`${gBase}/shares/remote/boards/takeover`, {
			method: "POST",
			headers: gJson,
			body: JSON.stringify({ shareId: joined.id, agent: "social" }),
		});
		assert.equal(offlineRes.status, 200);
		const offlineTakeover = (await offlineRes.json()) as {
			boardId: number;
			copiedTasks: number;
			copiedNotes: number;
			copiedArtifacts: number;
			missingArtifacts: number;
			offline: boolean;
		};
		assert.equal(offlineTakeover.offline, true);
		assert.equal(offlineTakeover.copiedTasks, 4);
		assert.equal(offlineTakeover.copiedNotes, 1);
		assert.equal(offlineTakeover.copiedArtifacts, 2);
		assert.equal(offlineTakeover.missingArtifacts, 1);

		// Verify projected board over Control API marks uncached art3 expired while keeping art1 & art2 active.
		const projectedRes = await fetch(`${gBase}/boards/${offlineTakeover.boardId}`, { headers: gAuth });
		assert.equal(projectedRes.status, 200);
		const projectedBoard = (await projectedRes.json()) as {
			tasks: Array<{ text: string; artifacts?: Array<{ name: string; expired?: boolean }> }>;
		};
		const uncachedTask = projectedBoard.tasks.find((i) => i.text === "Task with uncached file");
		assert.ok(uncachedTask);
		assert.equal(uncachedTask.artifacts?.[0]?.expired, true);
		const cachedTask = projectedBoard.tasks.find((i) => i.text === "Draft script");
		assert.ok(cachedTask);
		assert.equal(cachedTask.artifacts?.[0]?.expired, undefined);
	});
});
