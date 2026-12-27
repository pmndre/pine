// Unified A2A v1.0 AgentCard & Artifact cards shared across Settings > Agents > Catalogs
// (native P2P directory) and shared conversations (LiveShareTab).
import {
	CheckIcon,
	ChevronDownIcon,
	ChevronRightIcon,
	CopyIcon,
	DownloadIcon,
	ExternalLinkIcon,
	FileCodeIcon,
	FileIcon,
	PackageIcon,
	RadioIcon,
	ShieldAlertIcon,
	SparklesIcon,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import { AgentAvatar } from "@/components/agent-avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import {
	a2aCardIsExportable,
	estimateBase64Bytes,
	formatA2ATaskState,
	formatBytesCompact,
	sanitizeA2AExternalHref,
	sanitizeA2AInterfaceUri,
} from "../../src/a2a-sanitize.ts";
import type { A2AAgentCard, A2AArtifact, A2APart, A2ATask, A2ATaskState } from "./api.ts";
import { Markdown } from "./markdown.tsx";

export function A2AStatusBadge({ state, className }: { state: A2ATaskState; className?: string }) {
	const info = formatA2ATaskState(state);
	const variant = info.tone === "bad" ? "destructive" : info.tone === "good" ? "secondary" : "outline";
	return (
		<Badge
			variant={variant}
			data-a2a-state={state}
			className={cn(
				"gap-1 font-mono text-[11px]",
				info.tone === "good" && "border-add/30 bg-add/10 text-add",
				info.tone === "info" && "border-info/30 bg-info/10 text-info",
				info.tone === "warn" && "border-warn/40 bg-warn/10 text-warn",
				className,
			)}
		>
			{info.spinning ? <Spinner className="size-3" /> : null}
			<span>{info.label}</span>
		</Badge>
	);
}

export interface AgentCardViewProps {
	card: A2AAgentCard;
	/** Source label, e.g. peer name or shared room title. */
	sourceLabel?: string;
	sourceKind?: "peer" | "share";
	online?: boolean;
	exportable?: boolean;
	compact?: boolean;
	actions?: ReactNode;
	className?: string;
}

/** Structured A2A v1.0 AgentCard view used in P2P Catalogs and shared conversations. */
export function AgentCardView({
	card,
	sourceLabel,
	sourceKind,
	online,
	exportable,
	compact = false,
	actions,
	className,
}: AgentCardViewProps) {
	const canClone = exportable ?? a2aCardIsExportable(card);
	const primaryInterface = card.supportedInterfaces?.[0];
	const safeUri = sanitizeA2AInterfaceUri(primaryInterface?.url);
	const protoVersion = primaryInterface?.protocolVersion || "1.0";
	const bindingLabel = primaryInterface?.protocolBinding === "PINE_WEBRTC_JSONRPC" ? "WebRTC" : primaryInterface?.protocolBinding;
	const skills = card.skills ?? [];

	return (
		<div
			data-slot="a2a-agent-card"
			data-agent={card.name}
			className={cn(
				"flex flex-col gap-2.5 rounded-lg border border-border/70 bg-card/60",
				compact ? "p-3" : "p-3.5",
				className,
			)}
		>
			<div className="flex flex-wrap items-start justify-between gap-2.5">
				<div className="flex min-w-0 flex-1 items-start gap-2.5">
					<AgentAvatar agent={{ id: card.name }} size={compact ? "sm" : "default"} className="mt-0.5 shrink-0" />
					<div className="min-w-0 flex-1">
						<div className="flex flex-wrap items-center gap-1.5">
							<span className="truncate font-mono text-sm font-medium">{card.name}</span>
							{online !== undefined ? (
								<span
									className={cn("inline-block size-1.5 shrink-0 rounded-full", online ? "bg-add" : "bg-muted-foreground/45")}
									title={online ? "Online" : "Offline"}
									aria-label={online ? "Online" : "Offline"}
								/>
							) : null}
							<Badge variant="outline" className="gap-1 font-mono text-[11px]">
								<RadioIcon className="size-3 text-info" aria-hidden="true" />
								{`A2A v${protoVersion}${bindingLabel ? ` · ${bindingLabel}` : ""}`}
							</Badge>
							{card.version ? (
								<Badge variant="secondary" className="font-mono text-[11px]">
									{card.version.startsWith("v") ? card.version : `v${card.version}`}
								</Badge>
							) : null}
							{canClone ? (
								<Badge variant="secondary" className="gap-1 text-[11px]">
									<DownloadIcon className="size-3" aria-hidden="true" />
									Exportable
								</Badge>
							) : null}
						</div>
						<p className={cn("mt-1 text-xs text-muted-foreground", compact ? "line-clamp-2" : "leading-relaxed")}>
							{card.description || "No description provided."}
						</p>
					</div>
				</div>
				{actions ? <div className="flex shrink-0 flex-wrap items-center gap-1.5">{actions}</div> : null}
			</div>

			<div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-xs text-muted-foreground">
				{sourceLabel ? (
					<span className="inline-flex items-center gap-1">
						<span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-foreground/80">
							{sourceKind === "share" ? "room" : "peer"}
						</span>
						<span className="truncate">{sourceLabel}</span>
					</span>
				) : null}
				{safeUri ? (
					<span className="max-w-full truncate font-mono text-[11px] text-muted-foreground/85" title={safeUri}>
						{safeUri}
					</span>
				) : null}
				{card.capabilities?.streaming ? (
					<span className="inline-flex items-center gap-1 font-mono text-[11px]">
						<SparklesIcon className="size-3" aria-hidden="true" />
						streaming
					</span>
				) : null}
			</div>

			{skills.length > 0 ? (
				<div className="flex flex-wrap items-center gap-1.5">
					{skills.slice(0, compact ? 4 : 8).map((skill) => (
						<Badge
							key={skill.id}
							variant="outline"
							className="max-w-full font-mono text-[11px] font-normal text-muted-foreground"
							title={skill.description || skill.name}
						>
							<span className="truncate">{skill.name}</span>
						</Badge>
					))}
					{skills.length > (compact ? 4 : 8) ? (
						<span className="font-mono text-[11px] text-muted-foreground">
							+{skills.length - (compact ? 4 : 8)} more
						</span>
					) : null}
				</div>
			) : null}
		</div>
	);
}

