// Caller-side manager for redeemed Pine live references (<dataDir>/shares/remote.json, mode 0600).
//
// Strictly isolated from `peers.json` (Settings > Pair stays your own machines only).
// Owns:
// - Redeeming single-use live reference links (`#share=` or `pine://live#`) over WebRTC P2P
// - Reconnecting with saved Ed25519 grants (`shareGrantId`), caching snapshots for offline read
// - Forwarding live `share.event`, `share.meta`, and `share.revoked` notifications to the daemon Bus
// - Routing `share.post` (guest room messages) and `share.ask` (invited remote-agent turns)
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Duplex } from "node:stream";
import { isShareRole, parseLiveShareLink, type ShareRole } from "./live-links.ts";
import { authenticateChannel, PeerChannel, PeerError, type PeerIdentity } from "./peer-protocol.ts";
import { dialWebRtcPeer } from "./peer-transport.ts";
import {
	cleanDeviceName,
	type GuestShareInfo,
	type GuestSnapshot,
	type GuestStreamEvent,
	MAX_SHARE_MEDIA_BYTES,
	type ShareAgentMeta,
} from "./shares.ts";
import type { Bus } from "./store.ts";
import { errText, type Logger } from "./util.ts";

export interface RemoteShareRecord {
	id: string;
	role: ShareRole;
	grantId: string;
	service: string;
	hostPeerId: string;
	hostPublicKey: string;
	hostName: string;
	remoteAgent: string;
	remoteSession: string;
	title: string;
	agentMeta?: ShareAgentMeta;
	/** Local conversation this remote agent joined as a participant (when `role === "agent"`). */
	attachedTo?: { agent: string; session: string };
	addedAt: number;
	lastSeenAt: number;
	revoked?: boolean;
	lastSnapshot?: GuestSnapshot;
}

export interface RemoteShareSummary {
	id: string;
	role: ShareRole;
	grantId: string;
	hostPeerId: string;
	hostName: string;
	remoteAgent: string;
	remoteSession: string;
	title: string;
	agentMeta?: ShareAgentMeta;
	attachedTo?: { agent: string; session: string };
	addedAt: number;
	lastSeenAt: number;
	online: boolean;
	revoked?: boolean;
	snapshot?: GuestSnapshot;
}

interface RemoteShareStoreFile {
	version: 1;
	displayName?: string;
	shares: RemoteShareRecord[];
}

export type RemoteShareDialer = (service: string, targetPeerId: string, label: string) => Promise<Duplex>;

export const MAX_REMOTE_SHARES = 100;

