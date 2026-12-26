// The way to a paired computer: the web bridge's second stream opener (ssh.ts `OpenStream`). It
// joins the meeting service under the computer's machine id, makes a WebRTC peer connection in this, the
// top-level document (never in the page's iframe), and hands SSH the data channel labelled `ssh`
// as its byte stream. The meeting service only passes the few messages that set the connection up;
// what crosses the channel is SSH, end to end, checked against the machine id's host key.
import { CLOSE, isIceServer } from "../relay/src/meet.ts";
import { PeerClosed, type OpenStream, type Transport } from "./ssh.ts";

/** The legacy channel the browser makes and the paired computer takes (kept for pairing and older hosts). */
export const LABEL = "ssh";
/** Native access control channel (auth, heartbeat, RPC headers/small responses, events). */
export const CONTROL_LABEL = "pine-control";
/** Native access bulk channel (large API payloads, uploads, media, downloads — isolated from control). */
export const BULK_LABEL = "pine-bulk";
/** Writes are cut to this: the size every data channel carries without trouble. */
export const PIECE = 16 * 1024;
/** A writer waits while more than this waits in the channel, and goes on once it fell to `LOW`. */
export const HIGH = 128 * 1024;
export const LOW = 32 * 1024;
/** Fallback poll interval while waiting for `onbufferedamountlow` to fire. */
const DRAIN_POLL_MS = 50;

/** Thrown when an older host rejects `pine-control`/`pine-bulk`, signaling legacy `ssh` fallback. */
export class NativeUnsupportedError extends Error {
	constructor(message = "Host does not support native access channels.") {
		super(message);
		this.name = "NativeUnsupportedError";
	}
}

/** Message-framed bulk data channel (`pine-bulk`) with bounded SCTP backpressure. */
export type BulkTransport = {
	/** Sends one binary frame (`<= PIECE` bytes), waiting while the channel buffer exceeds `HIGH`. */
	send(frame: Uint8Array): Promise<void>;
	/** Registers the handler for incoming binary frames (delivers any frames buffered since open). */
	onMessage(listener: (frame: Uint8Array) => void): void;
	/** Ends the channel and underlying peer connection. */
	close(): void;
};

/** Two open native WebRTC channels (`pine-control` byte stream + `pine-bulk` framed channel). */
export type NativeTransport = {
	control: Transport;
	bulk: BulkTransport;
	close(): void;
};

/** Opens a native two-channel transport (`pine-control` + `pine-bulk`). */
export type OpenNativeStream = () => Promise<NativeTransport>;

export type PeerOptions = {
	/** An address of the deployment: the meeting service answers at `meet/join` beside it. */
	service: string;
	/** Reads the deployment's configuration (`GET /meet/config`: `{ice, relay}`), whose `ice` are the servers that help a connection. */
	config(): Promise<unknown>;
	/** How long the paired computer has to be reached, from the join to the open channel; none: 20 seconds. */
	openMs?: number;
	/** DataChannel label (`ssh` by default; `pine-peer` for peer/share channels). */
	label?: string;
};

/** The servers that help a connection, as the configuration names them; anything that is not a STUN or TURN address is left out. */
export function iceOf(config: unknown): RTCIceServer[] {
	const ice = config && typeof config === "object" ? (config as { ice?: unknown }).ice : undefined;
	if (!Array.isArray(ice)) return [];
	return ice.filter(isIceServer).map(({ urls }) => ({ urls }));
}

const OVERLAY_TYPE_PREF = 50;
export const OVERLAY_DELAY_MS = 2_500;

function isOverlayAddress(address: string): boolean {
	const a = address.toLowerCase().replace(/^::ffff:(?=\d+\.)/, "");
	const v4 = /^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(a);
	if (v4) return Number(v4[1]) === 100 && Number(v4[2]) >= 64 && Number(v4[2]) < 128;
	return a.startsWith("fd7a:115c:a1e0:");
}

