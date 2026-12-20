// Caller-side manager for redeemed Pine live shared rooms (<dataDir>/shares/remote.json, mode 0600).
//
// Strictly isolated from `peers.json` (Settings > Pair stays your own machines only).
// Owns:
// - Redeeming single-use live reference links (`#share=` or `pine://live#`) over WebRTC P2P
// - Reconnecting with saved Ed25519 grants (`shareGrantId`), caching snapshots for offline read
// - Forwarding live `share.event`, `share.meta`, and `share.revoked` notifications to the daemon Bus
// - Routing `share.post` (guest room messages), `share.ask` (asking room agents), `share.agent_join` /
//   `share.post_agent` (bringing your own local agents into the room), and reverse `guest.ask`
//   (answering room questions addressed to agents you brought into that room, strictly sandboxed)
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Duplex } from "node:stream";
import { isShareRole, parseLiveShareLink, type RoomAgentInfo, type ShareRole } from "./live-links.ts";
import { authenticateChannel, PeerChannel, PeerError, type PeerIdentity, RateLimiter } from "./peer-protocol.ts";
import { dialWebRtcPeer } from "./peer-transport.ts";
import {
	cleanDeviceName,
	DEFAULT_SHARE_ASK_RATE,
	type GuestShareInfo,
	type GuestSnapshot,
	type GuestStreamEvent,
	MAX_SHARE_MEDIA_BYTES,
	MAX_SHARE_MESSAGE_BYTES,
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
	/** Local agents this Pine has explicitly introduced into this shared chat room. */
	broughtAgents?: string[];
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
	broughtAgents?: string[];
	addedAt: number;
	lastSeenAt: number;
	online: boolean;
	revoked?: boolean;
	snapshot?: GuestSnapshot;
}

