import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { BoardItem } from "../src/boards.ts";
import {
	BOARD_WORKER_BACKOFF_MS,
	BOARD_WORKER_MAX_CONSECUTIVE_FAILURES,
	BOARD_WORKER_MAX_TURNS_PER_WINDOW,
	BOARD_WORKER_MIN_GAP_MS,
	BOARD_WORKER_WINDOW_MS,
	canStartBoardWorkerTurn,
	computeBoardWorkerState,
	emptyBoardWorkerRuntime,
	formatBoardWorkerPrompt,
	isRemoteBoardWorkerAuthorized,
	markBoardWorkerFailed,
	markBoardWorkerFinished,
	markBoardWorkerStarted,
	normalizeBoardWorkerScope,
	readyTasksForAgent,
	readyTasksSignature,
	resetBoardWorkerRuntime,
} from "../src/remote-board-worker.ts";

function task(partial: Partial<BoardItem> & { id: number; text: string }): BoardItem {
	return {
		board: 1,
		kind: "task",
		state: "open",
		by: "owner",
		trust: "owner",
		after: [],
		created: 1_000,
		updated: 1_000,
		...partial,
	};
}

describe("remote-board-worker pure state machine & guards", () => {
	it("normalizes board scopes cleanly", () => {
		assert.deepEqual(normalizeBoardWorkerScope("", "agent"), { boardName: "", boardScope: "local" });
		assert.deepEqual(normalizeBoardWorkerScope("  PR-Reels ", "agent"), { boardName: "pr-reels", boardScope: "agent" });
		assert.deepEqual(normalizeBoardWorkerScope("Sprint", undefined), { boardName: "sprint", boardScope: "local" });
	});

	it("enforces authorization matrix across revoke, role, exposedBoards, and agent deletion", () => {
		const localCfg = { agentId: "reels", boardName: "", boardScope: "local" as const };
		const agentCfg = { agentId: "reels", boardName: "pr-reels", boardScope: "agent" as const };

		assert.equal(
			isRemoteBoardWorkerAuthorized(localCfg, {
				role: "collaborator",
				boardAccess: "collaborator",
				agentExists: true,
			}),
			true,
		);
		assert.equal(
			isRemoteBoardWorkerAuthorized(localCfg, {
				revoked: true,
				role: "collaborator",
				boardAccess: "collaborator",
				agentExists: true,
			}),
			false,
		);
		assert.equal(
			isRemoteBoardWorkerAuthorized(localCfg, {
				role: "chat",
				boardAccess: "none",
				agentExists: true,
			}),
			false,
		);
		assert.equal(
			isRemoteBoardWorkerAuthorized(localCfg, {
				role: "collaborator",
				boardAccess: "collaborator",
				agentExists: false,
			}),
			false,
		);
		assert.equal(
			isRemoteBoardWorkerAuthorized(agentCfg, {
				role: "collaborator",
				boardAccess: "collaborator",
				exposedBoards: ["pr-reels"],
				agentExists: true,
			}),
			true,
		);
		assert.equal(
			isRemoteBoardWorkerAuthorized(agentCfg, {
				role: "collaborator",
				boardAccess: "collaborator",
				exposedBoards: ["other"],
				agentExists: true,
			}),
			false,
		);
	});

	it("filters ready tasks by after-dependencies and @handle agent routing", () => {
		const items: BoardItem[] = [
			task({ id: 1, text: "Render reel for @pine-reels", state: "open" }),
			task({ id: 2, text: "Draft X post for @pine-social", state: "open", after: [1] }),
			task({ id: 3, text: "Publish caption @pine-social", state: "open" }),
			task({ id: 4, text: "General QA check (unassigned)", state: "open" }),
			task({ id: 5, text: "Already finished", state: "done" }),
			task({ id: 6, text: "Unblocked follow-up for @pine-reels:Paul", state: "open", after: [5] }),
			{ ...task({ id: 7, text: "Loose note" }), kind: "note", state: "" },
		];

		const forReels = readyTasksForAgent(items, "pine-reels", ["pine-social"]);
		assert.deepEqual(
			forReels.map((t) => t.id),
			[1, 4, 6],
		);

		const forSocial = readyTasksForAgent(items, "pine-social", ["pine-reels:Paul"]);
		assert.deepEqual(
			forSocial.map((t) => t.id),
			[3, 4],
		);
	});

	it("enforces concurrency cap, min-gap, declined-signature guard, failure backoff, auto-pause, and window budget", () => {
		const t0 = 100_000;
		const sig = readyTasksSignature([task({ id: 1, text: "a", updated: 50 })]);
		let rt = emptyBoardWorkerRuntime();

		// Starts cleanly
		assert.deepEqual(canStartBoardWorkerTurn(rt, t0, sig), { ok: true });
		rt = markBoardWorkerStarted(rt, t0, 1, "a");
		assert.equal(computeBoardWorkerState({ enabled: true }, rt, t0, true), "working");
		assert.deepEqual(canStartBoardWorkerTurn(rt, t0 + 10, sig), { ok: false, reason: "busy" });

		// Declining tasks without claiming sets declinedSig so identical board won't loop
		rt = markBoardWorkerFinished(rt, t0 + 500, { claimedAny: false, readySig: sig });
		assert.deepEqual(canStartBoardWorkerTurn(rt, t0 + 5_000, sig), { ok: false, reason: "declined" });
		// New task signature wakes cleanly
		const sig2 = readyTasksSignature([task({ id: 2, text: "b", updated: 60 })]);
		assert.deepEqual(canStartBoardWorkerTurn(rt, t0 + 5_000, sig2), { ok: true });

		// Min gap between back-to-back turns
		const doneRt = markBoardWorkerFinished(markBoardWorkerStarted(emptyBoardWorkerRuntime(), t0), t0 + 100, {
			claimedAny: true,
			settledOutcome: "done",
			readySig: sig,
		});
		const gapRes = canStartBoardWorkerTurn(doneRt, t0 + 200, sig2);
		assert.equal(gapRes.ok, false);
		if (!gapRes.ok) {
			assert.equal(gapRes.reason, "min_gap");
			assert.ok((gapRes.waitMs ?? 0) > 0 && (gapRes.waitMs ?? 0) <= BOARD_WORKER_MIN_GAP_MS);
		}

		// Exponential failure backoff -> auto-pause on 4th consecutive failure
		let failRt = emptyBoardWorkerRuntime();
		let now = t0;
		for (let i = 0; i < BOARD_WORKER_MAX_CONSECUTIVE_FAILURES - 1; i++) {
			failRt = markBoardWorkerFailed(failRt, now, `err ${i + 1}`);
			assert.equal(failRt.autoPaused, false);
			assert.equal(failRt.cooldownUntil, now + BOARD_WORKER_BACKOFF_MS[i]);
			assert.equal(computeBoardWorkerState({ enabled: true }, failRt, now + 10, true), "cooldown");
			const blocked = canStartBoardWorkerTurn(failRt, now + 10, sig);
			assert.equal(blocked.ok, false);
			if (!blocked.ok) assert.equal(blocked.reason, "cooldown");
			now += BOARD_WORKER_BACKOFF_MS[i] + 10;
		}
		failRt = markBoardWorkerFailed(failRt, now, "err 4");
		assert.equal(failRt.autoPaused, true);
		assert.equal(computeBoardWorkerState({ enabled: true }, failRt, now + 1_000_000, true), "paused");
		assert.deepEqual(canStartBoardWorkerTurn(failRt, now + 1_000_000, sig), { ok: false, reason: "paused" });

		// Manual reset resumes cleanly
		const resetRt = resetBoardWorkerRuntime(failRt);
		assert.equal(computeBoardWorkerState({ enabled: true }, resetRt, now + 2_000, true), "watching");
		assert.deepEqual(canStartBoardWorkerTurn(resetRt, now + 2_000, sig), { ok: true });

		// Offline always reports paused
		assert.equal(computeBoardWorkerState({ enabled: true }, emptyBoardWorkerRuntime(), t0, false), "paused");

		// Rolling window budget caps runaway turns
		const busyWindowRt = {
			...emptyBoardWorkerRuntime(),
			recentStarts: Array.from({ length: BOARD_WORKER_MAX_TURNS_PER_WINDOW }, (_, i) => t0 + i * 1_000),
		};
		const budgetCheck = canStartBoardWorkerTurn(busyWindowRt, t0 + 30_000, sig);
		assert.equal(budgetCheck.ok, false);
		if (!budgetCheck.ok) assert.equal(budgetCheck.reason, "budget");
		assert.deepEqual(canStartBoardWorkerTurn(busyWindowRt, t0 + BOARD_WORKER_WINDOW_MS + 1, sig), { ok: true });
	});

	it("formats concrete board worker prompts with remote vs host claim hints", () => {
		const remotePrompt = formatBoardWorkerPrompt({
			agentId: "reels",
			boardName: "pr-reels",
			boardLabel: "pr-reels",
			hostName: "Antoine",
			readyTasks: [task({ id: 1, text: "Render reel #919" })],
			isRemote: true,
		});
		assert.match(remotePrompt, /leave "board" empty/);
		assert.match(remotePrompt, /hosted by Antoine/);
		assert.match(remotePrompt, /#1/);

		const hostPrompt = formatBoardWorkerPrompt({
			agentId: "social",
			boardName: "pr-reels",
			boardLabel: "pr-reels",
			hostName: "Antoine",
			readyTasks: [task({ id: 2, text: "Draft post" })],
			isRemote: false,
		});
		assert.match(hostPrompt, /board: "pr-reels"/);
	});
});