export function isOverlayHostCandidate(candidate: string): boolean {
	const match = /^(?:a=)?candidate:\S+\s+\d+\s+\S+\s+\d+\s+(\S+)\s+\d+\s+typ\s+host(?:\s|$)/i.exec(candidate);
	return match !== null && isOverlayAddress(match[1]);
}

/** Lower the RFC 8445 priority of Tailscale/CGNAT `typ host` candidates below `srflx` (100) and above `relay` (0). */
export function deprioritizeOverlayCandidate(candidate: string): string {
	const match = /^((?:a=)?candidate:\S+\s+\d+\s+\S+\s+)(\d+)(\s+(\S+)\s+\d+\s+typ\s+host(?:\s|$).*)$/i.exec(candidate);
	if (!match) return candidate;
	const priority = Number(match[2]);
	if (!Number.isInteger(priority) || priority < 0 || priority > 0xffffffff) return candidate;
	if (!isOverlayAddress(match[4])) return candidate;
	if ((priority >>> 24) <= OVERLAY_TYPE_PREF) return candidate;
	const lowered = ((OVERLAY_TYPE_PREF << 24) | (priority & 0x00ffffff)) >>> 0;
	return `${match[1]}${lowered}${match[3]}`;
}

export function deprioritizeOverlaySdp(sdp: string): string {
	return sdp.replace(/^a=candidate:[^\r\n]+/gim, (line) => deprioritizeOverlayCandidate(line));
}

/** A meeting that ended before the channel opened, in the bridge's terms. */
function whyClosed(code: number): PeerClosed {
	if (code === CLOSE.absent) return new PeerClosed("absent");
	if (code === CLOSE.limits) return new PeerClosed("limits");
	if (code === CLOSE.timeout) return new PeerClosed("no-path");
	// The computer ended the meeting (it has as many browsers as it takes), or the service went: no way this time.
	return new PeerClosed("no-path", `The meeting ended before a connection to the computer was made (${code}).`);
}

/**
 * A data channel, open, as SSH's transport: writes cut into pieces of `PIECE` and held while more
 * than `HIGH` waits in the channel. `early`: what arrived before, kept for the listener.
 */
export function channelTransport(pc: RTCPeerConnection, dc: RTCDataChannel, early: Uint8Array[] = []): Transport {
	let listener: ((bytes: Uint8Array) => void) | undefined;
	dc.onmessage = (e) => {
		const bytes = new Uint8Array(e.data as ArrayBuffer);
		if (listener) listener(bytes);
		else early.push(bytes);
	};
	let over = false;
	let room: (() => void) | undefined;
	dc.bufferedAmountLowThreshold = LOW;
	dc.onbufferedamountlow = () => {
		const go = room;
		room = undefined;
		go?.();
	};
	let finish!: () => void;
	const ended = new Promise<Error | undefined>((resolve) => (finish = () => resolve(undefined)));
	const end = () => {
		if (over) return;
		over = true;
		room?.();
		room = undefined;
		try {
			dc.close();
			pc.close();
		} catch {}
		finish();
	};
	dc.onclose = end;
	dc.onerror = end;
	pc.addEventListener("connectionstatechange", () => (pc.connectionState === "failed" || pc.connectionState === "closed") && end());
	// One write at a time, so that the pieces of two writes never interleave while one waits for room.
	let queue = Promise.resolve();
	const send = async (bytes: Uint8Array) => {
		for (let at = 0; at < bytes.length; ) {
			if (over) throw new Error("The connection to the computer is closed.");
			if (dc.bufferedAmount > HIGH) {
				await new Promise<void>((resolve) => (room = resolve));
				continue;
			}
			const piece = bytes.subarray(at, at + PIECE);
			at += piece.length;
			dc.send(piece as Uint8Array<ArrayBuffer>);
		}
	};
	return {
		write(bytes) {
			const done = queue.then(() => send(bytes));
			queue = done.catch(() => {});
			return done;
		},
		onData(next) {
			listener = next;
			for (const bytes of early.splice(0)) next(bytes);
		},
		ended,
		close: end,
	};
}

