// Live-reference sharing controls, split into two distinct jobs with zero duplication:
// - `ComposerShareButton` (next to `+` in the composer): create invite links ("This chat" vs "<agent> agent").
// - `ConversationShareControl` (header chip): view and manage who is participating in this chat.
import { BotIcon, CheckIcon, ClockIcon, CopyIcon, EyeIcon, Link2Icon, Link2OffIcon, MessageSquareIcon, RadioIcon, Trash2Icon, XIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "cn";
import { AgentAvatar } from "@/components/agent-avatar";
import { HoverTooltip } from "@/components/hover-tooltip";
import { Button } from "@/components/ui/button";
import { InputGroupButton } from "@/components/ui/input-group";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Separator } from "@/components/ui/separator";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useIsMobile } from "@/hooks/use-mobile";
import type { ConversationShareSummary, RemoteShareSummary, ShareRole } from "../api.ts";
import { store, type Tab, useModel } from "../model.ts";
import { anchorOf, canShareText, shareIcon, shareUrl } from "../share.ts";
import { ago, plural, until } from "../text.ts";

type ShareScope = "chat" | "agent";
type ChatShareMode = "viewer" | "chat";

function roleLabel(role: ShareRole, agent: string): string {
	return role === "chat" ? "Can chat" : role === "agent" ? `${agent} agent` : "View only";
}

function inviteLabel(role: ShareRole, agent: string): string {
	return role === "chat" ? "Chat link" : role === "agent" ? `${agent} agent link` : "View-only link";
}

