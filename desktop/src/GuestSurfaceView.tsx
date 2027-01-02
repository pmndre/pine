// Standalone P2P guest surface view for Canvas, Design, and Board shares (zero chat chrome).
// Rendered inside Pine's real `OwnerApp` -> `LiveShareTab` -> `CodePanel` for BOTH:
// 1. Web browser guests (`store.guestShareMode === true`, inside opaque `sandbox="allow-scripts"` iframe)
// 2. Pine Desktop live-share tabs (`tab.kind === "live-share"` when `share.target` is set)
import { GitForkIcon, Link2OffIcon, RefreshCwIcon, ShieldCheckIcon, UnplugIcon } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { HoverTooltip } from "@/components/hover-tooltip";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Spinner } from "@/components/ui/spinner";
import { TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { RemoteShareSummary } from "./api.ts";
import { bridge, type GuestShareState } from "./bridge.ts";
import { CodePanel } from "./CodePanel.tsx";
import { GuestConversation } from "./GuestConversation.tsx";
import { store, type Tab, useModel } from "./model.ts";
import { applyLook } from "./theme.ts";

export function GuestSurfaceView({ tab, share }: { tab: Tab; share: RemoteShareSummary }) {
	const s = useModel(store);
	useModel(tab);
	const shareId = share.id;
	const isWebGuest = s.guestShareMode;
	const snapshot = s.liveShareSnapshots.get(shareId) ?? share.snapshot;
	const target = share.target ?? snapshot?.target;
	const hostName = share.hostName || snapshot?.hostName || "Pine";
	const online = share.online && !share.revoked;
	const exportable = Boolean(share.exportable ?? snapshot?.exportable);
	const isForkableSurface = Boolean(target && (target.kind === "canvas" || target.kind === "design" || target.kind === "board"));
	const [forking, setForking] = useState(false);

	if (!target) return null;

	const canForkNow = isForkableSurface && !isWebGuest && exportable && online && !forking;
	const forkTooltip = !exportable
		? "Fork in Pine is disabled by the host."
		: isWebGuest
			? "Open this link in Pine Desktop to fork a local editable copy."
			: !online
				? "Host must be online to fork."
				: "Copy into a new local conversation in Pine";

	const forkAction = isForkableSurface ? (
		<HoverTooltip>
			<TooltipTrigger
				render={
					<Button
						size="xs"
						variant={canForkNow ? "secondary" : "ghost"}
						disabled={!canForkNow}
						data-action="fork-in-pine"
						onClick={async () => {
							if (!canForkNow) return;
							setForking(true);
							try {
								await store.forkRemoteShare(share.id);
							} finally {
								setForking(false);
							}
						}}
						className="h-6 gap-1 px-2 text-xs"
					/>
				}
			>
				{forking ? <Spinner className="size-3" /> : <GitForkIcon className="size-3" />}
				<span>Fork in Pine</span>
			</TooltipTrigger>
			<TooltipContent side="bottom">{forkTooltip}</TooltipContent>
		</HoverTooltip>
	) : null;

	return (
		<div
			data-slot="guest-surface-view"
			data-surface-kind={target.kind}
			className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border bg-background text-sm text-foreground"
		>
			{share.revoked ? (
				<div className="flex shrink-0 items-center justify-between gap-2 border-b border-line-soft bg-destructive/10 px-3 py-1.5 text-xs text-destructive">
					<span className="inline-flex items-center gap-1.5">
						<Link2OffIcon className="size-3.5 shrink-0" />
						Access to this shared surface was revoked by {hostName}.
					</span>
					{!isWebGuest ? (
						<Button size="xs" variant="ghost" onClick={() => void store.leaveLiveShare(share.id)}>
							Remove
						</Button>
					) : null}
				</div>
			) : !online ? (
				<div className="flex shrink-0 items-center justify-between gap-2 border-b border-line-soft bg-muted/40 px-3 py-1.5 text-xs text-muted-foreground">
					<span className="inline-flex items-center gap-1.5">
						<UnplugIcon className="size-3.5 shrink-0" />
						{isWebGuest ? "Host is currently offline. Waiting to reconnect…" : "Host is offline."}
					</span>
					{!isWebGuest ? (
						<Button size="xs" variant="ghost" onClick={() => void store.refreshShares()}>
							<RefreshCwIcon data-icon="inline-start" />
							Reconnect
						</Button>
					) : null}
				</div>
			) : null}

			<CodePanel tab={tab} standalone borderless extraAction={forkAction} />
		</div>
	);
}

/**
 * Web guest entry router used by `App.tsx`:
 * - While connecting (before snapshot arrives), displays a clean neutral connecting shell so
 *   standalone surface links never flash conversation chrome.
 * - Once snapshot arrives with a standalone `snapshot.target`, boots Pine's real `OwnerApp`
 *   in `guestShareMode` (keeping it mounted across subsequent live/offline/revoked transitions).
 * - Full conversation shares route to `<GuestConversation />`.
 */
export function GuestShareEntry({
	initial,
	renderSurface,
}: {
	initial: GuestShareState;
	renderSurface: (state: GuestShareState) => ReactNode;
}) {
	const [state, setState] = useState<GuestShareState>(initial);
	const [surfaceBoot, setSurfaceBoot] = useState<GuestShareState | undefined>(() =>
		"snapshot" in initial && initial.snapshot?.target ? initial : undefined,
	);

	useEffect(() => {
		if (surfaceBoot) return;
		applyLook(bridge.initialState?.prefs.look);
		const off = bridge.onGuestShare?.((update) => {
			if (update.kind !== "state") return;
			setState(update.state);
			if ("snapshot" in update.state && update.state.snapshot?.target) {
				setSurfaceBoot(update.state);
			}
		});
		bridge.ready();
		return () => off?.();
	}, [surfaceBoot]);

	if (surfaceBoot) {
		return <>{renderSurface(surfaceBoot)}</>;
	}
	if ("snapshot" in state && state.snapshot) {
		return <GuestConversation initial={state} />;
	}
	if (state.status === "invalid" || state.status === "revoked" || state.status === "offline") {
		return <GuestConversation initial={state} />;
	}
	return (
		<div className="flex h-dvh w-screen flex-col items-center justify-center bg-background p-6 text-foreground">
			<Empty>
				<EmptyHeader>
					<EmptyMedia variant="icon">
						<Logo className="size-6" />
					</EmptyMedia>
					<EmptyTitle className="inline-flex items-center gap-2">
						<Spinner className="size-4" />
						Connecting to Pine…
					</EmptyTitle>
					<EmptyDescription>Establishing end-to-end encrypted P2P connection…</EmptyDescription>
				</EmptyHeader>
				<EmptyContent>
					<span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
						<ShieldCheckIcon className="size-3.5" />
						Zero server access to your content
					</span>
				</EmptyContent>
			</Empty>
		</div>
	);
}
