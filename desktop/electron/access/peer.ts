// A WebRTC peer connection for browser access, and its one data channel as a byte stream: the
// browser makes the offer and the channel labelled `ssh`, the computer answers (`answer`), and SSH runs
// over the stream as over a socket. No Electron here, so that it runs under plain Node in tests.
// The signals are the meeting service's `d` values ({sdp} or {ice}), passed through as they are.
import { createRequire } from "node:module";
import net from "node:net";
import { Duplex } from "node:stream";
import { lookup } from "node:dns/promises";
import type { DataChannel, IceServer as IceServerConfig, PeerConnection } from "node-datachannel";

/** A message for the other peer, in the shape a browser's RTCPeerConnection gives and takes. */
export type Signal = { sdp: { type: string; sdp: string } } | { ice: { candidate: string; sdpMid: string | null; sdpMLineIndex: number | null } };

/** A server that helps a connection, as a browser's RTCIceServer names it. */
export interface IceServer {
	urls: string | string[];
}

/**
 * How a connection reached the other peer: inside the same network, directly over IPv4 or IPv6, or
 * through the owner's relay (TURN) server.
 */
export type PeerPath = "lan" | "ipv4" | "ipv6" | "relay";

/**
 * A relay (TURN) server of the owner's own: where it is, and the user name and password it takes.
 * It is reached over UDP: the library is built on libjuice, which has no TURN over TCP or TLS. Only
 * the computer's side has one.
 */
export interface RelayServer {
	hostname: string;
	port: number;
	username: string;
	password: string;
}

/** Message-framed bulk data channel (`pine-bulk`) with bounded SCTP backpressure. */
export interface BulkChannel {
	/** Sends one binary frame (`<= PIECE` bytes), waiting while the channel buffer exceeds `HIGH`. */
	send(frame: Buffer): Promise<void>;
	/** Registers the handler for incoming binary frames (delivers any frames buffered since open). */
	onMessage(fn: (frame: Buffer) => void): void;
	/** How many bytes wait in the channel to be sent. */
	buffered(): number;
	/** Ends the channel and peer connection. */
	close(): void;
}

/** The two-channel native access pair (`pine-control` byte stream + `pine-bulk` framed channel). */
export interface NativeChannels {
	control: Duplex;
	bulk: BulkChannel;
}

export interface Peer {
	/** Hands this peer a message the other one sent. */
	signal(d: Signal): void;
	/** The legacy `ssh` channel as a byte stream, once it is open. Rejected when native opens or it never opens. */
	channel: Promise<Duplex>;
	/** The native `pine-control` + `pine-bulk` channels, once both are open. Rejected when legacy `ssh` opens or they never open. */
	native: Promise<NativeChannels>;
	/** The path the connection chose, once it is connected. */
	path(): PeerPath | undefined;
	/** How many bytes wait in the channel(s) to be sent. */
	buffered(): number;
	/** Ends the connection; the other peer's stream ends with it. */
	close(): void;
	/** Settles when the connection is closed, from either side. */
	closed: Promise<void>;
}

export interface PeerOptions {
	/** The servers that help (STUN). Empty: only the addresses of this computer's own interfaces. */
	ice: IceServer[];
	/**
	 * The owner's relay server, besides `ice`: the computer reserves an address on it and offers it as
	 * one more candidate. ICE still prefers a direct path; the relay is used where none is found.
	 */
	relay?: RelayServer;
	/** Tests only: no candidate but the relay's, so that two peers on one computer can only meet through it. */
	onlyRelay?: boolean;
	/** Sends a message to the other peer (through the meeting service). */
	send(d: Signal): void;
	/** How long the channel may take to open, in milliseconds. */
	timeoutMs?: number;
}

