// Direct owner chat with a remote peer agent (`<agent>@<peer>`).
// Runs zero local LLM: messages go straight to `POST /peers/chat` (delegating to the remote Pine with `thread: session`).
// Intentionally minimal composer: text + gated attachment button when `peer.files` is enabled; no model/mode/worktree/undo bar.
import { Link2Icon, PaperclipIcon, SendIcon, SettingsIcon, Trash2Icon, XIcon } from "lucide-react";
import { type ChangeEvent, type KeyboardEvent, useRef, useState } from "react";
import { Attachment, AttachmentContent, AttachmentGroup, AttachmentTitle } from "@/components/ui/attachment";
import { Badge } from "@/components/ui/badge";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Message, MessageContent } from "@/components/ui/message";
import { ChatScrollArea, ChatScrollButton, ChatScrollContent, ChatScrollItem, ChatScrollProvider, ChatScrollViewport } from "@/components/chat-scroll";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { Markdown } from "./markdown.tsx";
import { store, type Tab, useModel } from "./model.ts";

interface PendingFile {
	name: string;
	data: string;
}

export function PeerChat({ tab }: { tab: Tab }) {
	const s = useModel(store);
	useModel(tab);
	const [draft, setDraft] = useState("");
	const [files, setFiles] = useState<PendingFile[]>([]);
	const fileInput = useRef<HTMLInputElement>(null);

	const peer = s.peersStatus?.peers.find((p) => p.name === tab.peerName);
	const remoteEntry = s.peerAgents.find((a) => a.target === tab.agent);
	const online = remoteEntry?.online ?? peer?.online ?? false;
	const trust = peer?.trust ?? remoteEntry?.trust ?? "untrusted";
	const canAttach = Boolean(peer?.files ?? remoteEntry?.files);
	const messages = tab.peerMessages ?? [];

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
		<div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background" data-slot="peer-chat" data-peer-target={tab.agent}>
			<div className="flex items-center justify-between gap-2 border-b px-4 py-2">
				<div className="flex min-w-0 items-center gap-2">
					<Link2Icon className="size-4 shrink-0 text-muted-foreground" />
					<span className="truncate font-medium">{tab.agent}</span>
					<Badge variant={online ? "default" : "secondary"}>{online ? "Online" : "Offline"}</Badge>
					<Badge variant="outline">{trust === "owner" ? "Full trust" : "Sandbox (~u)"}</Badge>
				</div>
				<div className="flex items-center gap-1">
					<Button variant="ghost" size="sm" onClick={() => s.openSettings("peers")}>
						<SettingsIcon data-icon="inline-start" />
						Peers
					</Button>
					{messages.length > 0 && tab.peerName && tab.peerAgent ? (
						<Button
							variant="ghost"
							size="icon-sm"
							aria-label="Delete peer chat"
							onClick={() => void s.deletePeerChat(tab.peerName!, tab.peerAgent!, tab.session)}
						>
							<Trash2Icon />
						</Button>
					) : null}
				</div>
			</div>

			<div className="relative flex min-h-0 flex-1 flex-col">
				{!messages.length ? (
					<div className="flex flex-1 items-center justify-center p-6">
						<Empty>
							<EmptyHeader className="max-w-md">
								<EmptyMedia variant="icon">
									<Link2Icon />
								</EmptyMedia>
								<EmptyTitle>{tab.agent}</EmptyTitle>
								<EmptyDescription>
									{remoteEntry?.description || `Direct conversation with ${tab.peerAgent ?? tab.agent} on ${tab.peerName ?? "peer"}.`}
									{" "}
									Messages are sent straight to the remote Pine without running a local model.
								</EmptyDescription>
							</EmptyHeader>
							<EmptyContent>
								<div className="flex flex-wrap justify-center gap-1.5">
									<Badge variant={online ? "default" : "secondary"}>{online ? "Online" : "Offline"}</Badge>
									<Badge variant="outline">{trust === "owner" ? "Full trust" : "Sandbox (~u)"}</Badge>
									{canAttach ? <Badge variant="outline">Files allowed</Badge> : null}
								</div>
							</EmptyContent>
						</Empty>
					</div>
				) : (
					<ChatScrollProvider>
						<ChatScrollArea className="min-h-0 flex-1">
							<ChatScrollViewport className="px-4 py-6">
								<ChatScrollContent className="mx-auto flex w-full max-w-3xl flex-col gap-4">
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
								</ChatScrollContent>
							</ChatScrollViewport>
							<ChatScrollButton />
						</ChatScrollArea>
					</ChatScrollProvider>
				)}
			</div>

			<div className="border-t p-3">
				<div className="mx-auto flex w-full max-w-3xl flex-col gap-2">
					{files.length ? (
						<div className="flex flex-wrap gap-1.5">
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
						</div>
					) : null}
					<div className="flex items-end gap-2">
						{canAttach ? (
							<>
								<input ref={fileInput} type="file" multiple className="hidden" onChange={(e) => void onPickFiles(e)} />
								<Button
									type="button"
									variant="outline"
									size="icon"
									aria-label="Attach files"
									disabled={tab.peerSending}
									onClick={() => fileInput.current?.click()}
								>
									<PaperclipIcon />
								</Button>
							</>
						) : null}
						<Textarea
							rows={2}
							value={draft}
							onChange={(e) => setDraft(e.target.value)}
							onKeyDown={onKeyDown}
							placeholder={`Message ${tab.agent}…`}
							className="min-h-10 resize-none"
							disabled={tab.peerSending}
						/>
						<Button
							type="button"
							size="icon"
							aria-label="Send"
							disabled={tab.peerSending || (!draft.trim() && !files.length)}
							onClick={() => void submit()}
						>
							<SendIcon />
						</Button>
					</div>
				</div>
			</div>
		</div>
	);
}
