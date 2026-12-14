// Global ADR 0005 LAN peer pairing confirmation toast (4-digit SAS code, 1-second inert Allow button).
// Mounted beside <DevicePairing /> in main.tsx so LAN pairing requests show wherever the owner is in the app.
import { Link2Icon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { createToastManager, Toast, ToastContent, ToastDescription, ToastPortal, ToastProvider, ToastTitle, ToastViewport, toast, useToastManager } from "@/components/ui/toast";
import { api, type PeerLanRequest } from "./api.ts";
import { ALLOW_AFTER_MS } from "./DevicePairing.tsx";
import { store, useModel } from "./model.ts";
import { errText } from "./text.ts";

const peerQuestions = createToastManager();

function AllowButton({ onAllow, disabled = false }: { onAllow: () => void; disabled?: boolean }) {
	const [ready, setReady] = useState(false);
	useEffect(() => {
		const t = setTimeout(() => setReady(true), ALLOW_AFTER_MS);
		return () => clearTimeout(t);
	}, []);
	return (
		<Button size="sm" data-slot="peer-pairing-allow" disabled={!ready || disabled} onClick={onAllow}>
			Allow
		</Button>
	);
}

function PeerQuestionToasts() {
	const { toasts } = useToastManager();
	return (
		<ToastPortal>
			<ToastViewport className="right-4 bottom-4 flex flex-col gap-2">
				{toasts.map((t) => (
					<Toast key={t.id} toast={t} className="w-80">
						<ToastContent>
							<div className="flex items-start gap-2.5">
								<Link2Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
								<div className="flex min-w-0 flex-1 flex-col gap-1">
									<ToastTitle>{t.title}</ToastTitle>
									<ToastDescription>{t.description}</ToastDescription>
								</div>
							</div>
						</ToastContent>
					</Toast>
				))}
			</ToastViewport>
		</ToastPortal>
	);
}

export function PeerPairingToast() {
	const s = useModel(store);
	const shownIds = useRef(new Map<string, string>());
	const pending = s.peerLanRequests;

	useEffect(() => {
		const current = new Set(pending.map((r) => r.id));
		for (const [reqId, toastId] of shownIds.current) {
			if (!current.has(reqId)) {
				peerQuestions.close(toastId);
				shownIds.current.delete(reqId);
			}
		}
		for (const req of pending) {
			if (shownIds.current.has(req.id)) continue;
			const answer = async (allow: boolean, r: PeerLanRequest) => {
				try {
					const res = await api.peersAnswerNearby(r.id, allow);
					const tid = shownIds.current.get(r.id);
					if (tid) {
						peerQuestions.close(tid);
						shownIds.current.delete(r.id);
					}
					await s.refreshPeers();
					if (allow && res.peer) toast.add({ title: `Paired peer "${res.peer.name}"` });
					else if (!allow && res.pausedUntil) toast.add({ title: "Network visibility paused for 10 minutes after 3 refusals." });
				} catch (e) {
					toast.add({ title: errText(e), type: "error" });
				}
			};
			const toastId = peerQuestions.add({
				title: `Pine ${req.shortId} wants to pair`,
				timeout: 0,
				description: (
					<div className="flex flex-col gap-3 pt-1">
						<p className="text-xs text-muted-foreground">
							Confirm this code matches on the other Pine before allowing (joins sandboxed by default):
						</p>
						<div className="text-center font-mono text-2xl font-semibold tracking-[0.25em] tabular-nums" data-slot="peer-sas-code">
							{req.code}
						</div>
						<div className="flex items-center justify-end gap-2">
							<Button size="sm" variant="outline" onClick={() => void answer(false, req)}>
								Refuse
							</Button>
							<AllowButton onAllow={() => void answer(true, req)} />
						</div>
					</div>
				),
			});
			shownIds.current.set(req.id, toastId);
		}
	}, [pending, s]);

	return (
		<ToastProvider toastManager={peerQuestions}>
			<PeerQuestionToasts />
		</ToastProvider>
	);
}