/** Composer Share popover body: create links for "This chat" or "<agent> agent". */
function ShareCreateBody({
	agent,
	session,
	isDraft,
	share,
	agentShare,
	onClose,
}: {
	agent: string;
	session: string;
	isDraft?: boolean;
	share?: ConversationShareSummary;
	agentShare?: ConversationShareSummary;
	onClose: () => void;
}) {
	const [scope, setScope] = useState<ShareScope>(isDraft ? "agent" : "chat");
	const [chatMode, setChatMode] = useState<ChatShareMode>(() =>
		share?.grants.some((g) => g.role === "viewer") && !share?.grants.some((g) => g.role === "chat") ? "viewer" : "chat",
	);
	const [creating, setCreating] = useState(false);
	const [busyId, setBusyId] = useState<string | undefined>();
	const [stopping, setStopping] = useState(false);
	const canNativeShare = canShareText();
	const ShareGlyph = shareIcon();

	useEffect(() => {
		if (isDraft && scope !== "agent") setScope("agent");
	}, [isDraft, scope]);

	const isAgentScope = scope === "agent";
	const activeRole: ShareRole = isAgentScope ? "agent" : chatMode;

	const createLink = async () => {
		if (creating) return;
		setCreating(true);
		try {
			await store.createAndCopyShareLink(agent, session, activeRole);
		} finally {
			setCreating(false);
		}
	};

	const createAndNativeShare = async (el: HTMLButtonElement | null) => {
		if (creating) return;
		setCreating(true);
		try {
			const inv = await store.createAndCopyShareLink(agent, session, activeRole);
			if (inv) {
				await shareUrl(inv.link, { title: activeRole === "agent" ? agent : store.titleOf(agent, session), anchor: anchorOf(el) });
			}
		} finally {
			setCreating(false);
		}
	};

	const revokeGrant = async (id: string) => {
		setBusyId(id);
		try {
			await store.revokeShareGrant(id);
		} finally {
			setBusyId(undefined);
		}
	};

	const revokeInvite = async (id: string) => {
		setBusyId(id);
		try {
			await store.revokeShareInvite(id);
		} finally {
			setBusyId(undefined);
		}
	};

	const stopAgentShare = async () => {
		if (!agentShare) return;
		setStopping(true);
		try {
			await store.stopSharing(agent, "");
			onClose();
		} finally {
			setStopping(false);
		}
	};

	const agentGrants = agentShare?.grants ?? [];
	const agentInvites = agentShare?.invites ?? [];

	const chatOptions: Array<{ mode: ChatShareMode; title: string; desc: string; icon: typeof EyeIcon }> = [
		{
			mode: "viewer",
			title: "View only",
			desc: "Follow along live, read-only",
			icon: EyeIcon,
		},
		{
			mode: "chat",
			title: "Can chat",
			desc: `Write messages here; only you run ${agent}`,
			icon: MessageSquareIcon,
		},
	];

	return (
		<div className="flex flex-col text-sm">
			<Tabs
				value={scope}
				onValueChange={(v) => {
					if (v === "chat" || v === "agent") setScope(v);
				}}
				className="gap-0"
			>
				<div className="px-3 pt-3 pb-2">
					<TabsList className="w-full">
						<TabsTrigger value="chat" disabled={isDraft} className="text-xs">
							<MessageSquareIcon className="size-3.5!" />
							This chat
						</TabsTrigger>
						<TabsTrigger value="agent" className="text-xs">
							<BotIcon className="size-3.5!" />
							{agent} agent
						</TabsTrigger>
					</TabsList>
				</div>

				<TabsContent value="chat" className="flex flex-col">
					<div className="px-3.5 pb-2 text-xs text-muted-foreground">
						Share this conversation live over P2P. Opens in Pine or any browser.
					</div>
					<div className="flex flex-col gap-1 px-2.5 pb-2.5" role="radiogroup" aria-label="Chat access">
						{chatOptions.map((opt) => {
							const Icon = opt.icon;
							const selected = chatMode === opt.mode;
							return (
								<button
									key={opt.mode}
									type="button"
									role="radio"
									aria-checked={selected}
									onClick={() => setChatMode(opt.mode)}
									className={cn(
										"flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
										selected ? "bg-muted text-foreground" : "text-foreground/90 hover:bg-muted/50",
									)}
								>
									<Icon className={cn("mt-0.5 size-4 shrink-0", selected ? "text-info" : "text-muted-foreground")} />
									<div className="min-w-0 flex-1">
										<div className="text-xs font-medium leading-snug">{opt.title}</div>
										<div className="text-[11px] leading-snug text-muted-foreground">{opt.desc}</div>
									</div>
									{selected ? <CheckIcon className="mt-0.5 size-4 shrink-0 text-info" /> : null}
								</button>
							);
						})}
					</div>
				</TabsContent>

				<TabsContent value="agent" className="flex flex-col">
					<div className="px-3.5 pb-3 text-xs leading-relaxed text-muted-foreground">
						Let someone invite <span className="font-medium text-foreground">{agent}</span> into their chat. Shares its blueprint (<code className="text-[11px]">AGENTS.md</code>, <code className="text-[11px]">SOUL.md</code>, <code className="text-[11px]">TOOLS.md</code>, own skills, and integration names) — read-only, with no access to your chats, memory, shared setup, files, tools, or keys.
					</div>
				</TabsContent>
			</Tabs>

			<div className="flex items-center gap-1.5 px-3.5 pb-3">
				<Button
					size="sm"
					variant="secondary"
					className="flex-1 justify-center"
					disabled={creating || (scope === "chat" && isDraft)}
					onClick={() => void createLink()}
				>
					{creating ? <Spinner data-icon="inline-start" /> : <Link2Icon data-icon="inline-start" />}
					{isAgentScope ? `Copy ${agent} link` : "Copy chat link"}
				</Button>
				{canNativeShare ? (
					<HoverTooltip>
						<TooltipTrigger
							render={
								<Button
									size="icon-sm"
									variant="outline"
									disabled={creating || (scope === "chat" && isDraft)}
									aria-label="Create and share link"
									onClick={(e) => void createAndNativeShare(e.currentTarget)}
								/>
							}
						>
							<ShareGlyph />
						</TooltipTrigger>
						<TooltipContent>Share…</TooltipContent>
					</HoverTooltip>
				) : null}
			</div>

			{/* Agent-level shares have no conversation header chip, so their connected guests & links live on the agent tab. */}
			{isAgentScope && agentGrants.length > 0 ? (
				<>
					<Separator />
					<div className="flex flex-col gap-1 px-3.5 py-2.5">
						<div className="text-xs font-medium text-muted-foreground">
							Connected to {agent} ({agentGrants.length})
						</div>
						<div className="flex max-h-40 flex-col gap-1.5 overflow-y-auto pt-0.5">
							{agentGrants.map((g) => (
								<div key={g.id} className="flex items-center gap-2 rounded-md py-0.5">
									<span className="grid size-4 shrink-0 place-items-center" aria-hidden="true">
										<span
											className={cn(
												"size-2 rounded-full",
												g.online ? "bg-add" : "bg-muted-foreground/40",
											)}
										/>
									</span>
									<div className="min-w-0 flex-1">
										<div className="truncate text-xs font-medium text-foreground">{g.device}</div>
										<div className="truncate text-[11px] text-muted-foreground">
											{g.online ? "Live now" : `Last seen ${ago(g.lastSeenAt)}`}
										</div>
									</div>
									<Button
										variant="ghost"
										size="xs"
										disabled={busyId === g.id}
										className="shrink-0 text-destructive/80 hover:bg-destructive/10 hover:text-destructive"
										onClick={() => void revokeGrant(g.id)}
									>
										{busyId === g.id ? <Spinner /> : "Revoke"}
									</Button>
								</div>
							))}
						</div>
					</div>
				</>
			) : null}

			{isAgentScope && agentInvites.length > 0 ? (
				<>
					<Separator />
					<div className="flex flex-col gap-1 px-3.5 py-2.5">
						<div className="text-xs font-medium text-muted-foreground">
							{plural(agentInvites.length, "unused invite link")}
						</div>
						<div className="flex max-h-32 flex-col gap-1.5 overflow-y-auto pt-0.5">
							{agentInvites.map((inv) => {
								const cachedLink = store.lastCreatedInviteLinks.get(inv.id);
								return (
									<div key={inv.id} className="flex items-center gap-2 rounded-md py-0.5">
										<span className="grid size-4 shrink-0 place-items-center text-muted-foreground" aria-hidden="true">
											<ClockIcon className="size-3.5" />
										</span>
										<div className="min-w-0 flex-1">
											<div className="truncate text-xs font-medium text-foreground">
												{inviteLabel(inv.role, agent)}
											</div>
											<div className="truncate text-[11px] text-muted-foreground">
												Not opened yet · expires {until(inv.expiresAt)}
											</div>
										</div>
										{cachedLink ? (
											<HoverTooltip>
												<TooltipTrigger
													render={
														<Button
															variant="ghost"
															size="icon-xs"
															aria-label="Copy link"
															onClick={() => void store.copyText(cachedLink, "Link copied.")}
														/>
													}
												>
													<CopyIcon />
												</TooltipTrigger>
												<TooltipContent>Copy link</TooltipContent>
											</HoverTooltip>
										) : null}
										<HoverTooltip>
											<TooltipTrigger
												render={
													<Button
														variant="ghost"
														size="icon-xs"
														disabled={busyId === inv.id}
														aria-label="Cancel unused invite link"
														className="text-muted-foreground hover:text-destructive"
														onClick={() => void revokeInvite(inv.id)}
													/>
												}
											>
												{busyId === inv.id ? <Spinner /> : <XIcon />}
											</TooltipTrigger>
											<TooltipContent>Cancel</TooltipContent>
										</HoverTooltip>
									</div>
								);
							})}
						</div>
					</div>
				</>
			) : null}

			{isAgentScope && agentShare ? (
				<>
					<Separator />
					<div className="p-2">
						<Button
							variant="ghost"
							size="sm"
							disabled={stopping}
							className="w-full justify-start gap-2 border-0 px-1.5 text-destructive hover:bg-destructive/10 hover:text-destructive"
							onClick={() => void stopAgentShare()}
						>
							<span className="grid size-4 shrink-0 place-items-center" aria-hidden="true">
								{stopping ? <Spinner className="size-3.5" /> : agentGrants.length ? <Link2OffIcon className="size-3.5" /> : <Trash2Icon className="size-3.5" />}
							</span>
							Stop sharing {agent}
						</Button>
					</div>
				</>
			) : null}
		</div>
	);
}