/** Legacy SSH channel label (kept for pairing and older clients). */
export const LABEL = "ssh";
/** Native access control channel (auth, heartbeat, RPC headers/small responses, events). */
export const CONTROL_LABEL = "pine-control";
/** Native access bulk channel (large API payloads, media, downloads — isolated from control). */
export const BULK_LABEL = "pine-bulk";
/** Messages are cut to this: the size every browser's data channel carries without trouble. */
export const PIECE = 16 * 1024;
/** A writer waits while more than this waits in the channel, and goes on below `LOW`. */
const HIGH = 32 * 1024;
const LOW = 8 * 1024;
/** Tighter bulk-channel water marks so queued bulk frames stay tiny ahead of `pine-control`. */
const BULK_HIGH = 4 * 1024;
const BULK_LOW = 1 * 1024;
/** Fallback poll interval while waiting for `onBufferedAmountLow` to fire. */
const DRAIN_POLL_MS = 25;
/** Conservative DTLS/SCTP MTU to avoid outer UDP fragmentation on cellular and VPN links. */
export const PEER_MTU = 1180;
/**
 * Bounded usrsctp pacing tuned for cellular/VPN links and RFC 4960 (non-I-DATA) fairness:
 * - 32 KiB `sendBufferSize` (>= 2× `PIECE`) caps in-kernel FCFS bufferbloat ahead of `pine-control`.
 * - `initialCongestionWindow: 4` and `maxBurst: 4` avoid UDP tail-drop bursts on 3 Mbps cellular shapers.
 * - `minRetransmitTimeout: 100` / `initialRetransmitTimeout: 250` match WebRTC dcsctp loss recovery
 *   instead of legacy 1 s RFC 4960 RTO stalls.
 */
export const SCTP_SETTINGS = {
	sendBufferSize: 32 * 1024,
	recvBufferSize: 512 * 1024,
	initialCongestionWindow: 4,
	maxBurst: 4,
	delayedSackTime: 20,
	minRetransmitTimeout: 100,
	initialRetransmitTimeout: 250,
} as const;

type Module = typeof import("node-datachannel");
let loaded: Module | Error | undefined;
let sctpConfigured = false;

/**
 * node-datachannel, loaded on the first connection: a system without its prebuilt binary gets a
 * sentence, not a crash of the app. (Its loader requires the binary of this system's package.)
 */
function datachannel(): Module {
	if (loaded instanceof Error) throw loaded;
	if (loaded) return loaded;
	try {
		loaded = createRequire(import.meta.url)("node-datachannel") as Module;
		return loaded;
	} catch (e) {
		loaded = new Error(`Browser access cannot connect on this system: ${e instanceof Error ? e.message : e}`);
		throw loaded;
	}
}

function configureSctp(ndc: Module) {
	if (sctpConfigured) return;
	try {
		ndc.setSctpSettings?.(SCTP_SETTINGS);
		sctpConfigured = true;
	} catch {
		// Older bindings without setSctpSettings still work with default SCTP parameters.
	}
}

/** The computer's side: waits for the client's offer and either `ssh` or `pine-control` + `pine-bulk`. */
export function answer(options: PeerOptions): Peer {
	return start(options, { kind: "answer" });
}

/** The client's legacy side, for tests and the smoke run: makes the offer and the channel (`label`, `ssh` by default). */
export function offer(options: PeerOptions & { label?: string }): Peer {
	return start(options, { kind: "offer-ssh", label: options.label ?? LABEL });
}

/** The client's native side, for tests and Node clients: makes the offer with `pine-control` + `pine-bulk`. */
export function offerNative(options: PeerOptions): Peer {
	return start(options, { kind: "offer-native" });
}

let count = 0;
let live = 0;
let cleanupTimer: NodeJS.Immediate | undefined;

/**
 * The library's threads hold Node's event loop until it is told to let go: when the last
 * connection has closed, it is (outside its own callbacks, which may be the ones closing).
 * Starting a new connection cancels a pending cleanup so libdatachannel never tears down
 * its global state while another peer is being constructed.
 */
function release(ndc: Module) {
	if (cleanupTimer) clearImmediate(cleanupTimer);
	cleanupTimer = setImmediate(() => {
		cleanupTimer = undefined;
		if (live === 0) {
			ndc.cleanup();
			sctpConfigured = false;
		}
	});
}

function acquire(ndc: Module) {
	if (cleanupTimer) {
		clearImmediate(cleanupTimer);
		cleanupTimer = undefined;
	}
	configureSctp(ndc);
	live++;
}