function JsonDataPart({ data, mediaType }: { data: unknown; mediaType?: string }) {
	const [open, setOpen] = useState(false);
	const [copied, setCopied] = useState(false);
	let formatted = "";
	try {
		formatted = JSON.stringify(data, null, 2);
	} catch {
		formatted = String(data);
	}
	const copy = () => {
		if (typeof navigator !== "undefined" && navigator.clipboard) {
			void navigator.clipboard.writeText(formatted).then(() => {
				setCopied(true);
				window.setTimeout(() => setCopied(false), 1500);
			});
		}
	};

	return (
		<div className="rounded-md border border-border/60 bg-muted/40">
			<div className="flex items-center justify-between gap-2 px-2.5 py-1.5">
				<button
					type="button"
					className="flex min-w-0 items-center gap-1.5 text-left font-mono text-xs text-muted-foreground hover:text-foreground"
					onClick={() => setOpen((v) => !v)}
				>
					{open ? <ChevronDownIcon className="size-3.5 shrink-0" /> : <ChevronRightIcon className="size-3.5 shrink-0" />}
					<FileCodeIcon className="size-3.5 shrink-0" />
					<span className="truncate">{mediaType || "application/json"}</span>
				</button>
				<Button variant="ghost" size="icon-xs" aria-label="Copy JSON data" onClick={copy}>
					{copied ? <CheckIcon className="size-3 text-add" /> : <CopyIcon className="size-3" />}
				</Button>
			</div>
			{open ? (
				<pre className="max-h-72 overflow-auto border-t border-border/60 p-2.5 font-mono text-xs leading-relaxed text-foreground">
					{formatted}
				</pre>
			) : null}
		</div>
	);
}

function ArtifactPartView({ part }: { part: A2APart }) {
	const safeHref = part.url !== undefined ? sanitizeA2AExternalHref(part.url) : undefined;
	const hasUnsafeUrl = part.url !== undefined && !safeHref;

	return (
		<div className="flex flex-col gap-2">
			{typeof part.text === "string" && part.text.trim() ? (
				<div className="min-w-0 text-sm leading-relaxed">
					<Markdown text={part.text} />
				</div>
			) : null}

			{part.data !== undefined ? <JsonDataPart data={part.data} mediaType={part.mediaType} /> : null}

			{safeHref ? (
				<a
					href={safeHref}
					target="_blank"
					rel="noopener noreferrer"
					className="inline-flex w-fit max-w-full items-center gap-1.5 rounded-md border border-border/70 bg-muted/40 px-2.5 py-1 text-xs text-foreground transition-colors hover:bg-muted"
				>
					<ExternalLinkIcon className="size-3.5 shrink-0 text-muted-foreground" />
					<span className="truncate font-mono">{part.filename || safeHref}</span>
					{part.mediaType ? <span className="shrink-0 text-muted-foreground">({part.mediaType})</span> : null}
				</a>
			) : hasUnsafeUrl ? (
				<div
					data-a2a-blocked-url="true"
					className="inline-flex w-fit max-w-full items-center gap-1.5 rounded-md border border-destructive/40 bg-destructive/5 px-2.5 py-1 text-xs text-destructive"
				>
					<ShieldAlertIcon className="size-3.5 shrink-0" />
					<span className="truncate font-mono">Blocked unsafe link</span>
				</div>
			) : null}

			{typeof part.raw === "string" && part.raw.length > 0 ? (
				<div className="inline-flex w-fit max-w-full items-center gap-1.5 rounded-md border border-border/70 bg-muted/40 px-2.5 py-1 text-xs text-muted-foreground">
					<FileIcon className="size-3.5 shrink-0" />
					<span className="truncate font-mono">{part.filename || "binary attachment"}</span>
					{part.mediaType ? <span className="shrink-0">({part.mediaType})</span> : null}
					<span className="shrink-0 font-mono">{formatBytesCompact(estimateBase64Bytes(part.raw))}</span>
				</div>
			) : null}
		</div>
	);
}