/** Header Participants popover body: strictly who is in this chat, plus unused chat links and stop-sharing. */
function ParticipantsBody({
	agent,
	session,
	share,
	attachedRemotes,
	onClose,
}: {
	agent: string;
	session: string;
	share?: ConversationShareSummary;
	attachedRemotes: RemoteShareSummary[];
	onClose: () => void;
}) {
	const s = useModel(store);
	const [busyId, setBusyId] = useState<string | undefined>();
	const [stopping, setStopping] = useState(false);

	const grants = share?.grants ?? [];
	const invites = share?.invites ?? [];
	const hostAgentInfo = s.agent(agent) ?? { id: agent };

	const revokeGrant = async (id: string) => {
		setBusyId(id);
		try {
			await store.revokeShareGrant(id);
		} finally {
			setBusyId(undefined);
		}
	};

	const revokeInvite = async (id: string) => {
		setBusyId(id);
		try {
			await store.revokeShareInvite(id);
		} finally {
			setBusyId(undefined);
		}
	};

	const removeRemote = async (id: string) => {
		setBusyId(id);
		try {
			await store.leaveLiveShare(id);
		} finally {
			setBusyId(undefined);
		}
	};

	const stopChat = async () => {
		if (!share) return;
		setStopping(true);
		try {
			await store.stopSharing(agent, session);
			onClose();
		} finally {
			setStopping(false);
		}
	};

	return (
		<div className="flex flex-col text-sm">
			<div className="flex flex-col gap-1 px-3.5 py-3">
				<div className="text-xs font-medium text-muted-foreground">
					In this chat
				</div>
				<div className="flex max-h-56 flex-col gap-2 overflow-y-auto pt-1">
					{/* Host agent */}
					<div className="flex items-center gap-2">
						<AgentAvatar agent={hostAgentInfo} size="xs" />
						<div className="min-w-0 flex-1">
							<div className="truncate text-xs font-medium text-foreground">{agent}</div>
							<div className="truncate text-[11px] text-muted-foreground">Host agent</div>
						</div>
					</div>

					{/* Invited remote agents */}
					{attachedRemotes.map((r) => (
						<div key={r.id} className="flex items-center gap-2">
							<AgentAvatar
								agent={{ id: r.remoteAgent, color: r.agentMeta?.color, initials: r.agentMeta?.initials }}
								size="xs"
							/>
							<div className="min-w-0 flex-1">
								<div className="truncate text-xs font-medium text-foreground">@{r.remoteAgent}</div>
								<div className="truncate text-[11px] text-muted-foreground">
									{r.hostName} · sandboxed
								</div>
							</div>
							<Button
								variant="ghost"
								size="xs"
								disabled={busyId === r.id}
								className="shrink-0 text-destructive/80 hover:bg-destructive/10 hover:text-destructive"
								onClick={() => void removeRemote(r.id)}
							>
								{busyId === r.id ? <Spinner /> : "Remove"}
							</Button>
						</div>
					))}

					{/* Connected human guests */}
					{grants.map((g) => (
						<div key={g.id} className="flex items-center gap-2">
							<span className="grid size-4 shrink-0 place-items-center" aria-hidden="true">
								<span
									className={cn(
										"size-2 rounded-full",
										g.online ? "bg-add" : "bg-muted-foreground/40",
									)}
								/>
							</span>
							<div className="min-w-0 flex-1">
								<div className="truncate text-xs font-medium text-foreground">{g.device}</div>
								<div className="truncate text-[11px] text-muted-foreground">
									{roleLabel(g.role, agent)} · {g.online ? "Live now" : `Last seen ${ago(g.lastSeenAt)}`}
								</div>
							</div>
							<Button
								variant="ghost"
								size="xs"
								disabled={busyId === g.id}
								className="shrink-0 text-destructive/80 hover:bg-destructive/10 hover:text-destructive"
								onClick={() => void revokeGrant(g.id)}
							>
								{busyId === g.id ? <Spinner /> : "Revoke"}
							</Button>
						</div>
					))}

					{grants.length === 0 && attachedRemotes.length === 0 ? (
						<div className="text-xs text-muted-foreground">
							No guests have joined yet.
						</div>
					) : null}
				</div>
			</div>

			{invites.length > 0 ? (
				<>
					<Separator />
					<div className="flex flex-col gap-1 px-3.5 py-2.5">
						<div className="text-xs font-medium text-muted-foreground">
							{plural(invites.length, "unused invite link")}
						</div>
						<div className="flex max-h-36 flex-col gap-1.5 overflow-y-auto pt-0.5">
							{invites.map((inv) => {
								const cachedLink = store.lastCreatedInviteLinks.get(inv.id);
								return (
									<div key={inv.id} className="flex items-center gap-2 rounded-md py-0.5">
										<span className="grid size-4 shrink-0 place-items-center text-muted-foreground" aria-hidden="true">
											<ClockIcon className="size-3.5" />
										</span>
										<div className="min-w-0 flex-1">
											<div className="truncate text-xs font-medium text-foreground">
												{inviteLabel(inv.role, agent)}
											</div>
											<div className="truncate text-[11px] text-muted-foreground">
												Not opened yet · expires {until(inv.expiresAt)}
											</div>
										</div>
										{cachedLink ? (
											<HoverTooltip>
												<TooltipTrigger
													render={
														<Button
															variant="ghost"
															size="icon-xs"
															aria-label="Copy link"
															onClick={() => void store.copyText(cachedLink, "Link copied.")}
														/>
													}
												>
													<CopyIcon />
												</TooltipTrigger>
												<TooltipContent>Copy link</TooltipContent>
											</HoverTooltip>
										) : null}
										<HoverTooltip>
											<TooltipTrigger
												render={
													<Button
														variant="ghost"
														size="icon-xs"
														disabled={busyId === inv.id}
														aria-label="Cancel unused invite link"
														className="text-muted-foreground hover:text-destructive"
														onClick={() => void revokeInvite(inv.id)}
													/>
												}
											>
												{busyId === inv.id ? <Spinner /> : <XIcon />}
											</TooltipTrigger>
											<TooltipContent>Cancel</TooltipContent>
										</HoverTooltip>
									</div>
								);
							})}
						</div>
					</div>
				</>
			) : null}

			{share ? (
				<>
					<Separator />
					<div className="p-2">
						<Button
							variant="ghost"
							size="sm"
							disabled={stopping}
							className="w-full justify-start gap-2 border-0 px-1.5 text-destructive hover:bg-destructive/10 hover:text-destructive"
							onClick={() => void stopChat()}
						>
							<span className="grid size-4 shrink-0 place-items-center" aria-hidden="true">
								{stopping ? <Spinner className="size-3.5" /> : grants.length ? <Link2OffIcon className="size-3.5" /> : <Trash2Icon className="size-3.5" />}
							</span>
							Stop sharing chat
						</Button>
					</div>
				</>
			) : null}
		</div>
	);
}