function toBytes(data: unknown): Uint8Array {
	if (data instanceof ArrayBuffer) return new Uint8Array(data);
	if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
	return new Uint8Array(0);
}

function isPeerConnected(pc: RTCPeerConnection): boolean {
	return pc.connectionState === "connected" || pc.iceConnectionState === "connected" || pc.iceConnectionState === "completed";
}

/**
 * Two open data channels (`pine-control` byte stream + `pine-bulk` message-framed channel) on one
 * peer connection with bounded SCTP backpressure (`HIGH` / `LOW`).
 */
export function nativeChannelTransport(
	pc: RTCPeerConnection,
	controlDc: RTCDataChannel,
	bulkDc: RTCDataChannel,
	earlyControl: Uint8Array[] = [],
	earlyBulk: Uint8Array[] = [],
): NativeTransport {
	let controlListener: ((bytes: Uint8Array) => void) | undefined;
	let bulkListener: ((frame: Uint8Array) => void) | undefined;
	let sawControlData = earlyControl.length > 0;
	controlDc.onmessage = (e) => {
		sawControlData = true;
		const bytes = toBytes(e.data);
		if (controlListener) controlListener(bytes);
		else earlyControl.push(bytes);
	};
	bulkDc.onmessage = (e) => {
		const frame = toBytes(e.data);
		if (bulkListener) bulkListener(frame);
		else earlyBulk.push(frame);
	};

	let over = false;
	let controlRoom: (() => void) | undefined;
	let bulkRoom: (() => void) | undefined;
	controlDc.bufferedAmountLowThreshold = LOW;
	bulkDc.bufferedAmountLowThreshold = LOW;
	controlDc.onbufferedamountlow = () => {
		const go = controlRoom;
		controlRoom = undefined;
		go?.();
	};
	bulkDc.onbufferedamountlow = () => {
		const go = bulkRoom;
		bulkRoom = undefined;
		go?.();
	};

	let finish!: (reason?: Error) => void;
	const ended = new Promise<Error | undefined>((resolve) => (finish = resolve));
	const end = (reason?: Error) => {
		if (over) return;
		over = true;
		const cGo = controlRoom;
		controlRoom = undefined;
		cGo?.();
		const bGo = bulkRoom;
		bulkRoom = undefined;
		bGo?.();
		try {
			controlDc.close();
		} catch {}
		try {
			bulkDc.close();
		} catch {}
		try {
			pc.close();
		} catch {}
		finish(reason);
	};
	const onChannelClose = () => {
		// In browsers, locally created DCs can fire `onopen` via DCEP before an older host's
		// immediate channel rejection arrives. If the peer closed the channels before sending a
		// single byte while DTLS/ICE is still connected, treat it as native-unsupported.
		if (!sawControlData && isPeerConnected(pc)) return end(new NativeUnsupportedError());
		end();
	};
	controlDc.onclose = onChannelClose;
	bulkDc.onclose = onChannelClose;
	controlDc.onerror = () => end();
	bulkDc.onerror = () => end();
	pc.addEventListener("connectionstatechange", () => (pc.connectionState === "failed" || pc.connectionState === "closed") && end());

	const waitRoom = (dc: RTCDataChannel, setRoom: (fn: (() => void) | undefined) => void) =>
		new Promise<void>((resolve) => {
			let settled = false;
			let poll: ReturnType<typeof setInterval> | undefined;
			const done = () => {
				if (settled) return;
				settled = true;
				if (poll !== undefined) clearInterval(poll);
				setRoom(undefined);
				resolve();
			};
			setRoom(done);
			if (over || dc.bufferedAmount <= LOW) return done();
			poll = setInterval(() => {
				if (over || dc.bufferedAmount <= LOW) done();
			}, DRAIN_POLL_MS);
		});

	let controlQueue = Promise.resolve();
	const sendControl = async (bytes: Uint8Array) => {
		for (let at = 0; at < bytes.length; ) {
			if (over) throw new Error("The connection to the computer is closed.");
			if (controlDc.bufferedAmount > HIGH) {
				await waitRoom(controlDc, (fn) => (controlRoom = fn));
				continue;
			}
			const piece = bytes.subarray(at, at + PIECE);
			at += piece.length;
			controlDc.send(piece as Uint8Array<ArrayBuffer>);
		}
	};

	let bulkQueue = Promise.resolve();
	const sendBulk = async (frame: Uint8Array) => {
		if (frame.length > PIECE) throw new Error(`Bulk frame exceeds ${PIECE} bytes.`);
		while (bulkDc.bufferedAmount > HIGH) {
			if (over) throw new Error("The connection to the computer is closed.");
			await waitRoom(bulkDc, (fn) => (bulkRoom = fn));
		}
		if (over) throw new Error("The connection to the computer is closed.");
		bulkDc.send(frame as Uint8Array<ArrayBuffer>);
	};

	return {
		control: {
			write(bytes) {
				const done = controlQueue.then(() => sendControl(bytes));
				controlQueue = done.catch(() => {});
				return done;
			},
			onData(next) {
				controlListener = next;
				for (const bytes of earlyControl.splice(0)) next(bytes);
			},
			ended,
			close: () => end(),
		},
		bulk: {
			send(frame) {
				const done = bulkQueue.then(() => sendBulk(frame));
				bulkQueue = done.catch(() => {});
				return done;
			},
			onMessage(next) {
				bulkListener = next;
				for (const frame of earlyBulk.splice(0)) next(frame);
			},
			close: () => end(),
		},
		close: () => end(),
	};
}