type StartMode = { kind: "answer" } | { kind: "offer-ssh"; label: string } | { kind: "offer-native" };

function start(options: PeerOptions, mode: StartMode): Peer {
	const ndc = datachannel();
	acquire(ndc);
	let pc: PeerConnection;
	try {
		pc = new ndc.PeerConnection(`pine-${++count}`, {
			iceServers: iceServersOf(options.ice, options.relay),
			mtu: PEER_MTU,
			...(options.onlyRelay ? { iceTransportPolicy: "relay" as const } : {}),
		});
	} catch (e) {
		live--;
		release(ndc);
		throw e;
	}
	let done = false;
	let opened = false;
	let stream: ChannelStream | undefined;
	let bulkStream: NativeBulkChannel | undefined;
	// Reserve accepted channels before they open. Rejected channels are closed immediately.
	const taken = new Set<DataChannel>();
	let sshDc: DataChannel | undefined;
	let controlDc: DataChannel | undefined;
	let bulkDc: DataChannel | undefined;
	let controlOpen = false;
	let bulkOpen = false;

	const overlayTimers = new Set<ReturnType<typeof setTimeout>>();
	let overlayDeadline = Date.now() + OVERLAY_DELAY_MS;
	const clearOverlayTimers = () => {
		for (const t of overlayTimers) clearTimeout(t);
		overlayTimers.clear();
	};
	const afterOverlayDelay = (fn: () => void) => {
		const wait = overlayDeadline - Date.now();
		if (wait <= 0) {
			if (!done) fn();
			return;
		}
		const t = setTimeout(() => {
			overlayTimers.delete(t);
			if (!done && !opened) fn();
		}, wait);
		overlayTimers.add(t);
	};

	let resolveClosed!: () => void;
	const closed = new Promise<void>((r) => (resolveClosed = r));
	let resolveChannel!: (s: Duplex) => void;
	let rejectChannel!: (e: Error) => void;
	const channel = new Promise<Duplex>((res, rej) => ((resolveChannel = res), (rejectChannel = rej)));
	channel.catch(() => {});

	let resolveNative!: (n: NativeChannels) => void;
	let rejectNative!: (e: Error) => void;
	const native = new Promise<NativeChannels>((res, rej) => ((resolveNative = res), (rejectNative = rej)));
	native.catch(() => {});

	const close = (why?: string) => {
		if (done) return;
		done = true;
		clearTimeout(timer);
		clearOverlayTimers();
		const err = new Error(why ?? "the connection closed before the channel opened");
		rejectChannel(err);
		rejectNative(err);
		stream?.gone();
		bulkStream?.gone();
		closePeer(pc, [...taken]);
		live--;
		release(ndc);
		resolveClosed();
	};
	const timer = setTimeout(() => close("no channel opened in time"), options.timeoutMs ?? 30_000);

	const maybeOpenNative = () => {
		if (done || opened || !controlDc || !bulkDc || !controlOpen || !bulkOpen) return;
		opened = true;
		clearTimeout(timer);
		clearOverlayTimers();
		rejectChannel(new Error("peer opened native channels"));
		stream = new ChannelStream(controlDc, () => close());
		bulkStream = new NativeBulkChannel(bulkDc, () => close(), () => stream?.buffered() ?? 0);
		resolveNative({ control: stream, bulk: bulkStream });
	};

	const takeSsh = (dc: DataChannel) => {
		if (done || sshDc || controlDc || bulkDc || dc.getLabel() !== LABEL) {
			dc.close();
			return;
		}
		sshDc = dc;
		taken.add(dc);
		const open = () => {
			if (done || opened) return;
			opened = true;
			clearTimeout(timer);
			clearOverlayTimers();
			rejectNative(new Error("peer opened legacy ssh channel"));
			stream = new ChannelStream(dc, () => close());
			resolveChannel(stream);
		};
		if (dc.isOpen()) open();
		else dc.onOpen(open);
	};

	const takeNative = (dc: DataChannel) => {
		const lbl = dc.getLabel();
		if (done || sshDc || (lbl !== CONTROL_LABEL && lbl !== BULK_LABEL)) {
			dc.close();
			return;
		}
		if (lbl === CONTROL_LABEL) {
			if (controlDc) {
				dc.close();
				return;
			}
			controlDc = dc;
			taken.add(dc);
			const onOpen = () => {
				controlOpen = true;
				maybeOpenNative();
			};
			if (dc.isOpen()) onOpen();
			else dc.onOpen(onOpen);
		} else {
			if (bulkDc) {
				dc.close();
				return;
			}
			bulkDc = dc;
			taken.add(dc);
			const onOpen = () => {
				bulkOpen = true;
				maybeOpenNative();
			};
			if (dc.isOpen()) onOpen();
			else dc.onOpen(onOpen);
		}
	};

	const takeIncoming = (dc: DataChannel) => {
		const lbl = dc.getLabel();
		if (lbl === LABEL) return takeSsh(dc);
		if (lbl === CONTROL_LABEL || lbl === BULK_LABEL) return takeNative(dc);
		dc.close();
	};

	pc.onLocalDescription((sdp, type) => !done && options.send({ sdp: { type, sdp: deprioritizeOverlaySdp(sdp) } }));
	pc.onLocalCandidate((candidate, mid) => {
		if (done) return;
		const clean = deprioritizeOverlayCandidate(candidate);
		const send = () => !done && options.send({ ice: { candidate: clean, sdpMid: mid, sdpMLineIndex: 0 } });
		if (isOverlayHostCandidate(candidate)) afterOverlayDelay(send);
		else send();
	});
	pc.onStateChange((state) => {
		if (state === "closed" || state === "failed") close(`the connection ${state}`);
	});
	if (mode.kind === "answer") {
		pc.onDataChannel(takeIncoming);
	} else if (mode.kind === "offer-ssh") {
		try {
			const dc = pc.createDataChannel(mode.label);
			// A channel of another name (a test's) is opened and nothing else: the other side refuses it.
			if (mode.label === LABEL) takeSsh(dc);
			else taken.add(dc);
		} catch (e) {
			close();
			throw e;
		}
	} else {
		try {
			const c = pc.createDataChannel(CONTROL_LABEL);
			const b = pc.createDataChannel(BULK_LABEL);
			takeNative(c);
			takeNative(b);
		} catch (e) {
			close();
			throw e;
		}
	}

	return {
		signal(d) {
			if (done || !d || typeof d !== "object") return;
			try {
				if ("sdp" in d && d.sdp && typeof d.sdp.sdp === "string" && (d.sdp.type === "offer" || d.sdp.type === "answer")) {
					if (!opened) overlayDeadline = Date.now() + OVERLAY_DELAY_MS;
					pc.setRemoteDescription(deprioritizeOverlaySdp(d.sdp.sdp), d.sdp.type);
				}
				// An empty candidate is a browser's "no more candidates": there is nothing to add.
				else if ("ice" in d && d.ice && typeof d.ice.candidate === "string" && d.ice.candidate) {
					const raw = d.ice.candidate;
					const mid = d.ice.sdpMid ?? "0";
					const clean = deprioritizeOverlayCandidate(raw);
					const add = () => {
						try {
							if (!done) pc.addRemoteCandidate(clean, mid);
						} catch {}
					};
					if (isOverlayHostCandidate(raw)) afterOverlayDelay(add);
					else add();
				}
			} catch {
				// A message that does not fit this connection changes nothing: the connection times out.
			}
		},
		channel,
		native,
		path() {
			if (done) return undefined;
			const pair = pc.getSelectedCandidatePair();
			return pair ? pathOfPair(pair) : undefined;
		},
		buffered: () => (stream?.buffered() ?? 0) + (bulkStream?.buffered() ?? 0),
		close: () => close(),
		closed,
	};
}