/** Composer Share button right beside `+`: opens the 2-tab link creator ("This chat" / "<agent> agent"). */
export function ComposerShareButton({ tab }: { tab: Tab }) {
	const s = useModel(store);
	const isMobile = useIsMobile();
	const [open, setOpen] = useState(false);
	const share = tab.isDraft ? undefined : s.shareOf(tab.agent, tab.session);
	const agentShare = s.agentShareOf(tab.agent);
	const attachedRemotes = tab.isDraft ? [] : s.attachedRemoteAgents(tab.agent, tab.session);
	const hasLive = Boolean(
		(share && (share.onlineCount > 0 || share.grants.length > 0)) ||
			attachedRemotes.length > 0,
	);

	const trigger = (
		<InputGroupButton
			size="icon-sm"
			variant="ghost"
			data-action="share-live"
			aria-label="Share chat or agent"
			className="relative rounded-full @max-sm/bar:size-7"
		>
			<RadioIcon />
			{hasLive ? (
				<span
					className="pointer-events-none absolute top-1 right-1 size-1.5 rounded-full bg-add ring-2 ring-background"
					aria-hidden="true"
				/>
			) : null}
		</InputGroupButton>
	);

	if (isMobile) {
		return (
			<Sheet open={open} onOpenChange={setOpen}>
				<SheetTrigger render={trigger} />
				<SheetContent side="bottom" showCloseButton={false} className="gap-0 p-0">
					<SheetHeader className="sr-only">
						<SheetTitle>Share</SheetTitle>
						<SheetDescription>Share this chat or share this agent over P2P</SheetDescription>
					</SheetHeader>
					<ShareCreateBody
						agent={tab.agent}
						session={tab.session}
						isDraft={tab.isDraft}
						share={share}
						agentShare={agentShare}
						onClose={() => setOpen(false)}
					/>
				</SheetContent>
			</Sheet>
		);
	}

	return (
		<Popover open={open} onOpenChange={setOpen}>
			<HoverTooltip>
				<TooltipTrigger render={<PopoverTrigger render={trigger} />} />
				<TooltipContent side="bottom">Share chat or agent</TooltipContent>
			</HoverTooltip>
			<PopoverContent side="top" align="start" className="w-80 p-0">
				<ShareCreateBody
					agent={tab.agent}
					session={tab.session}
					isDraft={tab.isDraft}
					share={share}
					agentShare={agentShare}
					onClose={() => setOpen(false)}
				/>
			</PopoverContent>
		</Popover>
	);
}