export interface RemoteShareProvider {
	hasAgent(agent: string): boolean;
	agentMeta?(agent: string): ShareAgentMeta | undefined;
	redact?(text: string): string;
	/** Run an isolated sandboxed `~u` reply for a local agent that this guest explicitly brought into a shared room. */
	askLocalAgentSandboxed?(opts: {
		agent: string;
		roomId: string;
		hostName: string;
		text: string;
		from: string;
		roomContext?: string;
		signal: AbortSignal;
	}): Promise<{ answer: string; taskId: number }>;
	/** Run the local owner's own agent on their machine (with owner trust & approvals) for a room turn. */
	runLocalAgentInRoom?(opts: {
		shareId: string;
		hostName: string;
		roomTitle: string;
		agent: string;
		text: string;
		snapshot?: GuestSnapshot;
	}): Promise<{ answer: string; taskId: number }>;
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
	private provider?: RemoteShareProvider;
	private rateLimiter: RateLimiter;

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
		provider?: RemoteShareProvider;
	}) {
		this.dir = path.join(opts.dataDir, "shares");
		this.file = path.join(this.dir, "remote.json");
		this.identity = opts.identity;
		this.bus = opts.bus;
		this.log = opts.log;
		this.now = opts.now ?? (() => Date.now());
		this.dial = opts.dial ?? ((service, peerId, label) => dialWebRtcPeer(service, peerId, label));
		this.provider = opts.provider;
		this.rateLimiter = new RateLimiter(this.now);
		this.guestDisplayName = defaultGuestName();
		this.load();
	}

	setProvider(provider: RemoteShareProvider): void {
		this.provider = provider;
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
					typeof s.remoteAgent === "string" &&
					isShareRole(s.role)
				) {
					const broughtAgents = Array.isArray(s.broughtAgents)
						? s.broughtAgents.filter((a): a is string => typeof a === "string" && a.length > 0)
						: undefined;
					this.shares.set(s.id, {
						...s,
						role: s.role,
						hostName: cleanDeviceName(s.hostName),
						remoteSession: typeof s.remoteSession === "string" ? s.remoteSession : "",
						title: typeof s.title === "string" && s.title ? s.title : s.remoteAgent,
						...(broughtAgents?.length ? { broughtAgents } : {}),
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
			...(rec.broughtAgents?.length ? { broughtAgents: rec.broughtAgents } : {}),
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

	/** Redeem a single-use live reference link over WebRTC P2P and persist the scoped remote grant. */
	async redeem(
		link: string,
		opts: { displayName?: string } = {},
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
			const rawRole = info?.role ?? snapshot.role;
			const role: ShareRole = isShareRole(rawRole) ? rawRole : "viewer";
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
				// Re-announce any local agents already introduced to this room so the host refreshes metadata/online state.
				if (rec.role === "chat" && rec.broughtAgents?.length) {
					for (const agentId of rec.broughtAgents) {
						if (this.provider && !this.provider.hasAgent(agentId)) continue;
						const meta = this.provider?.agentMeta?.(agentId);
						void channel
							.call("share.agent_join", {
								agent: agentId,
								...(meta?.color ? { color: meta.color } : {}),
								...(meta?.initials ? { initials: meta.initials } : {}),
								...(meta?.description ? { description: meta.description } : {}),
							})
							.catch(() => {});
					}
				}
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
			async (method, params, signal) => {
				if (method !== "guest.ask") {
					throw new PeerError("forbidden", `method "${method}" is not allowed on a guest room channel`);
				}
				const rec = this.shares.get(id);
				if (!rec || rec.revoked || rec.role !== "chat") {
					throw new PeerError("forbidden", "this shared room does not accept agent questions");
				}
				if (!this.provider?.askLocalAgentSandboxed) {
					throw new PeerError("internal", "sandboxed agent replies are not configured");
				}
				const p = params && typeof params === "object" ? (params as Record<string, unknown>) : {};
				const agentId = typeof p.agent === "string" ? p.agent.trim() : "";
				if (!agentId || !rec.broughtAgents?.includes(agentId)) {
					throw new PeerError("forbidden", `agent "${agentId}" has not joined this shared room`);
				}
				if (!this.provider.hasAgent(agentId)) {
					throw new PeerError("forbidden", `agent "${agentId}" is not available`);
				}
				const rawText = typeof p.text === "string" ? p.text.trim() : "";
				if (!rawText) throw new PeerError("bad_request", "message text is required");
				if (Buffer.byteLength(rawText, "utf8") > MAX_SHARE_MESSAGE_BYTES) {
					throw new PeerError("bad_request", `message exceeds ${MAX_SHARE_MESSAGE_BYTES} byte limit`);
				}
				const rate = this.rateLimiter.consume(`guest-ask:${id}`, DEFAULT_SHARE_ASK_RATE);
				if (!rate.ok) {
					throw new PeerError("rate_limited", "rate limit exceeded; try again later");
				}
				const from = typeof p.from === "string" && p.from.trim() ? cleanDeviceName(p.from) : rec.hostName;
				const roomContext = typeof p.context === "string" && p.context.trim() ? p.context.slice(0, 4000) : undefined;
				const res = await this.provider.askLocalAgentSandboxed({
					agent: agentId,
					roomId: id,
					hostName: rec.hostName,
					text: rawText,
					from,
					...(roomContext ? { roomContext } : {}),
					signal,
				});
				const answer = this.provider.redact ? this.provider.redact(res.answer) : res.answer;
				const agentMeta = this.provider.agentMeta?.(agentId) ?? { id: agentId };
				return { answer, agent: agentId, agentMeta };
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
					const title = typeof m.title === "string" && m.title ? m.title : undefined;
					const agents = Array.isArray(m.agents) ? (m.agents as RoomAgentInfo[]) : undefined;
					if (title) rec.title = title;
					if (typeof m.agent === "string" && m.agent) rec.remoteAgent = m.agent;
					if (typeof m.session === "string") rec.remoteSession = m.session;
					if (rec.lastSnapshot) {
						rec.lastSnapshot = {
							...rec.lastSnapshot,
							...(title ? { title } : {}),
							...(agents ? { agents } : {}),
						};
					}
					this.save();
					this.bus?.publish(
						"pine/remote-share-event",
						{ id, kind: "meta", ...(title ? { title } : {}), ...(agents ? { agents } : {}) },
						{ source: "shares", persist: false },
					);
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

	/** Ask an agent participating in a `"chat"` room (runs sandboxed & read-only on that agent's Pine). */
	async askRoomAgent(
		id: string,
		agent: string,
		text: string,
		opts: { grantId?: string; signal?: AbortSignal } = {},
	): Promise<{ ok: boolean; answer: string; taskId: number; agent: string; hostName: string; agentMeta?: ShareAgentMeta }> {
		const rec = this.shares.get(id);
		if (!rec) throw new PeerError("bad_request", "live reference not found");
		if (rec.role !== "chat") throw new PeerError("forbidden", "this live reference is read-only");
		const channel = await this.ensureChannel(rec);
		const res = await channel.call<{
			ok: boolean;
			answer: string;
			taskId: number;
			agent: string;
			hostName: string;
			agentMeta?: ShareAgentMeta;
		}>(
			"share.ask",
			{
				agent,
				...(opts.grantId ? { grantId: opts.grantId } : {}),
				text,
				name: this.guestDisplayName,
			},
			opts.signal,
		);
		rec.lastSeenAt = this.now();
		this.save();
		return res;
	}

	/**
	 * Bring one of the local owner's own agents into a `"chat"` room, run it locally with owner trust
	 * & approvals, and post its redacted reply into the room (making it symmetrically `@`-able by others in the room).
	 */
	async runLocalAgent(
		id: string,
		localAgent: string,
		text: string,
	): Promise<{ ok: boolean; answer: string; taskId: number }> {
		const rec = this.shares.get(id);
		if (!rec) throw new PeerError("bad_request", "live reference not found");
		if (rec.role !== "chat") throw new PeerError("forbidden", "this live reference is read-only");
		if (!this.provider?.hasAgent(localAgent) || !this.provider.runLocalAgentInRoom) {
			throw new PeerError("bad_request", `unknown local agent "${localAgent}"`);
		}
		const channel = await this.ensureChannel(rec);
		const meta = this.provider.agentMeta?.(localAgent);
		const joined = await channel.call<{ ok: boolean; agents?: RoomAgentInfo[] }>("share.agent_join", {
			agent: localAgent,
			...(meta?.color ? { color: meta.color } : {}),
			...(meta?.initials ? { initials: meta.initials } : {}),
			...(meta?.description ? { description: meta.description } : {}),
		});
		if (!rec.broughtAgents) rec.broughtAgents = [];
		if (!rec.broughtAgents.includes(localAgent)) {
			rec.broughtAgents.push(localAgent);
		}
		if (joined?.agents && rec.lastSnapshot) {
			rec.lastSnapshot = { ...rec.lastSnapshot, agents: joined.agents };
		}
		this.save();
		this.emitChanged(id);

		await channel.call("share.post", {
			text: `@${localAgent} ${text}`,
			name: this.guestDisplayName,
		});

		const localRes = await this.provider.runLocalAgentInRoom({
			shareId: id,
			hostName: rec.hostName,
			roomTitle: rec.title,
			agent: localAgent,
			text,
			snapshot: rec.lastSnapshot,
		});
		const answer = this.provider.redact ? this.provider.redact(localRes.answer) : localRes.answer;
		await channel.call("share.post_agent", {
			agent: localAgent,
			answer,
		});
		rec.lastSeenAt = this.now();
		this.save();
		return { ok: true, answer, taskId: localRes.taskId };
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

	/** Lifecycle: drop a deleted local agent from any rooms it had joined. */
	eraseAgent(agent: string): void {
		let changed = false;
		for (const rec of this.shares.values()) {
			if (!rec.broughtAgents?.includes(agent)) continue;
			rec.broughtAgents = rec.broughtAgents.filter((a) => a !== agent);
			changed = true;
		}
		if (changed) {
			this.save();
			this.emitChanged();
		}
	}

	/** Lifecycle: rename a local agent in any rooms it had joined. */
	renameAgent(from: string, to: string): void {
		if (from === to) return;
		let changed = false;
		for (const rec of this.shares.values()) {
			if (!rec.broughtAgents?.includes(from)) continue;
			rec.broughtAgents = rec.broughtAgents.map((a) => (a === from ? to : a));
			changed = true;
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
