// Destination picker for content shared into Pine from another app on mobile (Android ACTION_SEND /
// iOS Share Extension). Shows a compact preview of what arrived (text and/or files) and lets the
// owner route it to the current conversation, a new conversation with any agent, or an existing
// conversation. Takes all data as props so stories need no bridge.
import { MessageSquarePlusIcon } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { useMediaQuery } from "usehooks-ts";
import { AgentAvatar } from "@/components/agent-avatar";
import { fileIconOf } from "@/components/file-icon";
import { Badge } from "@/components/ui/badge";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from "@/components/ui/command";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import type { AgentInfo } from "./api.ts";
import type { IncomingShare } from "./bridge.ts";
import { baseName, size } from "./text.ts";

export interface ShareConversationOption {
	agent: string;
	session: string;
	title: string;
	folder?: string;
	last: number;
	current?: boolean;
}

export interface ShareDialogProps {
	share: IncomingShare;
	agents: AgentInfo[];
	conversations: ShareConversationOption[];
	activeAgent?: string;
	busy?: boolean;
	onPick: (dest: { agent: string; session?: string }) => void;
	onCancel: () => void;
}

function matches(query: string, ...fields: (string | undefined)[]): boolean {
	const needle = query.trim().toLowerCase();
	if (!needle) return true;
	const haystack = fields.filter(Boolean).join(" ").toLowerCase();
	return needle.split(/\s+/).every((word) => haystack.includes(word));
}

export function ShareDialog({ share, agents, conversations, activeAgent, busy, onPick, onCancel }: ShareDialogProps) {
	const [query, setQuery] = useState("");
	const touch = useMediaQuery("(pointer: coarse)");
	const popup = useRef<HTMLDivElement>(null);

	const agentMap = useMemo(() => new Map(agents.map((a) => [a.id, a])), [agents]);

	const orderedAgents = useMemo(
		() =>
			[...agents].sort((a, b) => {
				if (a.id === activeAgent) return -1;
				if (b.id === activeAgent) return 1;
				if (a.id === "main") return -1;
				if (b.id === "main") return 1;
				return a.id.localeCompare(b.id);
			}),
		[agents, activeAgent],
	);

	const current = useMemo(() => conversations.find((c) => c.current), [conversations]);
	const showCurrent = current && matches(query, current.title, current.agent, current.folder);

	const shownAgents = useMemo(() => orderedAgents.filter((a) => matches(query, a.id, a.description, "new conversation")), [orderedAgents, query]);

	const shownConversations = useMemo(
		() =>
			conversations
				.filter((c) => !c.current && matches(query, c.title, c.agent, c.folder))
				.sort((a, b) => b.last - a.last)
				.slice(0, 40),
		[conversations, query],
	);

	const files = share.files ?? [];
	const text = share.text?.trim();

	return (
		<Dialog open onOpenChange={(open) => open || busy || onCancel()}>
			<DialogContent ref={popup} initialFocus={touch ? popup : true} showCloseButton={!busy} className="gap-0 overflow-hidden rounded-xl! p-0 sm:max-w-lg" data-slot="share-dialog">
				<DialogHeader className="border-b px-4 py-3 text-left">
					<DialogTitle className="flex items-center gap-2 text-base">
						{busy ? <Spinner /> : null}
						Share to Pine
					</DialogTitle>
					<DialogDescription>Choose a conversation or start a new one with an agent.</DialogDescription>
					{text || files.length > 0 ? (
						<div className="mt-2 flex flex-col gap-1.5 rounded-lg bg-muted/60 px-2.5 py-2 text-xs text-foreground" data-slot="share-preview">
							{text ? <p className="line-clamp-2 break-words text-muted-foreground">{text}</p> : null}
							{files.length > 0 ? (
								<div className="flex flex-wrap gap-1.5">
									{files.slice(0, 4).map((f) => {
										const Icon = fileIconOf(f.name);
										return (
											<Badge key={f.id} variant="secondary" className="max-w-full gap-1 font-normal">
												<Icon data-icon="inline-start" />
												<span className="max-w-40 truncate">{f.name}</span>
												{f.size > 0 ? <span className="text-muted-foreground">{size(f.size)}</span> : null}
											</Badge>
										);
									})}
									{files.length > 4 ? <Badge variant="outline">+{files.length - 4} more</Badge> : null}
								</div>
							) : null}
						</div>
					) : null}
				</DialogHeader>
				<Command shouldFilter={false} loop className="rounded-none border-0">
					<CommandInput placeholder="Search agents or conversations…" value={query} onValueChange={setQuery} disabled={busy} />
					<CommandList className="max-h-80 scroll-fade">
						{showCurrent ? (
							<CommandGroup heading="Current conversation">
								<CommandItem value={`current:${current.agent}:${current.session}`} disabled={busy} onSelect={() => onPick({ agent: current.agent, session: current.session })}>
									<AgentAvatar agent={agentMap.get(current.agent) ?? { id: current.agent, main: current.agent === "main" }} size="xs" />
									<span className="min-w-0 flex-1 truncate">{current.title}</span>
									<span className="shrink-0 text-xs text-muted-foreground">{current.agent}</span>
								</CommandItem>
							</CommandGroup>
						) : null}
						{showCurrent && shownAgents.length > 0 ? <CommandSeparator /> : null}
						{shownAgents.length > 0 ? (
							<CommandGroup heading="New conversation">
								{shownAgents.map((a) => (
									<CommandItem key={a.id} value={`new:${a.id}`} disabled={busy} onSelect={() => onPick({ agent: a.id })}>
										<AgentAvatar agent={{ id: a.id, color: a.color, initials: a.initials, main: a.id === "main" }} size="xs" />
										<span className="min-w-0 flex-1 truncate">{a.id}</span>
										<span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
											<MessageSquarePlusIcon />
											New
										</span>
									</CommandItem>
								))}
							</CommandGroup>
						) : null}
						{shownAgents.length > 0 && shownConversations.length > 0 ? <CommandSeparator /> : null}
						{shownConversations.length > 0 ? (
							<CommandGroup heading="Existing conversations">
								{shownConversations.map((c) => {
									const info = agentMap.get(c.agent);
									return (
										<CommandItem key={`${c.agent}:${c.session}`} value={`conv:${c.agent}:${c.session}`} disabled={busy} onSelect={() => onPick({ agent: c.agent, session: c.session })}>
											<AgentAvatar agent={info ? { id: info.id, color: info.color, initials: info.initials, main: info.id === "main" } : { id: c.agent, main: c.agent === "main" }} size="xs" />
											<span className="min-w-0 flex-1 truncate">{c.title}</span>
											<span className="max-w-28 shrink-0 truncate text-xs text-muted-foreground">{c.folder ? `${c.agent} · ${baseName(c.folder)}` : c.agent}</span>
										</CommandItem>
									);
								})}
							</CommandGroup>
						) : null}
						<CommandEmpty>No matching agent or conversation.</CommandEmpty>
					</CommandList>
				</Command>
			</DialogContent>
		</Dialog>
	);
}