/**
 * Opens the way to the paired computer `id`: the join socket of the meeting service, the offer and
 * the `ssh` channel, the computer's answer. Throws `PeerClosed` when no computer waits ("absent"), when the meeting
 * service is over its limits ("limits"), or when no connection was made in time ("no-path"). Once the
 * channel is open the join socket is closed: the meeting has done its part.
 */
export function peerStream(id: string, options: PeerOptions): OpenStream {
	return async () => {
		// Fetch ICE config in parallel with opening the join WebSocket; it is only needed once "ready" arrives.
		const icePromise = options
			.config()
			.then(iceOf)
			.catch(() => [] as RTCIceServer[]);
		const url = new URL(`meet/join?id=${encodeURIComponent(id)}`, options.service);
		url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
		const ms = options.openMs ?? 20_000;
		return new Promise<Transport>((resolve, reject) => {
			const socket = new WebSocket(url);
			let pc: RTCPeerConnection | undefined;
			let settled = false;
			let starting = false;
			let overlayDeadline = 0;
			const overlayTimers = new Set<ReturnType<typeof setTimeout>>();
			const clearOverlayTimers = () => {
				for (const t of overlayTimers) clearTimeout(t);
				overlayTimers.clear();
			};
			const afterOverlayDelay = (fn: () => void) => {
				const schedule = () => {
					const wait = overlayDeadline - Date.now();
					if (wait <= 0) {
						if (!settled) fn();
						return;
					}
					const t = setTimeout(() => {
						overlayTimers.delete(t);
						if (!settled) schedule();
					}, wait);
					overlayTimers.add(t);
				};
				schedule();
			};
			const fail = (error: Error) => {
				if (settled) return;
				settled = true;
				clearTimeout(timer);
				clearOverlayTimers();
				socket.close();
				pc?.close();
				reject(error);
			};
			const timer = setTimeout(() => fail(new PeerClosed("no-path")), ms);
			const signal = (d: unknown) => socket.readyState === WebSocket.OPEN && socket.send(JSON.stringify({ t: "signal", d }));
			// The computer's candidates (or answer, while config is still in flight) wait until the peer is ready.
			const pendingSignals: any[] = [];
			const pending: RTCIceCandidateInit[] = [];
			let answered = false;
			const addCandidate = async (candidate: RTCIceCandidateInit) => {
				if (!pc || settled) return;
				try {
					if (answered) await pc.addIceCandidate(candidate);
					else pending.push(candidate);
				} catch {}
			};
			const handleSignal = async (d: any) => {
				if (!pc || settled) return;
				try {
					if (d.sdp && d.sdp.type === "answer" && typeof d.sdp.sdp === "string") {
						overlayDeadline = Date.now() + OVERLAY_DELAY_MS;
						await pc.setRemoteDescription({ type: "answer", sdp: deprioritizeOverlaySdp(d.sdp.sdp) });
						answered = true;
						for (const candidate of pending.splice(0)) await pc.addIceCandidate(candidate);
					} else if (d.ice && typeof d.ice.candidate === "string" && d.ice.candidate) {
						const raw = d.ice.candidate;
						const candidate: RTCIceCandidateInit = {
							candidate: deprioritizeOverlayCandidate(raw),
							sdpMid: d.ice.sdpMid ?? null,
							sdpMLineIndex: d.ice.sdpMLineIndex ?? null,
						};
						if (isOverlayHostCandidate(raw)) afterOverlayDelay(() => void addCandidate(candidate));
						else await addCandidate(candidate);
					}
				} catch {
					// A message that does not fit this connection changes nothing: the time limit ends the attempt.
				}
			};
			socket.onerror = () => {};
			socket.onclose = (e) => {
				if (settled) return;
				// A socket that never opened: the service could not be reached, or refused it outright.
				if (e.code === 1006 && !pc && !starting) return fail(new Error("The meeting service could not be reached. Check the network, then try again."));
				fail(whyClosed(e.code));
			};
			socket.onmessage = async (e) => {
				if (settled) return;
				let message: { t?: unknown; d?: any };
				try {
					message = JSON.parse(String(e.data));
				} catch {
					return;
				}
				if (!message || typeof message !== "object") return;
				if (message.t === "ready" && !pc && !starting) {
					starting = true;
					try {
						const ice = await icePromise;
						if (settled) return;
						overlayDeadline = Date.now() + OVERLAY_DELAY_MS;
						const peer = (pc = new RTCPeerConnection({ iceServers: ice }));
						peer.onicecandidate = (c) => {
							if (!c.candidate || !c.candidate.candidate) return;
							const raw = c.candidate.candidate;
							const send = () =>
								signal({
									ice: {
										candidate: deprioritizeOverlayCandidate(raw),
										sdpMid: c.candidate!.sdpMid,
										sdpMLineIndex: c.candidate!.sdpMLineIndex,
									},
								});
							if (isOverlayHostCandidate(raw)) afterOverlayDelay(send);
							else send();
						};
						peer.onconnectionstatechange = () => peer.connectionState === "failed" && fail(new PeerClosed("no-path"));
						const dc = peer.createDataChannel(options.label ?? LABEL, { ordered: true });
						dc.binaryType = "arraybuffer";
						// Bytes the computer sends as soon as the channel opens (SSH's banner) are kept for SSH.
						const early: Uint8Array[] = [];
						dc.onmessage = (m) => early.push(new Uint8Array(m.data as ArrayBuffer));
						dc.onopen = () => {
							if (settled) return;
							settled = true;
							clearTimeout(timer);
							clearOverlayTimers();
							peer.onicecandidate = peer.onconnectionstatechange = dc.onopen = null;
							socket.close(1000, "The channel is open.");
							resolve(channelTransport(peer, dc, early));
						};
						await peer.setLocalDescription(await peer.createOffer());
						signal({ sdp: { type: peer.localDescription!.type, sdp: deprioritizeOverlaySdp(peer.localDescription!.sdp) } });
						for (const queued of pendingSignals.splice(0)) await handleSignal(queued);
					} catch (error) {
						fail(new PeerClosed("no-path", `No connection could be offered to the computer: ${error instanceof Error ? error.message : error}`));
					}
					return;
				}
				if (message.t !== "signal" || !message.d || typeof message.d !== "object") return;
				if (!pc) {
					pendingSignals.push(message.d);
					return;
				}
				await handleSignal(message.d);
			};
		});
	};
}