// The channels must close first, but an already closed channel must not strand the connection.
function closePeer(pc: PeerConnection, dcs: DataChannel[] = []): void {
	for (const dc of dcs) {
		try {
			dc.close();
		} catch {}
	}
	try {
		pc.close();
	} catch {}
}

/**
 * The servers a connection is handed: the STUN servers of the service's list, and a TURN entry from
 * the owner's own setting alone (`relay`), never from the service's list.
 */
export function iceServersOf(ice: IceServer[], relay?: RelayServer): Array<string | IceServerConfig> {
	const servers: Array<string | IceServerConfig> = ice.flatMap((s) => (Array.isArray(s.urls) ? s.urls : [s.urls])).filter((u) => /^stuns?:/.test(u));
	if (relay) servers.push(iceServerOf(relay));
	return servers;
}

/**
 * The relay as node-datachannel takes it: an object, so that no user name or password is written
 * into a URL. Both are always strings, empty or not: the library throws for a relay without both.
 */
export function iceServerOf(relay: RelayServer): IceServerConfig {
	return { hostname: relay.hostname, port: relay.port, relayType: "TurnUdp", username: relay.username, password: relay.password };
}

/**
 * What a try of a relay found. `usable`: it gave this computer an address. `refused`: it answered
 * and gave none, which a TURN server does when the user name or password is wrong (the library does
 * not say which error the server sent, so another refusal reads the same). `silent`: nothing came
 * back in time. `unknown`: its name was not found. `unavailable`: the library cannot run here.
 */
