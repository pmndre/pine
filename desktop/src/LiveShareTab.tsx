// Live Guest Tab (`tab.kind === "live-share"`): renders a P2P-shared conversation hosted on
// another Pine ("viewer" read-only or "chat" with unlocked guest composer and editable display name).
import { ArrowUpIcon, CheckIcon, ChevronRightIcon, CircleCheckIcon, LogOutIcon, RadioIcon, RefreshCwIcon, ShieldCheckIcon, TriangleAlertIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "cn";
import { AgentAvatar } from "@/components/agent-avatar";
import { Badge } from "@/components/ui/badge";
import { Breadcrumb, BreadcrumbItem, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupTextarea } from "@/components/ui/input-group";
import { Marker, MarkerContent } from "@/components/ui/marker";
import { Message, MessageContent, MessageHeader } from "@/components/ui/message";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Spinner } from "@/components/ui/spinner";
import { Trace, TraceCollapsible, TraceCollapsibleContent, TraceCollapsibleTrigger, TraceDescription, TraceIcon, TraceLine, TraceTitle } from "@/components/ui/trace";
import { media } from "./api.ts";
import type { GuestShareEntry, GuestShareTurn } from "./bridge.ts";
import { LinkedText, Markdown } from "./markdown.tsx";
import { store, type Tab, useModel } from "./model.ts";
import { submitsOnEnter, plural, took } from "./text.ts";

function HostInitial({ name }: { name: string }) {
	return (
		<span
			className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-secondary text-[11px] font-semibold text-secondary-foreground"
			aria-hidden="true"
		>
			{name.slice(0, 1).toUpperCase()}
		</span>
	);
}

function TurnTools({ shareId, entries }: { shareId: string; entries: GuestShareEntry[] }) {
	const [open, setOpen] = useState(false);
	const tools = entries.filter((e) => e.kind === "tool");
	if (!tools.length) return null;
	const running = tools.find((t) => t.ok === undefined);
	const totalMs = tools.reduce((sum, t) => sum + (t.ms ?? 0), 0);
	const summary = running
		? `${running.tool ?? "tool"}${running.subject ? ` ${running.subject}` : ""}`
		: plural(tools.length, "tool call");
	const toolImages = tools.flatMap((t) => t.images ?? []);
	return (
		<>
			<Trace className="mb-1.5">
				<TraceCollapsible open={open} onOpenChange={setOpen}>
					<TraceCollapsibleTrigger className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground">
						{running ? (
							<span className="size-1.5 shrink-0 rounded-full bg-add" aria-hidden="true" />
						) : (
							<ChevronRightIcon className={cn("size-3.5 shrink-0 transition-transform", open && "rotate-90")} />
						)}
						<TraceTitle className="font-mono text-xs font-normal">{summary}</TraceTitle>
						{running ? (
							<TraceDescription>live</TraceDescription>
						) : totalMs > 0 ? (
							<TraceDescription>{took(totalMs)}</TraceDescription>
						) : null}
					</TraceCollapsibleTrigger>
					<TraceCollapsibleContent>
						<div className="flex flex-col gap-1 pt-1 pl-4">
							{tools.map((t, i) => (
								<TraceLine key={`${t.tool ?? "tool"}:${i}`}>
									<TraceIcon>
										{t.ok === undefined ? (
											<Spinner className="size-3" />
										) : t.ok === false ? (
											<TriangleAlertIcon className="size-3 text-destructive" />
										) : (
											<CircleCheckIcon className="size-3 text-info" />
										)}
									</TraceIcon>
									<TraceTitle className="font-mono text-xs">{t.tool ?? "tool"}</TraceTitle>
									{t.subject ? <TraceDescription className="truncate font-mono">{t.subject}</TraceDescription> : null}
									{t.ms ? <TraceDescription>{took(t.ms)}</TraceDescription> : null}
								</TraceLine>
							))}
						</div>
					</TraceCollapsibleContent>
				</TraceCollapsible>
			</Trace>
			{toolImages.length > 0 ? (
				<div className="flex flex-wrap gap-2 pb-2">
					{toolImages.map((ref) => (
						<img
							key={ref}
							src={media.remoteShare(shareId, ref)}
							alt="Shared tool image"
							className="max-h-72 rounded-lg border border-border/60 object-contain"
						/>
					))}
				</div>
			) : null}
		</>
	);
}