/** Header participants chip: strictly lists who is in this chat and lets you revoke/remove or stop sharing. */
export function ConversationShareControl({ agent, session }: { agent: string; session: string }) {
	const s = useModel(store);
	const isMobile = useIsMobile();
	const [open, setOpen] = useState(false);
	const share = s.shareOf(agent, session);
	const attachedRemotes = s.attachedRemoteAgents(agent, session);

	const hasShare = Boolean(share && (share.grants.length > 0 || share.invites.length > 0));
	const hasRemotes = attachedRemotes.length > 0;
	if (!hasShare && !hasRemotes) return null;

	const grants = share?.grants ?? [];
	const hasOnline = (share?.onlineCount ?? 0) > 0 || attachedRemotes.length > 0;
	const names: string[] = [agent];
	for (const r of attachedRemotes) names.push(r.remoteAgent);
	for (const g of grants) names.push(g.device);
	const label =
		names.length > 1
			? names.length <= 3
				? names.join(" · ")
				: `${names.slice(0, 2).join(" · ")} +${names.length - 2}`
			: "Link pending";
	const totalCount = grants.length + attachedRemotes.length || share?.invites.length || 0;
	const hostAgentInfo = s.agent(agent) ?? { id: agent };

	const trigger = (
		<Button
			variant="ghost"
			size="xs"
			data-slot="share-pill"
			aria-label={`In this chat: ${label}`}
			className="h-6 shrink-0 gap-1.5 rounded-full border border-border/60 bg-muted/50 px-2 text-xs text-muted-foreground hover:text-foreground"
		>
			<span className="flex items-center gap-0.5">
				<AgentAvatar agent={hostAgentInfo} size="xs" />
				{attachedRemotes.slice(0, 2).map((r) => (
					<AgentAvatar
						key={r.id}
						agent={{ id: r.remoteAgent, color: r.agentMeta?.color, initials: r.agentMeta?.initials }}
						size="xs"
					/>
				))}
				{grants.slice(0, Math.max(0, 2 - attachedRemotes.length)).map((g) => (
					<span
						key={g.id}
						className="inline-flex size-4 items-center justify-center rounded-full bg-secondary text-[9px] font-semibold text-secondary-foreground"
						aria-hidden="true"
					>
						{g.device.slice(0, 1).toUpperCase()}
					</span>
				))}
			</span>
			{hasOnline ? (
				<span className="size-1.5 rounded-full bg-add" aria-hidden="true" />
			) : (
				<Link2Icon className="size-3!" aria-hidden="true" />
			)}
			<span className="hidden max-w-44 truncate @xs:inline">{label}</span>
			<span className="tabular-nums @xs:hidden">{totalCount}</span>
		</Button>
	);

	if (isMobile) {
		return (
			<Sheet open={open} onOpenChange={setOpen}>
				<SheetTrigger render={trigger} />
				<SheetContent side="bottom" showCloseButton={false} className="gap-0 p-0">
					<SheetHeader className="sr-only">
						<SheetTitle>In this chat</SheetTitle>
						<SheetDescription>Participants and invite links for this chat</SheetDescription>
					</SheetHeader>
					<ParticipantsBody
						agent={agent}
						session={session}
						share={share}
						attachedRemotes={attachedRemotes}
						onClose={() => setOpen(false)}
					/>
				</SheetContent>
			</Sheet>
		);
	}

	return (
		<Popover open={open} onOpenChange={setOpen}>
			<PopoverTrigger render={trigger} />
			<PopoverContent align="end" className="w-72 p-0">
				<ParticipantsBody
					agent={agent}
					session={session}
					share={share}
					attachedRemotes={attachedRemotes}
					onClose={() => setOpen(false)}
				/>
			</PopoverContent>
		</Popover>
	);
}