export type RelayTry = "usable" | "refused" | "silent" | "unknown" | "unavailable";

/**
 * Tries to reserve an address on a relay: a connection of its own that gathers relay candidates
 * only, closed as soon as one comes, or gathering ends without one, or `ms` is over. Never throws,
 * and says nothing of the password.
 */
export async function tryRelay(relay: RelayServer, ms = 5000): Promise<RelayTry> {
	let ndc: Module;
	try {
		ndc = datachannel();
	} catch {
		return "unavailable";
	}
	if (!net.isIP(relay.hostname)) {
		try {
			await lookup(relay.hostname);
		} catch {
			return "unknown";
		}
	}
	acquire(ndc);
	let pc: PeerConnection;
	try {
		pc = new ndc.PeerConnection(`pine-relay-${++count}`, { iceServers: [iceServerOf(relay)], iceTransportPolicy: "relay", mtu: PEER_MTU });
	} catch {
		live--;
		release(ndc);
		return "refused";
	}
	return new Promise<RelayTry>((resolve) => {
		let done = false;
		let dc: DataChannel | undefined;
		const end = (result: RelayTry) => {
			if (done) return;
			done = true;
			clearTimeout(timer);
			// Closed outside the library's own callback, which may be the one ending the try. The
			// channel first: one left to the library's cleanup after its connection closed is freed
			// memory there, and the app crashes. Resolve only after closing so callers never race
			// teardown against a subsequent try or server shutdown.
			setImmediate(() => {
				try {
					pc.onLocalCandidate(() => {});
					pc.onGatheringStateChange(() => {});
				} catch {
					// already closed
				}
				closePeer(pc, dc ? [dc] : []);
				live--;
				release(ndc);
				resolve(result);
			});
		};
		const timer = setTimeout(() => end("silent"), ms);
		pc.onLocalCandidate((candidate) => / typ relay\b/.test(candidate) && end("usable"));
		pc.onGatheringStateChange((state) => state === "complete" && end("refused"));
		try {
			// A channel is what starts gathering; it never opens.
			dc = pc.createDataChannel("relay-try");
		} catch {
			end("refused");
		}
	});
}

/** The path of the pair a connection chose: through the relay when either end is an address on it, else by the addresses. */
export function pathOfPair(pair: { local: { type: string; address: string }; remote: { type: string; address: string } }): PeerPath {
	if (pair.local.type === "relay" || pair.remote.type === "relay") return "relay";
	return pathOf(pair.remote.address, pair.local.address);
}

/** Same network when the other peer's address is one no network outside would hand out. */
export function pathOf(remote: string, local: string): PeerPath {
	const [r, l] = [plain(remote), plain(local)];
	if (nearby(r) && nearby(l)) return "lan";
	return net.isIPv6(r) ? "ipv6" : "ipv4";
}

/** An IPv4 address written as IPv6 (`::ffff:a.b.c.d`) is the IPv4 one. */
function plain(address: string): string {
	return address.toLowerCase().replace(/^::ffff:(?=\d+\.)/, "");
}