/** Structured A2A v1.0 Artifact card (text, collapsible JSON data, sanitized external URLs, binary chips). */
export function ArtifactCardView({ artifact, className }: { artifact: A2AArtifact; className?: string }) {
	const title = artifact.name || `Artifact ${artifact.artifactId.slice(0, 8)}`;
	return (
		<div
			data-slot="a2a-artifact-card"
			data-artifact-id={artifact.artifactId}
			className={cn("flex flex-col gap-2 rounded-lg border border-border/70 bg-background/80 p-3", className)}
		>
			<div className="flex flex-wrap items-center justify-between gap-2">
				<div className="flex min-w-0 items-center gap-1.5">
					<PackageIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
					<span className="truncate font-mono text-xs font-medium">{title}</span>
					{artifact.description ? (
						<span className="truncate text-xs text-muted-foreground">— {artifact.description}</span>
					) : null}
				</div>
				<span className="font-mono text-[11px] text-muted-foreground">
					{artifact.parts.length} {artifact.parts.length === 1 ? "part" : "parts"}
				</span>
			</div>
			<div className="flex flex-col gap-2">
				{artifact.parts.map((part, i) => (
					<ArtifactPartView key={`${artifact.artifactId}:${i}`} part={part} />
				))}
			</div>
		</div>
	);
}

/** Structured A2A v1.0 Task result card combining live task status badge and rendered ArtifactCards. */
export function A2ATaskCardView({
	task,
	agentName,
	onCancel,
	className,
}: {
	task: A2ATask;
	agentName?: string;
	onCancel?: () => void;
	className?: string;
}) {
	const resolvedAgent =
		agentName || (typeof task.metadata?.agent === "string" ? task.metadata.agent : undefined) || "remote agent";
	const promptText = task.history
		?.find((m) => m.role === "ROLE_USER")
		?.parts.map((p) => p.text)
		.filter(Boolean)
		.join(" ");
	const statusMessage = task.status.message?.parts
		.map((p) => p.text)
		.filter(Boolean)
		.join(" ");
	const isActive = task.status.state === "TASK_STATE_SUBMITTED" || task.status.state === "TASK_STATE_WORKING";

	return (
		<div
			data-slot="a2a-task-card"
			data-task-id={task.id}
			className={cn("flex flex-col gap-2.5 rounded-lg border border-border/70 bg-card/70 p-3", className)}
		>
			<div className="flex flex-wrap items-center justify-between gap-2">
				<div className="flex min-w-0 items-center gap-2">
					<AgentAvatar agent={{ id: resolvedAgent }} size="xs" />
					<span className="truncate font-mono text-xs font-medium">{resolvedAgent}</span>
					<A2AStatusBadge state={task.status.state} />
				</div>
				<div className="flex items-center gap-2">
					<span className="font-mono text-[11px] text-muted-foreground">{task.id.slice(0, 8)}</span>
					{isActive && onCancel ? (
						<Button variant="ghost" size="xs" onClick={onCancel}>
							Cancel
						</Button>
					) : null}
				</div>
			</div>

			{promptText ? (
				<p className="line-clamp-2 rounded bg-muted/40 px-2.5 py-1.5 text-xs text-muted-foreground">{promptText}</p>
			) : null}

			{statusMessage ? <p className="text-xs text-muted-foreground">{statusMessage}</p> : null}

			{task.artifacts && task.artifacts.length > 0 ? (
				<div className="flex flex-col gap-2">
					{task.artifacts.map((artifact) => (
						<ArtifactCardView key={artifact.artifactId} artifact={artifact} />
					))}
				</div>
			) : isActive ? (
				<div className="flex items-center gap-2 text-xs text-muted-foreground">
					<Spinner className="size-3.5" />
					<span>Waiting for A2A artifacts…</span>
				</div>
			) : null}
		</div>
	);
}