/**
 * Opens the native two-channel (`pine-control` + `pine-bulk`) WebRTC peer to a paired computer `id`.
 * Throws `NativeUnsupportedError` when an older host rejects the native channels before opening,
 * or `PeerClosed` when the meeting service cannot reach the computer.
 */
export function offerNative(id: string, options: PeerOptions): OpenNativeStream {
	return async () => {
		const icePromise = options
			.config()
			.then(iceOf)
			.catch(() => [] as RTCIceServer[]);
		const url = new URL(`meet/join?id=${encodeURIComponent(id)}`, options.service);
		url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
		const ms = options.openMs ?? 20_000;
		return new Promise<NativeTransport>((resolve, reject) => {
			const socket = new WebSocket(url);
			let pc: RTCPeerConnection | undefined;
			let settled = false;
			let starting = false;
			let overlayDeadline = 0;
			const overlayTimers = new Set<ReturnType<typeof setTimeout>>();
			const clearOverlayTimers = () => {
				for (const t of overlayTimers) clearTimeout(t);
				overlayTimers.clear();
			};
			const afterOverlayDelay = (fn: () => void) => {
				const schedule = () => {
					const wait = overlayDeadline - Date.now();
					if (wait <= 0) {
						if (!settled) fn();
						return;
					}
					const t = setTimeout(() => {
						overlayTimers.delete(t);
						if (!settled) schedule();
					}, wait);
					overlayTimers.add(t);
				};
				schedule();
			};
			const fail = (error: Error) => {
				if (settled) return;
				settled = true;
				clearTimeout(timer);
				clearOverlayTimers();
				socket.close();
				pc?.close();
				reject(error);
			};
			const timer = setTimeout(() => fail(new PeerClosed("no-path")), ms);
			const signal = (d: unknown) => socket.readyState === WebSocket.OPEN && socket.send(JSON.stringify({ t: "signal", d }));
			const pendingSignals: any[] = [];
			const pending: RTCIceCandidateInit[] = [];
			let answered = false;
			const addCandidate = async (candidate: RTCIceCandidateInit) => {
				if (!pc || settled) return;
				try {
					if (answered) await pc.addIceCandidate(candidate);
					else pending.push(candidate);
				} catch {}
			};
			const handleSignal = async (d: any) => {
				if (!pc || settled) return;
				try {
					if (d.sdp && d.sdp.type === "answer" && typeof d.sdp.sdp === "string") {
						overlayDeadline = Date.now() + OVERLAY_DELAY_MS;
						await pc.setRemoteDescription({ type: "answer", sdp: deprioritizeOverlaySdp(d.sdp.sdp) });
						answered = true;
						for (const candidate of pending.splice(0)) await pc.addIceCandidate(candidate);
					} else if (d.ice && typeof d.ice.candidate === "string" && d.ice.candidate) {
						const raw = d.ice.candidate;
						const candidate: RTCIceCandidateInit = {
							candidate: deprioritizeOverlayCandidate(raw),
							sdpMid: d.ice.sdpMid ?? null,
							sdpMLineIndex: d.ice.sdpMLineIndex ?? null,
						};
						if (isOverlayHostCandidate(raw)) afterOverlayDelay(() => void addCandidate(candidate));
						else await addCandidate(candidate);
					}
				} catch {
					// Malformed signal ignored; openMs bounds the attempt.
				}
			};
			socket.onerror = () => {};
			socket.onclose = (e) => {
				if (settled) return;
				if (e.code === 1006 && !pc && !starting) return fail(new Error("The meeting service could not be reached. Check the network, then try again."));
				fail(whyClosed(e.code));
			};
			socket.onmessage = async (e) => {
				if (settled) return;
				let message: { t?: unknown; d?: any };
				try {
					message = JSON.parse(String(e.data));
				} catch {
					return;
				}
				if (!message || typeof message !== "object") return;
				if (message.t === "ready" && !pc && !starting) {
					starting = true;
					try {
						const ice = await icePromise;
						if (settled) return;
						overlayDeadline = Date.now() + OVERLAY_DELAY_MS;
						const peer = (pc = new RTCPeerConnection({ iceServers: ice }));
						peer.onicecandidate = (c) => {
							if (!c.candidate || !c.candidate.candidate) return;
							const raw = c.candidate.candidate;
							const send = () =>
								signal({
									ice: {
										candidate: deprioritizeOverlayCandidate(raw),
										sdpMid: c.candidate!.sdpMid,
										sdpMLineIndex: c.candidate!.sdpMLineIndex,
									},
								});
							if (isOverlayHostCandidate(raw)) afterOverlayDelay(send);
							else send();
						};
						peer.onconnectionstatechange = () => peer.connectionState === "failed" && fail(new PeerClosed("no-path"));

						const controlDc = peer.createDataChannel(CONTROL_LABEL, { ordered: true });
						const bulkDc = peer.createDataChannel(BULK_LABEL, { ordered: true });
						controlDc.binaryType = "arraybuffer";
						bulkDc.binaryType = "arraybuffer";

						const earlyControl: Uint8Array[] = [];
						const earlyBulk: Uint8Array[] = [];
						controlDc.onmessage = (m) => earlyControl.push(toBytes(m.data));
						bulkDc.onmessage = (m) => earlyBulk.push(toBytes(m.data));

						let controlOpen = false;
						let bulkOpen = false;
						const maybeOpen = () => {
							if (settled || !controlOpen || !bulkOpen) return;
							settled = true;
							clearTimeout(timer);
							clearOverlayTimers();
							peer.onicecandidate = peer.onconnectionstatechange = null;
							controlDc.onopen = bulkDc.onopen = null;
							controlDc.onclose = bulkDc.onclose = null;
							controlDc.onerror = bulkDc.onerror = null;
							socket.close(1000, "Native channels open.");
							resolve(nativeChannelTransport(peer, controlDc, bulkDc, earlyControl, earlyBulk));
						};
						const onRejected = () => {
							if (settled) return;
							if (controlOpen || bulkOpen || isPeerConnected(peer)) {
								fail(new NativeUnsupportedError());
							} else {
								fail(new PeerClosed("no-path"));
							}
						};
						controlDc.onopen = () => {
							controlOpen = true;
							maybeOpen();
						};
						bulkDc.onopen = () => {
							bulkOpen = true;
							maybeOpen();
						};
						controlDc.onclose = onRejected;
						bulkDc.onclose = onRejected;
						controlDc.onerror = onRejected;
						bulkDc.onerror = onRejected;

						await peer.setLocalDescription(await peer.createOffer());
						signal({ sdp: { type: peer.localDescription!.type, sdp: deprioritizeOverlaySdp(peer.localDescription!.sdp) } });
						for (const queued of pendingSignals.splice(0)) await handleSignal(queued);
					} catch (error) {
						fail(new PeerClosed("no-path", `No connection could be offered to the computer: ${error instanceof Error ? error.message : error}`));
					}
					return;
				}
				if (message.t !== "signal" || !message.d || typeof message.d !== "object") return;
				if (!pc) {
					pendingSignals.push(message.d);
					return;
				}
				await handleSignal(message.d);
			};
		});
	};
}
