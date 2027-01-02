// One-click autonomous shared-board worker bar for collaborator live-share boards and host shared boards.
// Never rendered on ordinary solo conversations — only appears when a board is part of a shared room.
import { PauseIcon, PlayIcon, RotateCwIcon, Share2Icon, SquareIcon, UsersIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { AgentAvatar } from "@/components/agent-avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import type { BoardBrief, RemoteBoardWorkerStatus, RemoteShareSummary, RoomBoardWorkerInfo } from "../api.ts";
import { api } from "../api.ts";
import { store, type Tab, useModel } from "../model.ts";

function statusMeta(st: Pick<RemoteBoardWorkerStatus, "state" | "activeTaskId" | "pauseReason" | "lastError">, online: boolean) {
	if (!online) return { label: "Waiting for host", tone: "muted" as const, spin: false };
	if (st.state === "working") {
		return {
			label: st.activeTaskId ? `Working on #${st.activeTaskId}` : "Working…",
			tone: "active" as const,
			spin: true,
		};
	}
	if (st.state === "watching") return { label: "Watching for tasks", tone: "ok" as const, spin: false };
	if (st.state === "cooldown") return { label: "Retrying soon", tone: "warn" as const, spin: false };
	if (st.pauseReason || st.lastError) return { label: "Paused after errors", tone: "warn" as const, spin: false };
	return { label: "Paused", tone: "muted" as const, spin: false };
}

function StatusDot({ tone, spin }: { tone: "ok" | "active" | "warn" | "muted"; spin?: boolean }) {
	if (spin) return <Spinner className="size-3 shrink-0 text-info" />;
	return (
		<span
			aria-hidden="true"
			className={cn(
				"size-2 shrink-0 rounded-full",
				tone === "ok" && "bg-add",
				tone === "active" && "bg-info",
				tone === "warn" && "bg-amber-500",
				tone === "muted" && "bg-muted-foreground/45",
			)}
		/>
	);
}

function PeerWorkerChip({ info }: { info: RoomBoardWorkerInfo }) {
	const who = info.owner === "host" ? `${info.agentId} (${info.ownerName})` : `${info.agentId} (${info.ownerName})`;
	const label =
		info.state === "working"
			? info.activeTaskId
				? `Working on #${info.activeTaskId}`
				: "Working"
			: info.state === "watching"
				? "Watching"
				: info.state === "cooldown"
					? "Retrying"
					: "Paused";
	return (
		<span
			data-slot="peer-board-worker"
			className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-border/60 bg-background/80 px-2 py-0.5 text-[11px] text-muted-foreground"
		>
			<AgentAvatar agent={{ id: info.agentId, color: info.color, initials: info.initials }} size="xs" />
			<span className="truncate font-medium text-foreground">{who}</span>
			<StatusDot tone={info.state === "working" ? "active" : info.state === "watching" ? "ok" : info.state === "cooldown" ? "warn" : "muted"} spin={info.state === "working"} />
			<span className="shrink-0">{label}</span>
		</span>
	);
}

/** Pick the most natural default local agent for a collaborator remote board. */
export function defaultCollaboratorAgentId(share: RemoteShareSummary | undefined, boardName?: string): string {
	const agents = store.agents;
	if (!agents.length) return "";
	const brought = (share?.broughtAgents ?? []).find((id) => agents.some((a) => a.id === id));
	if (brought) return brought;
	if (boardName) {
		const lower = boardName.toLowerCase();
		const byBoard = agents.find((a) => !a.main && (lower === a.id.toLowerCase() || lower.includes(a.id.toLowerCase())));
		if (byBoard) return byBoard.id;
	}
	const specialist = agents.find((a) => !a.main);
	if (specialist) return specialist.id;
	const main = agents.find((a) => a.main);
	return main?.id ?? agents[0].id;
}

export function BoardWorkersBar({
	tab,
	board,
	isLiveShare,
	liveShare,
	boardLabel,
}: {
	tab: Tab;
	board: BoardBrief;
	isLiveShare: boolean;
	liveShare?: RemoteShareSummary;
	boardLabel: string;
}) {
	useModel(store);
	const [busy, setBusy] = useState(false);
	const boardScope: "local" | "agent" = board.scope === "agent" ? "agent" : "local";
	const boardName = board.name || "";
	const localAgents = store.agents;
	const remoteLocalWorkers =
		isLiveShare && liveShare
			? store.remoteBoardWorkersOf(liveShare.id).filter((w) => w.boardScope === boardScope && w.boardName === boardName)
			: [];
	const activeRemoteWorker = remoteLocalWorkers.find((w) => w.enabled) ?? remoteLocalWorkers[0];
	const defaultAgent = activeRemoteWorker?.agentId || defaultCollaboratorAgentId(liveShare, board.name);
	const [pickedAgent, setPickedAgent] = useState<string>(defaultAgent);
	useEffect(() => {
		if (!isLiveShare) return;
		if (activeRemoteWorker?.agentId) {
			setPickedAgent(activeRemoteWorker.agentId);
		} else if (!localAgents.some((a) => a.id === pickedAgent)) {
			setPickedAgent(defaultAgent);
		}
	}, [isLiveShare, activeRemoteWorker?.agentId, defaultAgent, liveShare?.id, board.id, localAgents, pickedAgent]);

	// ── Collaborator / remote room board ────────────────────────────────────────
	if (isLiveShare) {
		if (!liveShare || !store.canLiveShareBoard(liveShare)) return null;
		const online = Boolean(liveShare.online && !liveShare.revoked);
		const activeWorker = activeRemoteWorker;

		const chosenAgentId = activeWorker?.agentId || pickedAgent || defaultAgent;
		const chosenAgent = localAgents.find((a) => a.id === chosenAgentId);
		const agentItems = localAgents.map((a) => ({ value: a.id, label: a.id }));

		const otherRoomWorkers = store
			.roomBoardWorkersOf(liveShare.id)
			.filter(
				(w) =>
					w.boardScope === boardScope &&
					w.boardName === boardName &&
					!(w.owner === "guest" && w.grantId === liveShare.grantId && w.agentId === chosenAgentId),
			);

		const toggleWorker = async (enabled: boolean, retryNow = false) => {
			if (!chosenAgentId || busy) return;
			setBusy(true);
			try {
				await store.setRemoteBoardWorker(liveShare.id, {
					agent: chosenAgentId,
					board: boardName,
					scope: boardScope,
					enabled,
					retryNow,
					boardLabel,
				});
			} finally {
				setBusy(false);
			}
		};

		if (!localAgents.length) return null;

		const isEnabled = Boolean(activeWorker?.enabled);
		const meta = activeWorker ? statusMeta(activeWorker, online) : undefined;
		const isWorking = Boolean(isEnabled && activeWorker?.state === "working");
		const isAutoPaused = Boolean(isEnabled && activeWorker?.state === "paused" && online && (activeWorker.pauseReason || activeWorker.lastError));
		const isCooldown = Boolean(isEnabled && activeWorker?.state === "cooldown" && online);

		return (
			<div
				data-slot="board-workers-bar"
				className="flex flex-none flex-col gap-2 border-b border-line-soft bg-muted/30 px-2.5 py-2 text-xs"
			>
				{!isEnabled ? (
					<div className="flex flex-col gap-1.5">
						<div className="flex flex-wrap items-center gap-1.5">
							{localAgents.length > 1 ? (
								<Select items={agentItems} value={chosenAgentId} onValueChange={(v) => v && setPickedAgent(v)}>
									<SelectTrigger size="sm" aria-label="Choose which agent works on this board" className="h-7 w-auto min-w-24">
										<SelectValue>
											<span className="inline-flex items-center gap-1.5 truncate">
												{chosenAgent ? <AgentAvatar agent={chosenAgent} size="xs" /> : null}
												<span className="truncate">{chosenAgentId}</span>
											</span>
										</SelectValue>
									</SelectTrigger>
									<SelectContent align="start">
										<SelectGroup>
											{agentItems.map((it) => (
												<SelectItem key={it.value} value={it.value}>
													{it.label}
												</SelectItem>
											))}
										</SelectGroup>
									</SelectContent>
								</Select>
							) : null}
							<Button
								size="xs"
								variant="default"
								data-action="enable-board-worker"
								disabled={busy || !online}
								onClick={() => void toggleWorker(true)}
							>
								{busy ? <Spinner data-icon="inline-start" /> : <PlayIcon data-icon="inline-start" />}
								Let {chosenAgentId} work on this board
							</Button>
						</div>
						<p className="text-[11px] leading-snug text-muted-foreground">
							{online
								? `${chosenAgentId} will pick up open tasks automatically inside its own workspace.`
								: "Reconnect to the host to let your agent work on this board."}
						</p>
					</div>
				) : (
					<div className="flex flex-col gap-1.5">
						<div className="flex flex-wrap items-center justify-between gap-2">
							<div className="flex min-w-0 items-center gap-1.5">
								{chosenAgent ? <AgentAvatar agent={chosenAgent} size="xs" /> : null}
								<span className="truncate font-medium text-foreground">{chosenAgentId}</span>
								{meta ? (
									<Badge variant="secondary" className="h-5 gap-1.5 px-2 text-[11px] font-normal">
										<StatusDot tone={meta.tone} spin={meta.spin} />
										<span className="truncate">{meta.label}</span>
									</Badge>
								) : null}
							</div>
							<div className="flex shrink-0 items-center gap-1">
								{isCooldown || isAutoPaused ? (
									<Button
										size="xs"
										variant="secondary"
										data-action="retry-board-worker"
										disabled={busy || !online}
										onClick={() => void toggleWorker(true, true)}
									>
										{busy ? <Spinner data-icon="inline-start" /> : <RotateCwIcon data-icon="inline-start" />}
										{isAutoPaused ? "Resume" : "Retry now"}
									</Button>
								) : null}
								<Button
									size="xs"
									variant={isWorking ? "destructive" : "outline"}
									data-action="pause-board-worker"
									disabled={busy}
									onClick={() => void toggleWorker(false)}
								>
									{busy ? (
										<Spinner data-icon="inline-start" />
									) : isWorking ? (
										<SquareIcon data-icon="inline-start" />
									) : (
										<PauseIcon data-icon="inline-start" />
									)}
									{isWorking ? "Stop" : "Pause"}
								</Button>
							</div>
						</div>
						{activeWorker?.pauseReason || activeWorker?.lastError ? (
							<p className="text-[11px] leading-snug text-muted-foreground">
								{activeWorker.pauseReason || activeWorker.lastError}
							</p>
						) : null}
					</div>
				)}
				{otherRoomWorkers.length > 0 ? (
					<div className="flex flex-wrap items-center gap-1.5 pt-0.5">
						{otherRoomWorkers.map((w) => (
							<PeerWorkerChip key={`${w.owner}:${w.grantId ?? "host"}:${w.agentId}`} info={w} />
						))}
					</div>
				) : null}
			</div>
		);
	}

	// ── Host shared conversation board (never shown on ordinary solo boards) ────
	const share = store.shareOf(tab.agent, tab.session);
	if (!share || (share.grants.length === 0 && share.invites.length === 0)) return null;

	const isAgentBoard = board.scope === "agent" && board.name.length > 0;
	const exposedBoards = share.exposedBoards ?? [];
	const isSharedInRoom = !isAgentBoard || exposedBoards.includes(board.name);
	const hasBoardCollaborators =
		share.grants.some((g) => g.role === "collaborator" || g.ownerPeer) ||
		share.invites.some((inv) => inv.role === "collaborator");
	const nonCollabGrants = share.grants.filter((g) => g.role !== "collaborator" && !g.ownerPeer);

	const hostWorker = (share.hostBoardWorkers ?? []).find(
		(w) => w.boardScope === boardScope && w.boardName === boardName,
	);
	const peerWorkers = (share.boardWorkers ?? []).filter(
		(w) => w.boardScope === boardScope && w.boardName === boardName && w.owner === "guest",
	);

	const shareThisBoard = async (shareIt: boolean) => {
		if (!isAgentBoard || busy) return;
		setBusy(true);
		try {
			const next = shareIt
				? [...new Set([...exposedBoards, board.name])]
				: exposedBoards.filter((n) => n !== board.name);
			await api.shareSetRoomBoards(tab.agent, tab.session, next);
			await store.refreshShares();
			store.flash(shareIt ? `Shared "${board.name}" in this room.` : `Stopped sharing "${board.name}" in this room.`, shareIt ? "good" : undefined);
		} catch (err) {
			store.flash(err instanceof Error ? err.message : String(err), "warn", 6000);
		} finally {
			setBusy(false);
		}
	};

	const promoteSingleGuest = async () => {
		if (nonCollabGrants.length !== 1 || busy) return;
		const guest = nonCollabGrants[0];
		setBusy(true);
		try {
			await api.shareUpdateGrant(guest.id, "collaborator");
			await store.refreshShares();
			store.flash(`${guest.device} can now collaborate on this board.`, "good");
		} catch (err) {
			store.flash(err instanceof Error ? err.message : String(err), "warn", 6000);
		} finally {
			setBusy(false);
		}
	};

	const toggleHostWorker = async (enabled: boolean, retryNow = false) => {
		if (busy) return;
		setBusy(true);
		try {
			await store.setHostBoardWorker(tab.agent, tab.session, {
				board: boardName,
				scope: boardScope,
				enabled,
				retryNow,
				boardLabel,
			});
		} finally {
			setBusy(false);
		}
	};

	// Case A: Agent board isn't shared in this room yet -> 1-click "Share in this room"
	if (isAgentBoard && !isSharedInRoom) {
		return (
			<div
				data-slot="board-workers-bar"
				className="flex flex-none flex-wrap items-center justify-between gap-2 border-b border-line-soft bg-muted/30 px-2.5 py-2 text-xs"
			>
				<span className="min-w-0 text-muted-foreground">Only you can see this board.</span>
				<Button size="xs" variant="secondary" data-action="share-board-in-room" disabled={busy} onClick={() => void shareThisBoard(true)}>
					{busy ? <Spinner data-icon="inline-start" /> : <Share2Icon data-icon="inline-start" />}
					Share in this room
				</Button>
			</div>
		);
	}

	// Case B: Room has guests, but none have collaborator access yet
	if (!hasBoardCollaborators && nonCollabGrants.length > 0) {
		const single = nonCollabGrants.length === 1 ? nonCollabGrants[0] : undefined;
		return (
			<div
				data-slot="board-workers-bar"
				className="flex flex-none flex-wrap items-center justify-between gap-2 border-b border-line-soft bg-muted/30 px-2.5 py-2 text-xs"
			>
				<span className="min-w-0 text-muted-foreground">
					{single ? `${single.device} can't see this board yet.` : "Guests in this room can't see this board yet."}
				</span>
				{single ? (
					<Button size="xs" variant="secondary" data-action="promote-collaborator" disabled={busy} onClick={() => void promoteSingleGuest()}>
						{busy ? <Spinner data-icon="inline-start" /> : <UsersIcon data-icon="inline-start" />}
						Share board with {single.device}
					</Button>
				) : (
					<Button size="xs" variant="secondary" onClick={() => store.openParticipants()}>
						<UsersIcon data-icon="inline-start" />
						Manage access
					</Button>
				)}
			</div>
		);
	}

	// Case C: Shared board with collaborator access -> Host agent auto-work toggle + live collaborator statuses
	const hostAgent = store.agent(tab.agent);
	const hostEnabled = Boolean(hostWorker?.enabled);
	const hostMeta = hostWorker ? statusMeta(hostWorker, true) : undefined;
	const hostWorking = Boolean(hostEnabled && hostWorker?.state === "working");
	const hostRetryable = Boolean(hostEnabled && (hostWorker?.state === "cooldown" || (hostWorker?.state === "paused" && (hostWorker.pauseReason || hostWorker.lastError))));

	return (
		<div
			data-slot="board-workers-bar"
			className="flex flex-none flex-col gap-2 border-b border-line-soft bg-muted/30 px-2.5 py-2 text-xs"
		>
			<div className="flex flex-wrap items-center justify-between gap-2">
				<div className="flex min-w-0 items-center gap-1.5">
					{hostAgent ? <AgentAvatar agent={hostAgent} size="xs" /> : null}
					<span className="truncate font-medium text-foreground">{tab.agent}</span>
					{hostEnabled && hostMeta ? (
						<Badge variant="secondary" className="h-5 gap-1.5 px-2 text-[11px] font-normal">
							<StatusDot tone={hostMeta.tone} spin={hostMeta.spin} />
							<span className="truncate">{hostMeta.label}</span>
						</Badge>
					) : (
						<span className="truncate text-muted-foreground">Shared with collaborators</span>
					)}
				</div>
				<div className="flex shrink-0 items-center gap-1">
					{!hostEnabled ? (
						<Button size="xs" variant="secondary" data-action="enable-host-board-worker" disabled={busy} onClick={() => void toggleHostWorker(true)}>
							{busy ? <Spinner data-icon="inline-start" /> : <PlayIcon data-icon="inline-start" />}
							Let {tab.agent} work on this board
						</Button>
					) : (
						<>
							{hostRetryable ? (
								<Button size="xs" variant="secondary" disabled={busy} onClick={() => void toggleHostWorker(true, true)}>
									{busy ? <Spinner data-icon="inline-start" /> : <RotateCwIcon data-icon="inline-start" />}
									{hostWorker?.state === "paused" ? "Resume" : "Retry now"}
								</Button>
							) : null}
							<Button
								size="xs"
								variant={hostWorking ? "destructive" : "outline"}
								data-action="pause-host-board-worker"
								disabled={busy}
								onClick={() => void toggleHostWorker(false)}
							>
								{busy ? (
									<Spinner data-icon="inline-start" />
								) : hostWorking ? (
									<SquareIcon data-icon="inline-start" />
								) : (
									<PauseIcon data-icon="inline-start" />
								)}
								{hostWorking ? "Stop" : "Pause"}
							</Button>
						</>
					)}
					{isAgentBoard ? (
						<Button size="xs" variant="ghost" className="text-muted-foreground" disabled={busy} onClick={() => void shareThisBoard(false)}>
							Unshare
						</Button>
					) : null}
				</div>
			</div>
			{peerWorkers.length > 0 ? (
				<div className="flex flex-wrap items-center gap-1.5">
					{peerWorkers.map((w) => (
						<PeerWorkerChip key={`${w.grantId ?? "guest"}:${w.agentId}`} info={w} />
					))}
				</div>
			) : null}
		</div>
	);
}