function nearby(a: string): boolean {
	if (net.isIPv4(a)) {
		const [x, y] = a.split(".").map(Number);
		return x === 10 || x === 127 || (x === 172 && y >= 16 && y < 32) || (x === 192 && y === 168) || (x === 169 && y === 254);
	}
	return a === "::1" || /^fe[89ab]/.test(a) || (/^f[cd]/.test(a) && !isOverlayAddress(a));
}

/**
 * Tailscale/CGNAT overlay addresses (`100.64.0.0/10` and `fd7a:115c:a1e0::/48`) are virtual VPN
 * interfaces advertised by ICE as `typ host`, outranking direct WAN `typ srflx` candidates and
 * causing ICE to prune working direct Wi-Fi/WAN pairs.
 */
function isOverlayAddress(address: string): boolean {
	const a = plain(address);
	if (net.isIPv4(a)) {
		const [x, y] = a.split(".").map(Number);
		return x === 100 && y >= 64 && y < 128;
	}
	return a.startsWith("fd7a:115c:a1e0:");
}

/** RFC 8445 type preference below `srflx` (100) and above `relay` (0), so overlay tunnels act as fallback instead of hijacking direct WAN. */
const OVERLAY_TYPE_PREF = 50;
/** Head start (ms) given to LAN/STUN `srflx` candidates before releasing overlay `typ host` candidates, so trickle timing never lets a VPN beat direct WAN. */
const OVERLAY_DELAY_MS = 2_500;

export function isOverlayHostCandidate(candidate: string): boolean {
	const match = /^(?:a=)?candidate:\S+\s+\d+\s+\S+\s+\d+\s+(\S+)\s+\d+\s+typ\s+host(?:\s|$)/i.exec(candidate);
	return match !== null && isOverlayAddress(match[1]);
}

/** Lower the RFC 8445 priority of an overlay `typ host` ICE candidate line below `srflx` (and above `relay`). */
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

/** Apply `deprioritizeOverlayCandidate` to any `a=candidate:` lines embedded in an SDP payload. */
export function deprioritizeOverlaySdp(sdp: string): string {
	return sdp.replace(/^a=candidate:[^\r\n]+/gim, (line) => deprioritizeOverlayCandidate(line));
}

/** A data channel as a byte stream: writes cut into pieces, and held while the channel is full. */
class ChannelStream extends Duplex {
	#dc: DataChannel;
	#onGone: () => void;
	#waiting: (() => void) | undefined;
	#poll: ReturnType<typeof setInterval> | undefined;
	#over = false;

