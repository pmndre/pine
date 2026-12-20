// Unified Share popover (desktop) / bottom Sheet (mobile) for live references:
// - `ComposerShareButton`: quiet icon button next to `+` in the composer (Read / Chat / Share agent).
// - `ConversationShareControl`: header participants pill when a chat has active shares, pending links, or invited remote agents.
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
import { TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useIsMobile } from "@/hooks/use-mobile";
import type { ConversationShareSummary, RemoteShareSummary, ShareRole } from "../api.ts";
import { store, type Tab, useModel } from "../model.ts";
import { anchorOf, canShareText, shareIcon, shareUrl } from "../share.ts";
import { ago, plural, until } from "../text.ts";

function roleLabel(role: ShareRole): string {
	return role === "chat" ? "Chat" : role === "agent" ? "Agent" : "Read";
}

function ShareManagerBody({
	agent,
	session,
	isDraft,
	share,
	agentShare,
	attachedRemotes,
	onClose,
}: {
	agent: string;
	session: string;
	isDraft?: boolean;
	share?: ConversationShareSummary;
	agentShare?: ConversationShareSummary;
	attachedRemotes: RemoteShareSummary[];
	onClose: () => void;
}) {
	const defaultMode: ShareRole = isDraft
		? "agent"
		: share?.grants.some((g) => g.role === "chat") || share?.invites.some((i) => i.role === "chat")
			? "chat"
			: "chat";
	const [mode, setMode] = useState<ShareRole>(defaultMode);
	const [creating, setCreating] = useState(false);
	const [busyId, setBusyId] = useState<string | undefined>();
	const [stopping, setStopping] = useState(false);
	const canNativeShare = canShareText();
	const ShareGlyph = shareIcon();

	useEffect(() => {
		if (isDraft && mode !== "agent") setMode("agent");
	}, [isDraft, mode]);

	const createLink = async () => {
		if (creating) return;
		setCreating(true);
		try {
			await store.createAndCopyShareLink(agent, session, mode);
		} finally {
			setCreating(false);
		}
	};

	const createAndNativeShare = async (el: HTMLButtonElement | null) => {
		if (creating) return;
		setCreating(true);
		try {
			const inv = await store.createAndCopyShareLink(agent, session, mode);
			if (inv) {
				await shareUrl(inv.link, { title: mode === "agent" ? agent : store.titleOf(agent, session), anchor: anchorOf(el) });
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

	const removeRemote = async (id: string) => {
		setBusyId(id);
		try {
			await store.leaveLiveShare(id);
		} finally {
			setBusyId(undefined);
		}
	};

	const stopAll = async () => {
		setStopping(true);
		try {
			if (share) await store.stopSharing(agent, session);
			if (agentShare && (!share || mode === "agent")) await store.stopSharing(agent, "");
			onClose();
		} finally {
			setStopping(false);
		}
	};

	const modeOptions: Array<{ role: ShareRole; title: string; desc: string; icon: typeof EyeIcon; disabled?: boolean }> = [
		{
			role: "viewer",
			title: "Read",
			desc: isDraft ? "Send a message first to share this chat" : "Live read-only view of this chat",
			icon: EyeIcon,
			disabled: isDraft,
		},
		{
			role: "chat",
			title: "Chat",
			desc: isDraft ? "Send a message first to invite guests" : `Invite humans into this chat; you control when ${agent} runs`,
			icon: MessageSquareIcon,
			disabled: isDraft,
		},
		{
			role: "agent",
			title: "Share agent",
			desc: `Let others drop ${agent} into their chat (sandboxed, no memory)`,
			icon: BotIcon,
		},
	];

	const sessionGrants = share?.grants ?? [];
	const agentGrants = agentShare?.grants ?? [];
	const allInvites = [...(share?.invites ?? []), ...(agentShare?.invites ?? [])];
	const hasParticipants = sessionGrants.length > 0 || attachedRemotes.length > 0 || agentGrants.length > 0;
	const hasAnyShare = Boolean(share || agentShare);

	return (
		<div className="flex flex-col text-sm">
			<div className="flex flex-col gap-0.5 px-3.5 pt-3 pb-2.5">
				<div className="font-medium text-foreground">Share live reference</div>
				<div className="text-xs text-muted-foreground">Drop into another Pine or open in a browser. P2P encrypted.</div>
			</div>

			<div className="flex flex-col gap-1 px-2.5 pb-2.5" role="radiogroup" aria-label="Share mode">
				{modeOptions.map((opt) => {
					const Icon = opt.icon;
					const selected = mode === opt.role;
					return (
						<button
							key={opt.role}
							type="button"
							role="radio"
							aria-checked={selected}
							disabled={opt.disabled}
							onClick={() => setMode(opt.role)}
							className={cn(
								"flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
								selected ? "bg-muted text-foreground" : "text-foreground/90 hover:bg-muted/50",
								opt.disabled && "cursor-not-allowed opacity-45 hover:bg-transparent",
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

			<div className="flex items-center gap-1.5 px-3.5 pb-3">
				<Button
					size="sm"
					variant="secondary"
					className="flex-1 justify-center"
					disabled={creating}
					onClick={() => void createLink()}
				>
					{creating ? <Spinner data-icon="inline-start" /> : <Link2Icon data-icon="inline-start" />}
					Copy live reference
				</Button>
				{canNativeShare ? (
					<HoverTooltip>
						<TooltipTrigger
							render={
								<Button
									size="icon-sm"
									variant="outline"
									disabled={creating}
									aria-label="Create and share live reference"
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

			{hasParticipants ? (
				<>
					<Separator />
					<div className="flex flex-col gap-1 px-3.5 py-2.5">
						<div className="text-xs font-medium text-muted-foreground">
							In this chat ({sessionGrants.length + attachedRemotes.length + agentGrants.length})
						</div>
						<div className="flex max-h-48 flex-col gap-1.5 overflow-y-auto pt-0.5">
							{sessionGrants.map((g) => (
								<div key={g.id} className="flex items-center gap-2 rounded-md py-0.5">
									<span
										className={cn(
											"size-2 shrink-0 rounded-full",
											g.online ? "bg-add" : "bg-muted-foreground/40",
										)}
										aria-hidden="true"
									/>
									<div className="min-w-0 flex-1">
										<div className="truncate text-xs font-medium text-foreground">{g.device}</div>
										<div className="truncate text-[11px] text-muted-foreground">
											{roleLabel(g.role)} · {g.online ? "Live now" : `Last seen ${ago(g.lastSeenAt)}`}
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
							{attachedRemotes.map((r) => (
								<div key={r.id} className="flex items-center gap-2 rounded-md py-0.5">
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
							{agentGrants.map((g) => (
								<div key={g.id} className="flex items-center gap-2 rounded-md py-0.5">
									<span
										className={cn(
											"size-2 shrink-0 rounded-full",
											g.online ? "bg-add" : "bg-muted-foreground/40",
										)}
										aria-hidden="true"
									/>
									<div className="min-w-0 flex-1">
										<div className="truncate text-xs font-medium text-foreground">{g.device}</div>
										<div className="truncate text-[11px] text-muted-foreground">
											{agent} agent · {g.online ? "Live now" : `Last seen ${ago(g.lastSeenAt)}`}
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

			{allInvites.length > 0 ? (
				<>
					<Separator />
					<div className="flex flex-col gap-1 px-3.5 py-2.5">
						<div className="text-xs font-medium text-muted-foreground">
							{plural(allInvites.length, "pending reference")}
						</div>
						<div className="flex max-h-36 flex-col gap-1.5 overflow-y-auto pt-0.5">
							{allInvites.map((inv) => {
								const cachedLink = store.lastCreatedInviteLinks.get(inv.id);
								return (
									<div key={inv.id} className="flex items-center gap-2 rounded-md py-0.5">
										<ClockIcon className="size-3.5 shrink-0 text-muted-foreground" />
										<div className="min-w-0 flex-1">
											<div className="truncate text-xs font-medium text-foreground">
												{roleLabel(inv.role)} · single-use
											</div>
											<div className="truncate text-[11px] text-muted-foreground">
												Expires {until(inv.expiresAt)}
											</div>
										</div>
										{cachedLink ? (
											<HoverTooltip>
												<TooltipTrigger
													render={
														<Button
															variant="ghost"
															size="icon-xs"
															aria-label="Copy live reference"
															onClick={() => void store.copyText(cachedLink, "Live reference copied.")}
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
														aria-label="Cancel pending reference"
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

			{hasAnyShare ? (
				<>
					<Separator />
					<div className="p-2">
						<Button
							variant="ghost"
							size="sm"
							disabled={stopping}
							className="w-full justify-start text-destructive hover:bg-destructive/10 hover:text-destructive"
							onClick={() => void stopAll()}
						>
							{stopping ? <Spinner data-icon="inline-start" /> : sessionGrants.length || agentGrants.length ? <Link2OffIcon data-icon="inline-start" /> : <Trash2Icon data-icon="inline-start" />}
							Stop sharing
						</Button>
					</div>
				</>
			) : null}
		</div>
	);
}

/** Composer Share button right beside `+`: opens the unified 3-mode live reference popover/sheet. */
export function ComposerShareButton({ tab }: { tab: Tab }) {
	const s = useModel(store);
	const isMobile = useIsMobile();
	const [open, setOpen] = useState(false);
	const share = tab.isDraft ? undefined : s.shareOf(tab.agent, tab.session);
	const agentShare = s.agentShareOf(tab.agent);
	const attachedRemotes = tab.isDraft ? [] : s.attachedRemoteAgents(tab.agent, tab.session);
	const hasLive = Boolean(
		(share && (share.onlineCount > 0 || share.grants.length > 0)) ||
			attachedRemotes.length > 0 ||
			(agentShare && agentShare.onlineCount > 0),
	);

	const trigger = (
		<InputGroupButton
			size="icon-sm"
			variant="ghost"
			data-action="share-live"
			aria-label="Share live reference"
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
						<SheetTitle>Share live reference</SheetTitle>
						<SheetDescription>Share this chat or agent over P2P</SheetDescription>
					</SheetHeader>
					<ShareManagerBody
						agent={tab.agent}
						session={tab.session}
						isDraft={tab.isDraft}
						share={share}
						agentShare={agentShare}
						attachedRemotes={attachedRemotes}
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
				<TooltipContent side="bottom">Share live reference</TooltipContent>
			</HoverTooltip>
			<PopoverContent side="top" align="start" className="w-80 p-0">
				<ShareManagerBody
					agent={tab.agent}
					session={tab.session}
					isDraft={tab.isDraft}
					share={share}
					agentShare={agentShare}
					attachedRemotes={attachedRemotes}
					onClose={() => setOpen(false)}
				/>
			</PopoverContent>
		</Popover>
	);
}

/** Header participants pill + Popover/Sheet for an actively shared chat or chat with invited remote agents. */
export function ConversationShareControl({ agent, session }: { agent: string; session: string }) {
	const s = useModel(store);
	const isMobile = useIsMobile();
	const [open, setOpen] = useState(false);
	const share = s.shareOf(agent, session);
	const agentShare = s.agentShareOf(agent);
	const attachedRemotes = s.attachedRemoteAgents(agent, session);
	const target = s.sharePopoverTarget;

	useEffect(() => {
		if (target && target.agent === agent && target.session === session) {
			store.sharePopoverTarget = undefined;
			setOpen(true);
		}
	}, [target, agent, session]);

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
			aria-label={`Participants: ${label}. Manage live sharing`}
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
						<SheetTitle>Participants &amp; live sharing</SheetTitle>
						<SheetDescription>Manage guests, invited agents, and live references</SheetDescription>
					</SheetHeader>
					<ShareManagerBody
						agent={agent}
						session={session}
						share={share}
						agentShare={agentShare}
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
			<PopoverContent align="end" className="w-80 p-0">
				<ShareManagerBody
					agent={agent}
					session={session}
					share={share}
					agentShare={agentShare}
					attachedRemotes={attachedRemotes}
					onClose={() => setOpen(false)}
				/>
			</PopoverContent>
		</Popover>
	);
}