function atomicWrite(file: string, content: string, mode = 0o600): void {
	fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
	const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`;
	fs.writeFileSync(tmp, content, { mode });
	fs.renameSync(tmp, file);
}

function defaultGuestName(): string {
	try {
		const user = os.userInfo().username;
		if (user && user !== "root" && user !== "dev" && user !== "user") return cleanDeviceName(user);
	} catch {}
	return cleanDeviceName(os.hostname().replace(/\.local$/i, ""));
}

export class RemoteShareManager {
	private dir: string;
	private file: string;
	private identity: PeerIdentity;
	private bus?: Bus;
	private log?: Logger;
	private now: () => number;
	private dial: RemoteShareDialer;

	private shares = new Map<string, RemoteShareRecord>();
	private live = new Map<string, PeerChannel>();
	private connecting = new Map<string, Promise<PeerChannel>>();
	private guestDisplayName: string;

	constructor(opts: {
		dataDir: string;
		identity: PeerIdentity;
		bus?: Bus;
		log?: Logger;
		now?: () => number;
		dial?: RemoteShareDialer;
	}) {
		this.dir = path.join(opts.dataDir, "shares");
		this.file = path.join(this.dir, "remote.json");
		this.identity = opts.identity;
		this.bus = opts.bus;
		this.log = opts.log;
		this.now = opts.now ?? (() => Date.now());
		this.dial = opts.dial ?? ((service, peerId, label) => dialWebRtcPeer(service, peerId, label));
		this.guestDisplayName = defaultGuestName();
		this.load();
	}

	private load(): void {
		if (!fs.existsSync(this.file)) return;
		try {
			const parsed = JSON.parse(fs.readFileSync(this.file, "utf8")) as Partial<RemoteShareStoreFile>;
			if (parsed.version !== 1) return;
			if (typeof parsed.displayName === "string" && parsed.displayName.trim()) {
				this.guestDisplayName = cleanDeviceName(parsed.displayName);
			}
			for (const s of parsed.shares ?? []) {
				if (
					s &&
					typeof s.id === "string" &&
					typeof s.grantId === "string" &&
					typeof s.service === "string" &&
					typeof s.hostPeerId === "string" &&
					typeof s.hostPublicKey === "string" &&
					typeof s.remoteAgent === "string"
				) {
					this.shares.set(s.id, {
						...s,
						role: isShareRole(s.role) ? s.role : "viewer",
						hostName: cleanDeviceName(s.hostName),
						remoteSession: typeof s.remoteSession === "string" ? s.remoteSession : "",
						title: typeof s.title === "string" && s.title ? s.title : s.remoteAgent,
					});
				}
			}
		} catch (err) {
			this.log?.warn(`could not read ${this.file}: ${errText(err)}`);
		}
	}

	private save(): void {
		const data: RemoteShareStoreFile = {
			version: 1,
			displayName: this.guestDisplayName,
			shares: [...this.shares.values()],
		};
		atomicWrite(this.file, `${JSON.stringify(data, null, 2)}\n`, 0o600);
	}

	private emitChanged(id?: string): void {
		this.bus?.publish("pine/remote-shares", { ...(id ? { id } : {}) }, { source: "shares", persist: false });
	}

	displayName(): string {
		return this.guestDisplayName;
	}

	setDisplayName(raw: string): string {
		const clean = cleanDeviceName(raw);
		this.guestDisplayName = clean;
		this.save();
		this.emitChanged();
		return clean;
	}

	isOnline(id: string): boolean {
		const ch = this.live.get(id);
		return Boolean(ch && !ch.isClosed);
	}

	private toSummary(rec: RemoteShareRecord, includeSnapshot = false): RemoteShareSummary {
		return {
			id: rec.id,
			role: rec.role,
			grantId: rec.grantId,
			hostPeerId: rec.hostPeerId,
			hostName: rec.hostName,
			remoteAgent: rec.remoteAgent,
			remoteSession: rec.remoteSession,
			title: rec.title,
			...(rec.agentMeta ? { agentMeta: rec.agentMeta } : {}),
			...(rec.attachedTo ? { attachedTo: rec.attachedTo } : {}),
			addedAt: rec.addedAt,
			lastSeenAt: rec.lastSeenAt,
			online: this.isOnline(rec.id),
			...(rec.revoked ? { revoked: true } : {}),
			...(includeSnapshot && rec.lastSnapshot ? { snapshot: rec.lastSnapshot } : {}),
		};
	}

	list(): RemoteShareSummary[] {
		return [...this.shares.values()]
			.sort((a, b) => b.lastSeenAt - a.lastSeenAt)
			.map((r) => this.toSummary(r, false));
	}

	get(id: string): RemoteShareSummary | undefined {
		const rec = this.shares.get(id);
		return rec ? this.toSummary(rec, true) : undefined;
	}

	attachedTo(agent: string, session: string): RemoteShareSummary[] {
		return [...this.shares.values()]
			.filter((r) => r.role === "agent" && !r.revoked && r.attachedTo?.agent === agent && r.attachedTo?.session === session)
			.map((r) => this.toSummary(r, false));
	}

	/** Redeem a single-use live reference link over WebRTC P2P and persist the scoped remote grant. */
	async redeem(
		link: string,
		opts: { displayName?: string; attachTo?: { agent: string; session: string } } = {},
	): Promise<RemoteShareSummary> {
		const parsed = parseLiveShareLink(link);
		if (!parsed) throw new PeerError("bad_request", "not a valid live reference link");
		if (parsed.peerId === this.identity.peerId) {
			throw new PeerError("bad_request", "cannot join your own live reference on the same Pine");
		}
		if (this.shares.size >= MAX_REMOTE_SHARES) {
			throw new PeerError("bad_request", `at most ${MAX_REMOTE_SHARES} active live references`);
		}
		if (opts.displayName?.trim()) {
			this.guestDisplayName = cleanDeviceName(opts.displayName);
		}

		const stream = await this.dial(parsed.service, parsed.peerId, parsed.peerId.slice(0, 8));
		let channel: PeerChannel | undefined;
		try {
			const auth = await authenticateChannel(
				stream,
				this.identity,
				(remote) => {
					if (remote.peerId !== parsed.peerId) {
						throw new PeerError("forbidden", "host peer id mismatch");
					}
					return remote;
				},
				{
					purpose: "share",
					shareSecret: parsed.secret,
					device: this.guestDisplayName,
				},
			);

			const id = `live-${crypto.randomBytes(6).toString("base64url")}`;
			channel = this.createChannel(id, stream, auth.reader);

			let info: GuestShareInfo | undefined;
			try {
				info = await channel.call<GuestShareInfo>("share.info");
			} catch {
				// Older daemon supporting only read-only `share.snapshot`.
			}
			const snapshot = await channel.call<GuestSnapshot>("share.snapshot");
			const role: ShareRole = info?.role ?? snapshot.role ?? "viewer";
			const grantId = info?.shareId || snapshot.shareId;
			if (!grantId) throw new PeerError("internal", "host returned no share grant id");

			const t = this.now();
			const rec: RemoteShareRecord = {
				id,
				role,
				grantId,
				service: parsed.service,
				hostPeerId: parsed.peerId,
				hostPublicKey: auth.publicKey,
				hostName: cleanDeviceName(info?.hostName ?? snapshot.hostName),
				remoteAgent: info?.agent.id ?? snapshot.agent.id,
				remoteSession: info?.session ?? snapshot.session,
				title: info?.title || snapshot.title || snapshot.agent.id,
				agentMeta: info?.agent ?? snapshot.agent,
				...(role === "agent" && opts.attachTo ? { attachedTo: { ...opts.attachTo } } : {}),
				addedAt: t,
				lastSeenAt: t,
				lastSnapshot: snapshot,
			};
			this.shares.set(id, rec);
			this.live.set(id, channel);
			this.save();
			this.emitChanged(id);
			return this.toSummary(rec, true);
		} catch (err) {
			if (channel) channel.close();
			else stream.destroy();
			throw err;
		}
	}

	/** Ensure an active P2P channel to a saved remote share, reconnecting with its saved Ed25519 grant if offline. */
	async connect(id: string): Promise<RemoteShareSummary> {
		const rec = this.shares.get(id);
		if (!rec) throw new PeerError("bad_request", "live reference not found");
		if (rec.revoked) throw new PeerError("forbidden", "access to this live reference was revoked by the host");
		const existing = this.live.get(id);
		if (existing && !existing.isClosed) {
			try {
				const snapshot = await existing.call<GuestSnapshot>("share.snapshot");
				rec.lastSnapshot = snapshot;
				rec.lastSeenAt = this.now();
				this.save();
				return this.toSummary(rec, true);
			} catch (err) {
				existing.close();
				if (this.live.get(id) === existing) this.live.delete(id);
				if (rec.revoked || (err instanceof PeerError && err.code === "forbidden" && err.message === "share_revoked")) {
					rec.revoked = true;
					this.save();
					this.emitChanged(id);
					throw new PeerError("forbidden", "access to this live reference was revoked by the host");
				}
			}
		}

		const channel = await this.ensureChannel(rec);
		try {
			const snapshot = await channel.call<GuestSnapshot>("share.snapshot");
			rec.lastSnapshot = snapshot;
			rec.lastSeenAt = this.now();
			if (snapshot.title) rec.title = snapshot.title;
			this.save();
		} catch {}
		this.emitChanged(id);
		return this.toSummary(rec, true);
	}

	private async ensureChannel(rec: RemoteShareRecord): Promise<PeerChannel> {
		const existing = this.live.get(rec.id);
		if (existing && !existing.isClosed) return existing;
		if (rec.revoked) throw new PeerError("forbidden", "access to this live reference was revoked by the host");
		const inflight = this.connecting.get(rec.id);
		if (inflight) return inflight;

		const p = (async () => {
			const stream = await this.dial(rec.service, rec.hostPeerId, rec.hostName);
			try {
				const auth = await authenticateChannel(
					stream,
					this.identity,
					(remote) => {
						if (remote.peerId !== rec.hostPeerId || remote.publicKey !== rec.hostPublicKey) {
							throw new PeerError("forbidden", "host identity key mismatch");
						}
						return remote;
					},
					{
						purpose: "share",
						shareGrantId: rec.grantId,
						device: this.guestDisplayName,
					},
				);
				const channel = this.createChannel(rec.id, stream, auth.reader);
				this.live.set(rec.id, channel);
				rec.lastSeenAt = this.now();
				this.save();
				this.emitChanged(rec.id);
				return channel;
			} catch (err) {
				stream.destroy();
				if (err instanceof PeerError && err.code === "forbidden" && err.message === "share_revoked") {
					rec.revoked = true;
					this.save();
					this.emitChanged(rec.id);
				}
				throw err;
			} finally {
				this.connecting.delete(rec.id);
			}
		})();

		this.connecting.set(rec.id, p);
		return p;
	}

	private createChannel(id: string, stream: Duplex, reader: import("./peer-protocol.ts").FrameReader): PeerChannel {
		const channel = new PeerChannel(
			stream,
			reader,
			async () => {
				throw new PeerError("forbidden", "guest channel does not accept incoming RPCs");
			},
			(method, params) => {
				const rec = this.shares.get(id);
				if (!rec) return;
				if (method === "share.revoked") {
					rec.revoked = true;
					this.save();
					this.bus?.publish("pine/remote-share-event", { id, kind: "revoked" }, { source: "shares", persist: false });
					this.emitChanged(id);
					channel.close();
					return;
				}
				if (method === "share.meta" && params && typeof params === "object") {
					const m = params as Record<string, unknown>;
					if (typeof m.title === "string" && m.title) rec.title = m.title;
					if (typeof m.agent === "string" && m.agent) rec.remoteAgent = m.agent;
					if (typeof m.session === "string") rec.remoteSession = m.session;
					this.save();
					this.emitChanged(id);
					return;
				}
				if (method === "share.event" && params && typeof params === "object") {
					const ev = params as GuestStreamEvent;
					rec.lastSeenAt = this.now();
					this.bus?.publish("pine/remote-share-event", { id, kind: "event", event: ev }, { source: "shares", persist: false });
				}
			},
		);

		channel.onClose(() => {
			if (this.live.get(id) === channel) {
				this.live.delete(id);
				this.emitChanged(id);
			}
		});

		return channel;
	}

	/** Post a human guest message into a `"chat"` remote share. */
	async post(id: string, text: string): Promise<{ ok: boolean; taskId: number; ts: number }> {
		const rec = this.shares.get(id);
		if (!rec) throw new PeerError("bad_request", "live reference not found");
		if (rec.role !== "chat") throw new PeerError("forbidden", "this live reference is read-only");
		const channel = await this.ensureChannel(rec);
		return await channel.call<{ ok: boolean; taskId: number; ts: number }>("share.post", {
			text,
			name: this.guestDisplayName,
		});
	}

	/** Send a message to an invited `"agent"` remote share and await its sandboxed reply. */
	async ask(
		id: string,
		text: string,
		signal?: AbortSignal,
	): Promise<{ answer: string; taskId: number; agent: string; hostName: string; agentMeta?: ShareAgentMeta }> {
		const rec = this.shares.get(id);
		if (!rec) throw new PeerError("bad_request", "live reference not found");
		if (rec.role !== "agent") throw new PeerError("forbidden", "this live reference does not accept agent questions");
		const channel = await this.ensureChannel(rec);
		const res = await channel.call<{
			answer: string;
			taskId: number;
			agent: string;
			hostName: string;
			agentMeta?: ShareAgentMeta;
		}>("share.ask", { text, name: this.guestDisplayName }, signal);
		rec.lastSeenAt = this.now();
		if (res.agentMeta) rec.agentMeta = res.agentMeta;
		this.save();
		return res;
	}

	/** Fetch an allowlisted media item from a connected `"viewer"` or `"chat"` remote share. */
	async fetchMedia(id: string, ref: string): Promise<{ mime: string; bytes: Buffer }> {
		const rec = this.shares.get(id);
		if (!rec) throw new PeerError("bad_request", "live reference not found");
		const channel = await this.ensureChannel(rec);
		const res = await channel.call<{ mime: string; dataBase64: string }>("share.media", { ref });
		const bytes = Buffer.from(res.dataBase64, "base64");
		if (bytes.length > MAX_SHARE_MEDIA_BYTES) throw new PeerError("bad_request", "media exceeds size limit");
		return { mime: res.mime, bytes };
	}

	/** Attach (or re-attach) an `"agent"` remote share to a local conversation. */
	attachToConversation(id: string, agent: string, session: string): RemoteShareSummary {
		const rec = this.shares.get(id);
		if (!rec) throw new PeerError("bad_request", "live reference not found");
		if (rec.role !== "agent") throw new PeerError("bad_request", "only shared agents can be invited into a conversation");
		rec.attachedTo = { agent, session };
		this.save();
		this.emitChanged(id);
		return this.toSummary(rec, false);
	}

	/** Leave and forget a remote share immediately, closing any open DataChannel. */
	leave(id: string): boolean {
		const rec = this.shares.get(id);
		if (!rec) return false;
		this.shares.delete(id);
		const ch = this.live.get(id);
		if (ch) {
			this.live.delete(id);
			ch.close();
		}
		this.save();
		this.emitChanged(id);
		return true;
	}

	/** Lifecycle: migrate attached remote agents when a local conversation is renamed. */
	renameSession(agent: string, from: string, to: string): void {
		if (from === to) return;
		let changed = false;
		for (const rec of this.shares.values()) {
			if (rec.attachedTo?.agent === agent && rec.attachedTo.session === from) {
				rec.attachedTo = { agent, session: to };
				changed = true;
			}
		}
		if (changed) {
			this.save();
			this.emitChanged();
		}
	}

	/** Lifecycle: detach/leave invited remote agents when a local conversation is removed or moved. */
	removeSession(agent: string, session: string): void {
		const ids: string[] = [];
		for (const rec of this.shares.values()) {
			if (rec.attachedTo?.agent === agent && rec.attachedTo.session === session) ids.push(rec.id);
		}
		for (const id of ids) this.leave(id);
	}

	/** Lifecycle: detach/leave invited remote agents when a local agent is erased. */
	eraseAgent(agent: string): void {
		const ids: string[] = [];
		for (const rec of this.shares.values()) {
			if (rec.attachedTo?.agent === agent) ids.push(rec.id);
		}
		for (const id of ids) this.leave(id);
	}

	/** Lifecycle: migrate attached remote agents when a local agent is renamed. */
	renameAgent(from: string, to: string): void {
		if (from === to) return;
		let changed = false;
		for (const rec of this.shares.values()) {
			if (rec.attachedTo?.agent === from) {
				rec.attachedTo = { agent: to, session: rec.attachedTo.session };
				changed = true;
			}
		}
		if (changed) {
			this.save();
			this.emitChanged();
		}
	}

	stop(): void {
		for (const ch of this.live.values()) ch.close();
		this.live.clear();
		this.connecting.clear();
	}
}