	constructor(dc: DataChannel, onGone: () => void) {
		super({ allowHalfOpen: false });
		this.#dc = dc;
		this.#onGone = onGone;
		dc.setBufferedAmountLowThreshold(LOW);
		dc.onBufferedAmountLow(() => this.#resume());
		// A data channel cannot be paused: what arrives is held by the stream until it is read.
		// SSH's own windows and native control framing keep that small.
		dc.onMessage((msg) => {
			if (!this.#over) this.push(typeof msg === "string" ? Buffer.from(msg) : Buffer.from(msg as ArrayBuffer));
		});
		dc.onClosed(() => this.#onGone());
		dc.onError(() => this.#onGone());
	}

	buffered(): number {
		return this.#over ? 0 : this.#dc.bufferedAmount();
	}

	/** The channel or the connection is gone: the readable side ends, and nothing more is written. */
	gone() {
		if (this.#over) return;
		this.#over = true;
		this.#resume();
		// Ended, not destroyed: what arrived before is still read to the end.
		this.push(null);
	}

	#waitDrain(threshold: number, go: () => void) {
		this.#waiting = go;
		if (this.#poll) clearInterval(this.#poll);
		this.#poll = setInterval(() => {
			if (this.#over || this.#dc.bufferedAmount() <= threshold) this.#resume();
		}, DRAIN_POLL_MS);
		this.#poll.unref?.();
	}

	#resume() {
		if (this.#poll) {
			clearInterval(this.#poll);
			this.#poll = undefined;
		}
		const go = this.#waiting;
		this.#waiting = undefined;
		go?.();
	}

	override _read() {}

	override _write(chunk: Buffer, _encoding: BufferEncoding, callback: (e?: Error | null) => void) {
		let at = 0;
		const next = () => {
			if (this.#over) return callback(new Error("the channel is closed"));
			try {
				while (at < chunk.length) {
					if (this.#dc.bufferedAmount() > HIGH) {
						this.#waitDrain(LOW, next);
						return;
					}
					const piece = chunk.subarray(at, at + PIECE);
					at += piece.length;
					this.#dc.sendMessageBinary(piece);
				}
			} catch (e) {
				return callback(e instanceof Error ? e : new Error(String(e)));
			}
			callback();
		};
		next();
	}

	/** The writer is done: what waits in the channel is sent first, then the connection closes. */
	override _final(callback: () => void) {
		const finish = () => (this.#onGone(), callback());
		if (this.#over) return finish();
		// Arm the notification before checking the amount: the native sender drains concurrently.
		this.#dc.setBufferedAmountLowThreshold(0);
		if (this.#dc.bufferedAmount() === 0) return finish();
		this.#waitDrain(0, finish);
	}

	override _destroy(error: Error | null, callback: (e: Error | null) => void) {
		if (!this.#over) {
			this.#over = true;
			this.#resume();
			this.#onGone();
		}
		callback(error);
	}
}

/** Framed binary channel (`pine-bulk`) with bounded SCTP backpressure. */
class NativeBulkChannel implements BulkChannel {
	#dc: DataChannel;
	#onGone: () => void;
	#controlBuffered: () => number;
	#over = false;
	#handler: ((frame: Buffer) => void) | undefined;
	#pending: Buffer[] = [];
	#waiters: Array<() => void> = [];
	#poll: ReturnType<typeof setInterval> | undefined;

	constructor(dc: DataChannel, onGone: () => void, controlBuffered: () => number = () => 0) {
		this.#dc = dc;
		this.#onGone = onGone;
		this.#controlBuffered = controlBuffered;
		dc.setBufferedAmountLowThreshold(BULK_LOW);
		dc.onBufferedAmountLow(() => this.#wake());
		dc.onMessage((msg) => {
			if (this.#over) return;
			const frame = typeof msg === "string" ? Buffer.from(msg) : Buffer.from(msg as ArrayBuffer);
			if (this.#handler) this.#handler(frame);
			else this.#pending.push(frame);
		});
		dc.onClosed(() => this.#onGone());
		dc.onError(() => this.#onGone());
	}

	onMessage(fn: (frame: Buffer) => void): void {
		this.#handler = fn;
		if (this.#pending.length) {
			const queued = this.#pending;
			this.#pending = [];
			for (const frame of queued) fn(frame);
		}
	}

	buffered(): number {
		return this.#over ? 0 : this.#dc.bufferedAmount();
	}

	close(): void {
		this.#onGone();
	}

	gone(): void {
		if (this.#over) return;
		this.#over = true;
		this.#pending.length = 0;
		this.#wake();
	}

	#wake(): void {
		if (this.#poll) {
			clearInterval(this.#poll);
			this.#poll = undefined;
		}
		if (!this.#waiters.length) return;
		const list = this.#waiters;
		this.#waiters = [];
		for (const fn of list) fn();
	}

	#waitDrain(): Promise<void> {
		return new Promise((resolve) => {
			this.#waiters.push(resolve);
			if (!this.#poll) {
				this.#poll = setInterval(() => {
					if (this.#over || this.#dc.bufferedAmount() <= BULK_LOW) this.#wake();
				}, DRAIN_POLL_MS);
				this.#poll.unref?.();
			}
		});
	}

	async send(frame: Buffer): Promise<void> {
		if (frame.length > PIECE) throw new Error(`bulk frame exceeds ${PIECE} bytes`);
		while (!this.#over && (this.#dc.bufferedAmount() > BULK_HIGH || this.#controlBuffered() > 0)) {
			await this.#waitDrain();
		}
		if (this.#over) throw new Error("the bulk channel is closed");
		this.#dc.sendMessageBinary(frame);
		// Yield a turn so incoming `pine-control` frames (pings, RPCs, bulk_ack) preempt bulk bursts.
		await new Promise<void>((resolve) => setImmediate(resolve));
	}
}