export function LiveShareTab({ tab }: { tab: Tab }) {
	const s = useModel(store);
	useModel(tab);
	const shareId = tab.liveShareId ?? tab.session;
	const share = s.remoteShareOf(shareId);
	const snapshot = s.liveShareSnapshots.get(shareId) ?? share?.snapshot;
	const connecting = s.liveShareConnecting.has(shareId);
	const connectError = s.liveShareErrors.get(shareId);

	const [draft, setDraft] = useState("");
	const [sending, setSending] = useState(false);
	const [editingName, setEditingName] = useState(false);
	const [nameDraft, setNameDraft] = useState(s.guestDisplayName);
	const endRef = useRef<HTMLDivElement>(null);

	useEffect(() => {
		setNameDraft(s.guestDisplayName);
	}, [s.guestDisplayName]);

	const turns: GuestShareTurn[] = snapshot?.turns ?? [];
	const turnCount = turns.length;
	const lastAnswerLen = turns.at(-1)?.answer?.length ?? 0;

	useEffect(() => {
		endRef.current?.scrollIntoView({ block: "end" });
	}, [turnCount, lastAnswerLen]);

	if (!share) {
		return (
			<div className="flex flex-1 items-center justify-center p-6">
				<Empty>
					<EmptyHeader>
						<EmptyMedia variant="icon"><RadioIcon /></EmptyMedia>
						<EmptyTitle>Live reference closed</EmptyTitle>
						<EmptyDescription>This shared conversation is no longer saved on this Pine.</EmptyDescription>
					</EmptyHeader>
					<EmptyContent>
						<Button variant="outline" size="sm" onClick={() => store.closeTab(tab)}>Close tab</Button>
					</EmptyContent>
				</Empty>
			</div>
		);
	}

	const hostName = snapshot?.hostName || share.hostName;
	const title = snapshot?.title || share.title;
	const agentInfo = snapshot?.agent ?? {
		id: share.remoteAgent,
		color: share.agentMeta?.color,
		initials: share.agentMeta?.initials,
	};
	const role = snapshot?.role ?? share.role;
	const canChat = role === "chat" && !share.revoked;
	const online = share.online && !share.revoked;
	const displayName = s.guestDisplayName || "Guest";

	const submit = async () => {
		const clean = draft.trim();
		if (!clean || sending || !canChat) return;
		setSending(true);
		try {
			const ok = await store.sendLiveShareMessage(share.id, clean);
			if (ok) setDraft("");
		} finally {
			setSending(false);
		}
	};

	const saveDisplayName = async () => {
		const clean = nameDraft.trim();
		setEditingName(false);
		if (!clean || clean === displayName) {
			setNameDraft(displayName);
			return;
		}
		await store.setGuestDisplayName(clean);
	};

	return (
		<div data-slot="live-share-tab" className="flex min-h-0 flex-1 flex-col overflow-hidden bg-background">
			{/* Header bar */}
			<div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-border/60 px-4">
				<Breadcrumb className="min-w-0">
					<BreadcrumbList className="flex-nowrap">
						<BreadcrumbItem className="min-w-0">
							<span className="inline-flex items-center gap-1.5 truncate text-xs text-muted-foreground">
								<RadioIcon className="size-3.5 shrink-0 text-info" />
								<span className="truncate">{hostName}</span>
							</span>
						</BreadcrumbItem>
						<BreadcrumbSeparator />
						<BreadcrumbItem className="min-w-0">
							<BreadcrumbPage className="truncate text-xs font-medium">{title}</BreadcrumbPage>
						</BreadcrumbItem>
					</BreadcrumbList>
				</Breadcrumb>

				<div className="flex shrink-0 items-center gap-1.5">
					<div
						className="flex h-6 items-center gap-1.5 rounded-full border border-border/60 bg-muted/50 px-2 text-xs text-muted-foreground"
						title={`Hosted on ${hostName}`}
					>
						<span className="flex items-center gap-0.5">
							<span className="inline-flex size-4 items-center justify-center rounded-full bg-secondary text-[9px] font-semibold text-secondary-foreground" aria-hidden="true">
								{hostName.slice(0, 1).toUpperCase()}
							</span>
							<AgentAvatar agent={agentInfo} size="xs" />
						</span>
						<span className={cn("size-1.5 rounded-full", online ? "bg-add" : "bg-muted-foreground/45")} aria-hidden="true" />
						<span className="hidden truncate @sm:inline">
							{hostName} · {agentInfo.id} · You
						</span>
					</div>
					<Button
						variant="ghost"
						size="xs"
						className="text-muted-foreground hover:text-destructive"
						onClick={() => void store.leaveLiveShare(share.id)}
					>
						<LogOutIcon data-icon="inline-start" />
						Leave
					</Button>
				</div>
			</div>

			{/* Transcript */}
			<ScrollArea className="min-h-0 flex-1">
				<div className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-5 py-6">
					<Marker variant="separator" className="justify-center text-xs">
						<span className="inline-flex items-center gap-1.5 rounded-full border border-border/60 bg-muted/40 px-2.5 py-0.5 text-xs text-muted-foreground">
							<RadioIcon className="size-3 text-info" aria-hidden="true" />
							<MarkerContent>
								Joined {hostName}&apos;s chat via live reference · P2P encrypted
							</MarkerContent>
						</span>
					</Marker>

					{share.revoked ? (
						<Empty className="my-8">
							<EmptyHeader>
								<EmptyMedia variant="icon"><RadioIcon /></EmptyMedia>
								<EmptyTitle>Access revoked</EmptyTitle>
								<EmptyDescription>{hostName} stopped sharing this conversation.</EmptyDescription>
							</EmptyHeader>
							<EmptyContent>
								<Button variant="outline" size="sm" onClick={() => void store.leaveLiveShare(share.id)}>Remove</Button>
							</EmptyContent>
						</Empty>
					) : !snapshot && connecting ? (
						<div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
							<Spinner />
							<span>Connecting to {hostName} over P2P…</span>
						</div>
					) : !snapshot && !online ? (
						<Empty className="my-8">
							<EmptyHeader>
								<EmptyMedia variant="icon"><RadioIcon /></EmptyMedia>
								<EmptyTitle>{hostName} is offline</EmptyTitle>
								<EmptyDescription>
									{connectError || "Reconnect when the host Pine is back online."}
								</EmptyDescription>
							</EmptyHeader>
							<EmptyContent>
								<Button variant="outline" size="sm" onClick={() => void store.connectLiveShare(share.id)}>
									<RefreshCwIcon data-icon="inline-start" />
									Reconnect
								</Button>
							</EmptyContent>
						</Empty>
					) : (
						turns.map((turn) => {
							if (turn.kind === "join" && turn.joinEvent) {
								const jp = turn.joinEvent;
								return (
									<Marker key={`j:${turn.taskId}`} variant="separator" className="justify-center text-xs">
										<span className="inline-flex items-center gap-1.5 rounded-full border border-border/60 bg-muted/40 px-2.5 py-0.5 text-xs text-muted-foreground">
											<MarkerContent>
												{jp.kind === "remote-agent"
													? `${jp.name}${jp.hostName ? ` (${jp.hostName})` : ""} joined · sandboxed`
													: `${jp.name} joined via live reference`}
											</MarkerContent>
										</span>
									</Marker>
								);
							}

							if (turn.kind === "guest") {
								const isMe = Boolean(turn.participant?.grantId && turn.participant.grantId === share.grantId);
								const senderName = turn.participant?.name ?? "Guest";
								if (isMe) {
									return (
										<Message key={`g:${turn.taskId}`} align="end">
											<MessageContent>
												<Bubble align="end" variant="muted">
													<BubbleContent className="whitespace-pre-wrap select-text">
														<LinkedText text={turn.prompt} />
													</BubbleContent>
												</Bubble>
											</MessageContent>
										</Message>
									);
								}
								return (
									<Message key={`g:${turn.taskId}`} align="start">
										<MessageContent>
											<MessageHeader className="flex items-center gap-1.5">
												<HostInitial name={senderName} />
												<span className="font-medium text-foreground">{senderName}</span>
												<Badge variant="outline" className="h-4 px-1.5 text-[10px]">Guest</Badge>
											</MessageHeader>
											<Bubble align="start" variant="outline">
												<BubbleContent className="whitespace-pre-wrap select-text">
													<LinkedText text={turn.prompt} />
												</BubbleContent>
											</Bubble>
										</MessageContent>
									</Message>
								);
							}

							if (turn.kind === "room") {
								return (
									<Message key={`r:${turn.taskId}`} align="start">
										<MessageContent>
											<MessageHeader className="flex items-center gap-1.5">
												<HostInitial name={hostName} />
												<span className="font-medium text-foreground">{hostName}</span>
												<Badge variant="outline" className="h-4 px-1.5 text-[10px]">Host</Badge>
											</MessageHeader>
											<Bubble align="start" variant="outline">
												<BubbleContent className="whitespace-pre-wrap select-text">
													<LinkedText text={turn.prompt} />
												</BubbleContent>
											</Bubble>
										</MessageContent>
									</Message>
								);
							}

							const responder = turn.responder;
							const speakerAvatar = responder
								? { id: responder.name, color: responder.color, initials: responder.initials }
								: agentInfo;
							const speakerName = responder?.name ?? agentInfo.id;
							const textEntries = turn.entries.filter((e) => e.kind === "text" && e.text).map((e) => e.text!).join("");
							const answerText = turn.answer || textEntries;
							const hasToolEntries = turn.entries.some((e) => e.kind === "tool");

							return (
								<div key={`t:${turn.taskId}`} className="flex flex-col gap-4">
									{turn.prompt ? (
										<Message align="start">
											<MessageContent>
												<MessageHeader className="flex items-center gap-1.5">
													<HostInitial name={hostName} />
													<span className="font-medium text-foreground">{hostName}</span>
													<Badge variant="outline" className="h-4 px-1.5 text-[10px]">Host</Badge>
												</MessageHeader>
												<Bubble align="start" variant="outline">
													<BubbleContent className="whitespace-pre-wrap select-text">
														<LinkedText text={turn.prompt} />
													</BubbleContent>
												</Bubble>
												{turn.images.length > 0 ? (
													<div className="flex flex-wrap gap-2 pt-1">
														{turn.images.map((ref) => (
															<img
																key={ref}
																src={media.remoteShare(share.id, ref)}
																alt="Attached image"
																className="max-h-56 rounded-lg border border-border/60 object-contain"
															/>
														))}
													</div>
												) : null}
											</MessageContent>
										</Message>
									) : null}

									{hasToolEntries || answerText || turn.status === "running" || turn.status === "failed" ? (
										<Message align="start">
											<MessageContent>
												<MessageHeader className="flex items-center gap-1.5">
													<AgentAvatar agent={speakerAvatar} size="xs" />
													<span className="font-medium text-foreground">{speakerName}</span>
													{responder?.kind === "remote-agent" ? (
														<Badge variant="outline" className="h-4 gap-1 px-1.5 text-[10px] font-normal text-muted-foreground">
															<ShieldCheckIcon className="size-2.5 text-info" />
															{responder.hostName ? `${responder.hostName} · ` : ""}sandboxed
														</Badge>
													) : (
														<span className="text-xs text-muted-foreground">· {hostName}&apos;s agent</span>
													)}
												</MessageHeader>
												<TurnTools shareId={share.id} entries={turn.entries} />
												{answerText ? (
													<Markdown text={answerText} live={turn.status === "running"} />
												) : turn.status === "running" ? (
													<div className="flex items-center gap-2 text-xs text-muted-foreground">
														<Spinner className="size-3.5" />
														<span>Thinking…</span>
													</div>
												) : turn.status === "failed" ? (
													<div className="text-xs text-destructive">Failed{turn.error ? `: ${turn.error}` : ""}</div>
												) : null}
											</MessageContent>
										</Message>
									) : null}
								</div>
							);
						})
					)}
					<div ref={endRef} />
				</div>
			</ScrollArea>

			{/* Guest composer / footer */}
			<div className="mx-auto w-full max-w-3xl shrink-0 px-4 pt-1 pb-3">
				{canChat ? (
					<div className="flex flex-col gap-1.5">
						<InputGroup className="rounded-xl bg-muted/30">
							<InputGroupTextarea
								rows={1}
								value={draft}
								disabled={sending}
								placeholder={online ? `Message ${hostName} & ${agentInfo.id}…` : `${hostName} is offline — reconnect to send`}
								className="max-h-40 p-3 leading-snug"
								onChange={(e) => setDraft(e.target.value)}
								onKeyDown={(e) => {
									const native = e.nativeEvent as KeyboardEvent;
									if (native.isComposing) return;
									if (submitsOnEnter(e, false)) {
										e.preventDefault();
										void submit();
									}
								}}
							/>
							<InputGroupAddon align="block-end" className="justify-between px-2.5 pb-2">
								<span className="text-[11px] text-muted-foreground">
									Guest messages appear live; {hostName} controls {agentInfo.id}.
								</span>
								<InputGroupButton
									size="icon-sm"
									variant={draft.trim() && online ? "default" : "ghost"}
									className="rounded-full"
									disabled={!draft.trim() || sending || !online}
									aria-label="Send message"
									onClick={() => void submit()}
								>
									{sending ? <Spinner /> : <ArrowUpIcon />}
								</InputGroupButton>
							</InputGroupAddon>
						</InputGroup>
						<div className="flex items-center justify-between gap-2 px-1 text-[11px] text-muted-foreground">
							<div className="flex min-w-0 items-center gap-1.5">
								<span className={cn("size-1.5 shrink-0 rounded-full", online ? "bg-add" : "bg-muted-foreground/45")} aria-hidden="true" />
								<span className="truncate">
									{online ? `Hosted on ${hostName} · P2P encrypted` : `${hostName} is offline`}
								</span>
								{!online && !connecting ? (
									<button
										type="button"
										className="text-info hover:underline"
										onClick={() => void store.connectLiveShare(share.id)}
									>
										Reconnect
									</button>
								) : connecting ? (
									<span>Reconnecting…</span>
								) : null}
							</div>
							<div className="flex shrink-0 items-center gap-1">
								{editingName ? (
									<form
										className="flex items-center gap-1"
										onSubmit={(e) => {
											e.preventDefault();
											void saveDisplayName();
										}}
									>
										<Input
											value={nameDraft}
											onChange={(e) => setNameDraft(e.target.value)}
											onBlur={() => void saveDisplayName()}
											autoFocus
											aria-label="Guest display name"
											className="h-5 w-28 px-1.5 text-[11px]"
										/>
										<Button type="submit" variant="ghost" size="icon-xs" className="size-5" aria-label="Save name">
											<CheckIcon className="size-3" />
										</Button>
									</form>
								) : (
									<button
										type="button"
										className="rounded px-1 py-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
										title="Click to change your display name"
										onClick={() => setEditingName(true)}
									>
										as <span className="font-medium text-foreground/80">{displayName}</span>
									</button>
								)}
							</div>
						</div>
					</div>
				) : (
					<div className="flex items-center justify-between gap-2 rounded-lg border border-border/60 bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
						<span className="inline-flex items-center gap-1.5 truncate">
							<span className={cn("size-1.5 shrink-0 rounded-full", online ? "bg-add" : "bg-muted-foreground/45")} aria-hidden="true" />
							<span className="truncate">
								{share.revoked
									? `Revoked by ${hostName}`
									: online
										? `Read-only live view · Hosted on ${hostName} · P2P encrypted`
										: `${hostName} is offline`}
							</span>
						</span>
						{!online && !share.revoked ? (
							<Button variant="ghost" size="xs" disabled={connecting} onClick={() => void store.connectLiveShare(share.id)}>
								{connecting ? <Spinner data-icon="inline-start" /> : <RefreshCwIcon data-icon="inline-start" />}
								Reconnect
							</Button>
						) : null}
					</div>
				)}
			</div>
		</div>
	);
}
