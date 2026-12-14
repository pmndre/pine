// Direct owner chat with a remote peer agent (`<agent>@<peer>`).
// Runs zero local LLM: messages go straight to `POST /peers/chat` (delegating to the remote Pine with `thread: session`).
// Shares the exact conversation shell, transcript column, and floating InputGroup composer of `Conversation.tsx`,
// keeping only controls relevant to a remote peer (file attachments when `peer.files` is enabled, online/trust pill).
import { ArrowUpIcon, PlusIcon, StarIcon, XIcon } from "lucide-react";
import { type ChangeEvent, type KeyboardEvent, useRef, useState } from "react";
import { cn } from "cn";
import { Attachment, AttachmentContent, AttachmentGroup, AttachmentTitle } from "@/components/ui/attachment";
import { Badge } from "@/components/ui/badge";
import { Breadcrumb, BreadcrumbItem, BreadcrumbList, BreadcrumbPage } from "@/components/ui/breadcrumb";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupTextarea } from "@/components/ui/input-group";
import { Message, MessageContent } from "@/components/ui/message";
import { Spinner } from "@/components/ui/spinner";
import { TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { AgentAvatar } from "@/components/agent-avatar";
import { ChatScrollArea, ChatScrollButton, ChatScrollContent, ChatScrollItem, ChatScrollProvider, ChatScrollViewport } from "@/components/chat-scroll";
import { HoverTooltip } from "@/components/hover-tooltip";
import { Markdown } from "./markdown.tsx";
import { store, type Tab, useModel } from "./model.ts";

interface PendingFile {
	name: string;
	data: string;
}

const TRANSCRIPT = "mx-auto max-w-3xl px-7 pt-7 pb-[min(3rem,100cqh-4.75rem)] [&_[data-slot=bubble-content]]:text-read [&_[data-slot=message]]:text-read";

export function PeerChat({ tab }: { tab: Tab }) {
	const s = useModel(store);
	useModel(tab);
	const [draft, setDraft] = useState("");
	const [files, setFiles] = useState<PendingFile[]>([]);
	const fileInput = useRef<HTMLInputElement>(null);

	const peer = s.peersStatus?.peers.find((p) => p.name === tab.peerName);
	const remoteEntry = s.peerAgents.find((a) => a.target === tab.agent);
	const agentInfo = s.sidebarAgent(tab.agent) ?? { id: tab.agent };
	const online = remoteEntry?.online ?? peer?.online ?? false;
	const trust = peer?.trust ?? remoteEntry?.trust ?? "untrusted";
	const canAttach = Boolean(peer?.files ?? remoteEntry?.files);
	const messages = tab.peerMessages ?? [];
	const title = s.titleOf(tab.agent, tab.session);
	const pinned = s.pins.has(tab.key);
	const canSend = !tab.peerSending && Boolean(draft.trim() || files.length);

	const submit = async () => {
		const text = draft.trim();
		if ((!text && !files.length) || tab.peerSending) return;
		const toSend = files;
		setDraft("");
		setFiles([]);
		await s.sendPeerChat(tab, text, toSend.length ? toSend : undefined);
	};

	const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
		if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
			e.preventDefault();
			void submit();
		}
	};

	const onPickFiles = async (e: ChangeEvent<HTMLInputElement>) => {
		const picked = [...(e.target.files ?? [])];
		e.target.value = "";
		const loaded: PendingFile[] = [];
		for (const f of picked) {
			const buf = await f.arrayBuffer();
			let bin = "";
			const bytes = new Uint8Array(buf);
			for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
			loaded.push({ name: f.name, data: btoa(bin) });
		}
		if (loaded.length) setFiles((prev) => [...prev, ...loaded]);
	};

	return (
		<div
			data-slot="conversation"
			data-peer-chat=""
			data-peer-target={tab.agent}
			className="relative flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl border bg-background text-sm"
		>
			<div data-slot="conversation-head" data-agent={tab.agent} data-session={tab.session} className="@container flex h-10 min-w-0 shrink-0 items-center gap-2 pr-2 pl-4 text-xs">
				<Breadcrumb className="min-w-0 flex-1">
					<BreadcrumbList className="min-w-0 flex-nowrap text-xs">
						<BreadcrumbItem className="min-w-0 shrink">
							<BreadcrumbPage className="truncate">{title}</BreadcrumbPage>
							{pinned ? <StarIcon className="size-3! shrink-0 fill-current stroke-none text-warn" /> : null}
						</BreadcrumbItem>
					</BreadcrumbList>
				</Breadcrumb>
				<div className="flex shrink-0 items-center gap-1">
					<HoverTooltip>
						<TooltipTrigger
							render={
								<Button variant="ghost" size="xs" className="gap-1.5 text-muted-foreground" onClick={() => s.openSettings("peers")} />
							}
						>
							<span className={cn("size-2 shrink-0 rounded-full", online ? "bg-emerald-500" : "bg-muted-foreground/40")} />
							<span>{online ? "Online" : "Offline"}</span>
							<span className="text-faint">·</span>
							<span>{trust === "owner" ? "Full trust" : "Sandbox (~u)"}</span>
						</TooltipTrigger>
						<TooltipContent>Manage {tab.peerName ?? "peer"} in Settings &gt; Peers</TooltipContent>
					</HoverTooltip>
				</div>
			</div>

			<ChatScrollProvider autoScroll defaultScrollPosition="end">
				<ChatScrollArea className="@container-size min-h-24 flex-1">
					<ChatScrollViewport>
						<ChatScrollContent className={TRANSCRIPT} aria-busy={tab.peerSending}>
							{!messages.length ? (
								<ChatScrollItem className="my-auto">
									<Empty>
										<EmptyHeader className="w-full max-w-lg">
											<EmptyMedia>
												<AgentAvatar agent={agentInfo} size="lg" />
											</EmptyMedia>
											<EmptyTitle className="max-w-full wrap-anywhere">
												<h1 data-slot="welcome-name">{tab.agent}</h1>
											</EmptyTitle>
											<EmptyDescription className="wrap-anywhere">
												{remoteEntry?.description || `Direct conversation with ${tab.peerAgent ?? tab.agent} on ${tab.peerName ?? "peer"}.`}
											</EmptyDescription>
										</EmptyHeader>
										<EmptyContent>
											<div className="flex flex-wrap justify-center gap-1.5">
												<Badge variant="outline" className="gap-1.5 font-normal text-muted-foreground">
													<span className={cn("size-1.5 rounded-full", online ? "bg-emerald-500" : "bg-muted-foreground/40")} />
													{online ? "Online" : "Offline"}
												</Badge>
												<Badge variant="outline" className="font-normal text-muted-foreground">
													{trust === "owner" ? "Full trust" : "Sandbox (~u)"}
												</Badge>
												{canAttach ? (
													<Badge variant="outline" className="font-normal text-muted-foreground">
														Files allowed
													</Badge>
												) : null}
											</div>
										</EmptyContent>
									</Empty>
								</ChatScrollItem>
							) : (
								<>
									{messages.map((m) => (
										<ChatScrollItem key={m.id}>
											{m.role === "user" ? (
												<Message align="end">
													<MessageContent>
														<Bubble align="end" variant="muted">
															<BubbleContent className="whitespace-pre-wrap">{m.text}</BubbleContent>
														</Bubble>
														{m.files?.length ? (
															<AttachmentGroup className="mt-1.5 justify-end">
																{m.files.map((f) => (
																	<Attachment key={f}>
																		<AttachmentContent>
																			<AttachmentTitle>{f}</AttachmentTitle>
																		</AttachmentContent>
																	</Attachment>
																))}
															</AttachmentGroup>
														) : null}
													</MessageContent>
												</Message>
											) : (
												<Message align="start">
													<MessageContent>
														{m.role === "error" ? (
															<p className="text-sm text-destructive">{m.text}</p>
														) : (
															<Markdown text={m.text} />
														)}
														{m.files?.length ? (
															<AttachmentGroup className="mt-1.5">
																{m.files.map((f) => (
																	<Attachment key={f}>
																		<AttachmentContent>
																			<AttachmentTitle>{f}</AttachmentTitle>
																		</AttachmentContent>
																	</Attachment>
																))}
															</AttachmentGroup>
														) : null}
													</MessageContent>
												</Message>
											)}
										</ChatScrollItem>
									))}
									{tab.peerSending ? (
										<ChatScrollItem>
											<div className="flex items-center gap-2 text-xs text-muted-foreground">
												<Spinner />
												<span>Waiting for {tab.agent}…</span>
											</div>
										</ChatScrollItem>
									) : null}
								</>
							)}
						</ChatScrollContent>
					</ChatScrollViewport>
					<ChatScrollButton />
				</ChatScrollArea>
			</ChatScrollProvider>

			<div className="relative mx-auto flex w-full max-w-200 flex-col gap-2 px-4 pt-1 pb-2">
				<div data-slot="composer" className="@container/bar">
					<InputGroup className="overflow-hidden md:[&_[data-slot=input-group-control]]:text-read">
						{files.length ? (
							<InputGroupAddon align="block-start" className="flex-wrap gap-1.5">
								{files.map((f, i) => (
									<Badge key={`${f.name}-${i}`} variant="secondary" className="gap-1">
										<span>{f.name}</span>
										<button
											type="button"
											aria-label={`Remove ${f.name}`}
											onClick={() => setFiles((prev) => prev.filter((_, idx) => idx !== i))}
										>
											<XIcon className="size-3" />
										</button>
									</Badge>
								))}
							</InputGroupAddon>
						) : null}
						<InputGroupTextarea
							rows={1}
							value={draft}
							onChange={(e) => setDraft(e.target.value)}
							onKeyDown={onKeyDown}
							placeholder={`Message ${tab.agent}…`}
							className="max-h-48 p-3 leading-snug"
							disabled={tab.peerSending}
						/>
						<InputGroupAddon align="block-end" className="min-w-0 justify-between gap-2">
							<div className="flex min-w-0 items-center gap-1.5">
								{canAttach ? (
									<>
										<input ref={fileInput} type="file" multiple className="hidden" onChange={(e) => void onPickFiles(e)} />
										<HoverTooltip>
											<TooltipTrigger
												render={
													<InputGroupButton
														size="icon-sm"
														variant="outline"
														className="rounded-full"
														aria-label="Attach files"
														disabled={tab.peerSending}
														onClick={() => fileInput.current?.click()}
													/>
												}
											>
												<PlusIcon />
											</TooltipTrigger>
											<TooltipContent>Attach files</TooltipContent>
										</HoverTooltip>
									</>
								) : null}
								<InputGroupButton
									size="xs"
									variant="ghost"
									className="gap-1.5 text-muted-foreground"
									onClick={() => s.openSettings("peers")}
								>
									<AgentAvatar agent={agentInfo} size="xs" />
									<span className="truncate">{tab.agent}</span>
								</InputGroupButton>
							</div>
							<InputGroupButton
								size="icon-sm"
								variant="default"
								className={cn("rounded-full", !canSend && "opacity-50")}
								aria-label="Send"
								aria-disabled={!canSend || undefined}
								onClick={() => canSend && void submit()}
							>
								{tab.peerSending ? <Spinner /> : <ArrowUpIcon />}
							</InputGroupButton>
						</InputGroupAddon>
					</InputGroup>
				</div>
			</div>
		</div>
	);
}
