// A2A v1.0 hybrid file-artifact wire encoding and chunked PeerChannel transfer (`a2a.artifact_read`).
// Built directly on top of the generic conversation `ArtifactStore` (`src/artifacts.ts`).
//
// Wire design:
// - <= INLINE_A2A_ARTIFACT_BYTES (256 KiB): inline base64 in `A2APart.raw` with `metadata: { artifactId, bytes, sha256 }`
//   (also readable via `a2a.artifact_read`).
// - > 256 KiB (up to ARTIFACT_HARD_BYTES = 2 GiB): `A2APart.url = "pine-a2a://artifact/<id>"` pulled on demand
//   in 256 KiB chunks via `a2a.artifact_read`, streamed disk-to-disk with streaming SHA-256 verification.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { parseA2AArtifactUrl, PINE_A2A_ARTIFACT_SCHEME } from "./a2a-sanitize.ts";
import type { A2AArtifact, A2APart, A2ATask } from "./a2a-webrtc.ts";
import {
	ARTIFACT_ID_RE,
	type ArtifactScope,
	type ArtifactStore,
	safeArtifactFilename,
	safeLocalArtifactEntryPath,
	sniffArtifactMime,
	type StagedArtifactRecord,
} from "./artifacts.ts";
import { ARTIFACT_HARD_BYTES, HAND_FILES } from "./handover.ts";
import { type PeerChannel, PeerError } from "./peer-protocol.ts";
import { isInside } from "./security.ts";

/** Inline base64 threshold inside an A2A v1.0 `A2APart.raw` (256 KiB). Larger files use chunked pull. */
export const INLINE_A2A_ARTIFACT_BYTES = 256 * 1024;

/** Default pull chunk size for `a2a.artifact_read` over WebRTC PeerChannel (256 KiB). */
export const A2A_ARTIFACT_CHUNK_BYTES = 256 * 1024;

/** Hard upper bound on a single `a2a.artifact_read` chunk request (512 KiB). */
export const MAX_A2A_ARTIFACT_CHUNK_BYTES = 512 * 1024;

/** Rolling hourly chunk-pull limit for non-owner room guests (~600 MiB/h at 256 KiB/chunk). */
export const DEFAULT_A2A_ARTIFACT_GUEST_READ_RATE = 2400;

/** Rolling hourly chunk-pull limit for board collaborators (2 GiB/h at 256 KiB/chunk). */
export const DEFAULT_A2A_ARTIFACT_COLLABORATOR_READ_RATE = 8192;

/** Rolling hourly chunk-push limit for board collaborators (2 GiB/h at 256 KiB/chunk). */
export const DEFAULT_A2A_ARTIFACT_COLLABORATOR_WRITE_RATE = 8192;

/** Rolling hourly chunk-pull limit for owner-trusted peers (~4 GiB/h at 256 KiB/chunk). */
export const DEFAULT_A2A_ARTIFACT_OWNER_READ_RATE = 16_000;

/** Maximum single-file size for shared-room / board chunked binary/video streaming (256 MiB). */
export const MAX_SHARED_BOARD_ARTIFACT_BYTES = 256 * 1024 * 1024;

const UPLOAD_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
const MAX_CONCURRENT_UPLOADS_PER_GRANT = 8;
const UPLOAD_IDLE_TIMEOUT_MS = 10 * 60 * 1000;

const SHA256_HEX_RE = /^[0-9a-f]{64}$/;

export interface A2AArtifactReadRequest {
	artifactId: string;
	offset: number;
	length?: number;
	/** Relative POSIX path inside a local folder deliverable. */
	entry?: string;
}

export interface A2AArtifactReadResponse {
	artifactId: string;
	name?: string;
	mediaType?: string;
	offset: number;
	dataBase64: string;
	totalBytes: number;
	sha256: string;
	eof: boolean;
}

export interface ExtractedA2AFilePart {
	artifactId: string;
	name: string;
	mediaType: string;
	bytes: number;
	sha256: string;
	inlineBase64?: string;
	chunked: boolean;
}

/** Build an A2A v1.0 file `A2APart` for a staged artifact (inline `raw` <= 256 KiB, `pine-a2a://artifact/<id>` above). */
export function buildA2AFilePart(rec: StagedArtifactRecord, inlineBytes?: Buffer): A2APart {
	const isInline = Boolean(inlineBytes && inlineBytes.length <= INLINE_A2A_ARTIFACT_BYTES);
	return {
		...(isInline
			? { raw: inlineBytes!.toString("base64") }
			: { url: `${PINE_A2A_ARTIFACT_SCHEME}${rec.id}` }),
		filename: rec.name,
		mediaType: rec.mediaType,
		metadata: {
			artifactId: rec.id,
			bytes: rec.bytes,
			sha256: rec.sha256,
			chunked: !isInline,
			transfer: "a2a.artifact_read",
		},
	};
}

/** Build an A2A v1.0 `A2AArtifact` envelope carrying one or more file parts. */
export function buildA2AFileArtifact(artifactId: string, parts: A2APart[], name = "files"): A2AArtifact {
	return {
		artifactId,
		name,
		parts,
	};
}

/** Extract validated file parts from a completed A2A v1.0 `A2ATask` (ignoring unsafe URLs or malformed metadata). */
export function extractA2AFileParts(task: A2ATask): ExtractedA2AFilePart[] {
	const out: ExtractedA2AFilePart[] = [];
	const seen = new Set<string>();
	for (const art of task.artifacts ?? []) {
		for (const part of art.parts ?? []) {
			const meta = part.metadata && typeof part.metadata === "object" ? (part.metadata as Record<string, unknown>) : undefined;
			const urlId = parseA2AArtifactUrl(part.url);
			const metaId = typeof meta?.artifactId === "string" && ARTIFACT_ID_RE.test(meta.artifactId) ? meta.artifactId : undefined;
			const artifactId = urlId ?? metaId;
			if (!artifactId || seen.has(artifactId)) continue;
			const bytes = typeof meta?.bytes === "number" && Number.isFinite(meta.bytes) ? Math.floor(meta.bytes) : undefined;
			const sha256 = typeof meta?.sha256 === "string" && SHA256_HEX_RE.test(meta.sha256.toLowerCase()) ? meta.sha256.toLowerCase() : undefined;
			if (bytes === undefined || bytes < 0 || bytes > ARTIFACT_HARD_BYTES || !sha256) continue;
			const inlineBase64 = typeof part.raw === "string" && part.raw.length > 0 ? part.raw : undefined;
			if (!inlineBase64 && !urlId) continue;
			seen.add(artifactId);
			out.push({
				artifactId,
				name: safeArtifactFilename(part.filename),
				mediaType:
					typeof part.mediaType === "string" && part.mediaType.trim() && !/html|svg|javascript|ecmascript/i.test(part.mediaType)
						? part.mediaType.trim().slice(0, 128)
						: "application/octet-stream",
				bytes,
				sha256,
				...(inlineBase64 ? { inlineBase64 } : {}),
				chunked: !inlineBase64,
			});
			if (out.length >= HAND_FILES) return out;
		}
	}
	return out;
}

/** Read inline bytes if `<= INLINE_A2A_ARTIFACT_BYTES`, else `undefined`. */
export function readArtifactInlineBytes(store: ArtifactStore, id: string): Buffer | undefined {
	const rec = store.get(id);
	if (!rec || rec.bytes > INLINE_A2A_ARTIFACT_BYTES) return undefined;
	try {
		return fs.readFileSync(store.blobPath(id));
	} catch {
		return undefined;
	}
}

/** Stateless byte-chunk reader backing the `a2a.artifact_read` PeerChannel RPC. */
export function readArtifactChunk(
	store: ArtifactStore,
	params: Record<string, unknown>,
	access: {
		grantId?: string;
		conversation?: { agent: string; session: string };
		agentBoards?: ReadonlyArray<{ agent: string; board: string }>;
		/** Required to serve zero-copy local deliverables (never reads closed pine config/data). */
		isSafeLocalPath?: (realTarget: string, agentId: string) => boolean;
	},
): A2AArtifactReadResponse {
	const artifactId = typeof params.artifactId === "string" ? params.artifactId.trim() : "";
	if (!ARTIFACT_ID_RE.test(artifactId)) {
		throw new PeerError("bad_request", "invalid artifactId");
	}
	const offset = typeof params.offset === "number" && Number.isFinite(params.offset) ? Math.floor(params.offset) : -1;
	if (offset < 0) {
		throw new PeerError("bad_request", "offset must be a non-negative integer");
	}
	const rawLen = params.length === undefined ? A2A_ARTIFACT_CHUNK_BYTES : Number(params.length);
	if (!Number.isFinite(rawLen) || rawLen <= 0 || rawLen > MAX_A2A_ARTIFACT_CHUNK_BYTES) {
		throw new PeerError("bad_request", `length must be between 1 and ${MAX_A2A_ARTIFACT_CHUNK_BYTES}`);
	}
	const length = Math.floor(rawLen);
	if (store.canRead(artifactId, access)) {
		const rec = store.get(artifactId);
		if (!rec) {
			throw new PeerError("forbidden", "artifact not found");
		}
		if (offset > rec.bytes) {
			throw new PeerError("bad_request", "offset exceeds artifact size");
		}
		store.touch(rec.id);
		const remaining = rec.bytes - offset;
		const toRead = Math.min(length, remaining);
		if (toRead <= 0) {
			return {
				artifactId: rec.id,
				name: rec.name,
				mediaType: rec.mediaType,
				offset,
				dataBase64: "",
				totalBytes: rec.bytes,
				sha256: rec.sha256,
				eof: true,
			};
		}
		const buf = Buffer.allocUnsafe(toRead);
		const fd = fs.openSync(store.blobPath(rec.id), "r");
		let bytesRead = 0;
		try {
			bytesRead = fs.readSync(fd, buf, 0, toRead, offset);
		} finally {
			fs.closeSync(fd);
		}
		const slice = bytesRead === toRead ? buf : buf.subarray(0, bytesRead);
		return {
			artifactId: rec.id,
			name: rec.name,
			mediaType: rec.mediaType,
			offset,
			dataBase64: slice.toString("base64"),
			totalBytes: rec.bytes,
			sha256: rec.sha256,
			eof: offset + bytesRead >= rec.bytes,
		};
	}

	// Zero-copy local deliverable fallback (strictly scoped to the authorized conversation + safe path guard).
	const local = access.conversation && access.isSafeLocalPath ? store.getLocal(artifactId) : undefined;
	if (!local || local.agent !== access.conversation!.agent || local.session !== access.conversation!.session) {
		throw new PeerError("forbidden", "artifact not accessible for this grant or room");
	}
	let targetFile: string;
	let displayName: string;
	try {
		const realRoot = fs.realpathSync(local.localPath);
		if (!access.isSafeLocalPath!(realRoot, local.agent)) {
			throw new PeerError("forbidden", "local artifact path is closed");
		}
		const rootStat = fs.statSync(realRoot);
		if (local.kind === "folder") {
			if (!rootStat.isDirectory()) throw new PeerError("bad_request", "local folder missing");
			const safeEntry = safeLocalArtifactEntryPath(typeof params.entry === "string" ? params.entry : undefined);
			if (!safeEntry) throw new PeerError("bad_request", "entry is required for folder deliverables");
			const realFile = fs.realpathSync(path.resolve(realRoot, safeEntry));
			if (!isInside(realRoot, realFile) || !access.isSafeLocalPath!(realFile, local.agent)) {
				throw new PeerError("forbidden", "entry escapes folder");
			}
			const fileStat = fs.statSync(realFile);
			if (!fileStat.isFile()) throw new PeerError("bad_request", "entry not found");
			targetFile = realFile;
			displayName = safeArtifactFilename(path.basename(safeEntry));
		} else {
			if (!rootStat.isFile()) throw new PeerError("bad_request", "local file missing");
			targetFile = realRoot;
			displayName = safeArtifactFilename(local.name);
		}
	} catch (err) {
		if (err instanceof PeerError) throw err;
		throw new PeerError("bad_request", "local artifact missing");
	}
	const st = fs.statSync(targetFile);
	if (st.size > ARTIFACT_HARD_BYTES) {
		throw new PeerError("bad_request", "artifact exceeds hard size limit");
	}
	if (offset > st.size) {
		throw new PeerError("bad_request", "offset exceeds artifact size");
	}
	store.touchLocal(local.id);
	const fd = fs.openSync(targetFile, "r");
	let head = Buffer.alloc(0);
	let slice = Buffer.alloc(0);
	let bytesRead = 0;
	try {
		const headBuf = Buffer.alloc(64);
		const hn = fs.readSync(fd, headBuf, 0, 64, 0);
		head = headBuf.subarray(0, hn);
		const toRead = Math.min(length, st.size - offset);
		if (toRead > 0) {
			const buf = Buffer.allocUnsafe(toRead);
			bytesRead = fs.readSync(fd, buf, 0, toRead, offset);
			slice = bytesRead === toRead ? buf : buf.subarray(0, bytesRead);
		}
	} finally {
		fs.closeSync(fd);
	}
	const mediaType = sniffArtifactMime(head, displayName);
	return {
		artifactId: local.id,
		name: displayName,
		mediaType,
		offset,
		dataBase64: slice.toString("base64"),
		totalBytes: st.size,
		sha256: "",
		eof: offset + bytesRead >= st.size,
	};
}

/**
 * Pull an artifact over an authenticated `PeerChannel` via `a2a.artifact_read` (or decode inline base64),
 * streaming disk-to-disk into `store` with exact byte count and streaming SHA-256 verification.
 */
export async function pullArtifactFromChannel(
	store: ArtifactStore,
	channel: PeerChannel,
	part: {
		artifactId: string;
		name: string;
		mediaType?: string;
		bytes: number;
		sha256?: string;
		inlineBase64?: string;
		entry?: string;
	},
	opts: {
		scope: ArtifactScope;
		preserveId?: boolean;
		maxBytes?: number;
		signal?: AbortSignal;
	},
): Promise<StagedArtifactRecord> {
	const maxBytes = Math.min(opts.maxBytes ?? ARTIFACT_HARD_BYTES, ARTIFACT_HARD_BYTES);
	if (!ARTIFACT_ID_RE.test(part.artifactId)) {
		throw new PeerError("bad_request", "invalid artifact id");
	}
	if (!Number.isFinite(part.bytes) || part.bytes < 0 || part.bytes > maxBytes) {
		throw new PeerError("bad_request", `artifact "${part.name}" exceeds maximum allowed size`);
	}
	const expectedSha = typeof part.sha256 === "string" && part.sha256.trim() ? part.sha256.trim().toLowerCase() : "";
	if (expectedSha && !SHA256_HEX_RE.test(expectedSha)) {
		throw new PeerError("bad_request", `artifact "${part.name}" has invalid sha256`);
	}

	if (part.inlineBase64 !== undefined && part.bytes <= INLINE_A2A_ARTIFACT_BYTES) {
		const buf = Buffer.from(part.inlineBase64, "base64");
		if (buf.length !== part.bytes) {
			throw new PeerError("bad_request", `inline artifact "${part.name}" size mismatch`);
		}
		const actualSha = crypto.createHash("sha256").update(buf).digest("hex");
		if (expectedSha && actualSha !== expectedSha) {
			throw new PeerError("bad_request", `inline artifact "${part.name}" sha256 mismatch`);
		}
		return store.stageFromBuffer(buf, {
			...(opts.preserveId ? { id: part.artifactId } : {}),
			name: part.name,
			mediaType: part.mediaType,
			scope: opts.scope,
		});
	}

	const tmp = store.allocTempPath();
	const hash = crypto.createHash("sha256");
	const headChunks: Buffer[] = [];
	let headLen = 0;
	let received = 0;
	let expectedBytes = part.bytes;
	let resolvedName = part.name;
	let resolvedMime = part.mediaType;
	const fd = fs.openSync(tmp, "w", 0o600);
	let closed = false;
	const closeQuiet = () => {
		if (closed) return;
		closed = true;
		try {
			fs.closeSync(fd);
		} catch {}
	};
	try {
		while (true) {
			opts.signal?.throwIfAborted();
			const res = await channel.call<A2AArtifactReadResponse>(
				"a2a.artifact_read",
				{
					artifactId: part.artifactId,
					offset: received,
					length: A2A_ARTIFACT_CHUNK_BYTES,
					...(part.entry ? { entry: part.entry } : {}),
				},
				opts.signal,
			);
			if (!res || typeof res.dataBase64 !== "string" || res.offset !== received) {
				throw new PeerError("bad_request", "malformed a2a.artifact_read chunk response");
			}
			if (received === 0 && !expectedSha && Number.isFinite(res.totalBytes) && res.totalBytes >= 0 && res.totalBytes <= maxBytes) {
				expectedBytes = res.totalBytes;
				if (res.name) resolvedName = safeArtifactFilename(res.name, resolvedName);
				if (res.mediaType) resolvedMime = res.mediaType;
			}
			if (res.totalBytes !== expectedBytes || (expectedSha && res.sha256 && res.sha256.toLowerCase() !== expectedSha)) {
				throw new PeerError("bad_request", `artifact "${resolvedName}" metadata mismatch during pull`);
			}
			if (res.dataBase64.length > Math.ceil((MAX_A2A_ARTIFACT_CHUNK_BYTES * 4) / 3) + 16) {
				throw new PeerError("bad_request", "a2a.artifact_read chunk exceeds maximum size");
			}
			const chunk = Buffer.from(res.dataBase64, "base64");
			if (received + chunk.length > expectedBytes || received + chunk.length > maxBytes) {
				throw new PeerError("bad_request", `artifact "${resolvedName}" exceeded declared size`);
			}
			if (chunk.length > 0) {
				fs.writeSync(fd, chunk, 0, chunk.length, received);
				hash.update(chunk);
				received += chunk.length;
				if (headLen < 64) {
					const slice = chunk.subarray(0, 64 - headLen);
					headChunks.push(slice);
					headLen += slice.length;
				}
			}
			if (res.eof || received >= expectedBytes) break;
			if (chunk.length === 0) {
				throw new PeerError("bad_request", `artifact "${resolvedName}" transfer stalled (empty non-EOF chunk)`);
			}
		}
		closeQuiet();
		if (received !== expectedBytes) {
			throw new PeerError("bad_request", `artifact "${resolvedName}" truncated (${received}/${expectedBytes} bytes)`);
		}
		const actualSha = hash.digest("hex");
		if (expectedSha && actualSha !== expectedSha) {
			throw new PeerError("bad_request", `artifact "${resolvedName}" sha256 mismatch`);
		}
		return store.stageFromTempFile(tmp, {
			...(opts.preserveId ? { id: part.artifactId } : {}),
			name: resolvedName,
			mediaType: resolvedMime,
			head: Buffer.concat(headChunks).subarray(0, 64),
			bytes: received,
			sha256: actualSha,
			scope: opts.scope,
		});
	} catch (err) {
		closeQuiet();
		try {
			fs.unlinkSync(tmp);
		} catch {}
		throw err;
	}
}

export interface A2AArtifactUploadBeginResponse {
	uploadId: string;
	chunkBytes: number;
	maxBytes: number;
}

export interface A2AArtifactUploadChunkResponse {
	uploadId: string;
	offset: number;
	done: boolean;
}

export interface A2AArtifactUploadCommitResponse {
	artifact: {
		id: string;
		name: string;
		mediaType: string;
		bytes: number;
		sha256: string;
		fromAgent?: string;
		fromPeer?: string;
	};
}

interface ActiveArtifactUpload {
	uploadId: string;
	grantId: string;
	name: string;
	mediaType?: string;
	expectedBytes: number;
	expectedSha256: string;
	scope: ArtifactScope;
	tmpPath: string;
	fd: number;
	closed: boolean;
	hash: crypto.Hash;
	headChunks: Buffer[];
	headLen: number;
	offset: number;
	lastActivityAt: number;
}

/**
 * Host-side streaming disk-to-disk receiver for `a2a.artifact_upload_begin` / `_chunk` / `_commit`.
 * Writes chunks directly to a private temp file inside `ArtifactStore.dir` with incremental SHA-256
 * verification and zero full-file RAM buffering.
 */
export class ArtifactUploadManager {
	private readonly sessions = new Map<string, ActiveArtifactUpload>();
	private readonly store: ArtifactStore;
	private readonly now: () => number;

	constructor(store: ArtifactStore, now: () => number = () => Date.now()) {
		this.store = store;
		this.now = now;
	}

	private sweepExpired(): void {
		const cutoff = this.now() - UPLOAD_IDLE_TIMEOUT_MS;
		for (const [id, session] of [...this.sessions]) {
			if (session.lastActivityAt < cutoff) {
				this.cleanupSession(id, session);
			}
		}
	}

	private cleanupSession(uploadId: string, session: ActiveArtifactUpload): void {
		this.sessions.delete(uploadId);
		if (!session.closed) {
			session.closed = true;
			try {
				fs.closeSync(session.fd);
			} catch {}
		}
		try {
			fs.unlinkSync(session.tmpPath);
		} catch {}
	}

	/** Open a new chunked upload session for `grantId` targeting `scope`. */
	begin(
		grantId: string,
		params: Record<string, unknown>,
		opts: { scope: ArtifactScope; maxBytes?: number },
	): A2AArtifactUploadBeginResponse {
		this.sweepExpired();
		let activeForGrant = 0;
		for (const s of this.sessions.values()) {
			if (s.grantId === grantId) activeForGrant++;
		}
		if (activeForGrant >= MAX_CONCURRENT_UPLOADS_PER_GRANT) {
			throw new PeerError("rate_limited", "too many concurrent artifact uploads");
		}
		const maxBytes = Math.min(opts.maxBytes ?? MAX_SHARED_BOARD_ARTIFACT_BYTES, ARTIFACT_HARD_BYTES);
		const name = safeArtifactFilename(typeof params.name === "string" ? params.name : undefined, "artifact");
		const bytes = typeof params.bytes === "number" && Number.isFinite(params.bytes) ? Math.floor(params.bytes) : -1;
		if (bytes < 0 || bytes > maxBytes) {
			throw new PeerError(
				"bad_request",
				`artifact "${name}" size (${bytes} bytes) exceeds maximum allowed (${maxBytes} bytes)`,
			);
		}
		const expectedSha256 = typeof params.sha256 === "string" ? params.sha256.trim().toLowerCase() : "";
		if (!SHA256_HEX_RE.test(expectedSha256)) {
			throw new PeerError("bad_request", "valid 64-hex sha256 required");
		}
		const mediaType =
			typeof params.mediaType === "string" && params.mediaType.trim()
				? params.mediaType.trim().slice(0, 128)
				: undefined;
		const uploadId = crypto.randomBytes(12).toString("base64url");
		const tmpPath = this.store.allocTempPath();
		const fd = fs.openSync(tmpPath, "w", 0o600);
		this.sessions.set(uploadId, {
			uploadId,
			grantId,
			name,
			mediaType,
			expectedBytes: bytes,
			expectedSha256,
			scope: opts.scope,
			tmpPath,
			fd,
			closed: false,
			hash: crypto.createHash("sha256"),
			headChunks: [],
			headLen: 0,
			offset: 0,
			lastActivityAt: this.now(),
		});
		return {
			uploadId,
			chunkBytes: A2A_ARTIFACT_CHUNK_BYTES,
			maxBytes,
		};
	}

	/** Append one sequential chunk directly to disk and update the incremental SHA-256 digest. */
	chunk(grantId: string, params: Record<string, unknown>): A2AArtifactUploadChunkResponse {
		const uploadId = typeof params.uploadId === "string" ? params.uploadId.trim() : "";
		if (!UPLOAD_ID_RE.test(uploadId)) {
			throw new PeerError("bad_request", "invalid uploadId");
		}
		const session = this.sessions.get(uploadId);
		if (!session || session.grantId !== grantId) {
			throw new PeerError("forbidden", "upload session not found for this grant");
		}
		const offset = typeof params.offset === "number" && Number.isFinite(params.offset) ? Math.floor(params.offset) : -1;
		if (offset !== session.offset) {
			throw new PeerError("bad_request", `unexpected chunk offset ${offset} (expected ${session.offset})`);
		}
		if (typeof params.dataBase64 !== "string") {
			throw new PeerError("bad_request", "dataBase64 required");
		}
		if (params.dataBase64.length > Math.ceil((MAX_A2A_ARTIFACT_CHUNK_BYTES * 4) / 3) + 16) {
			throw new PeerError("bad_request", "upload chunk exceeds maximum size");
		}
		const chunk = Buffer.from(params.dataBase64, "base64");
		if (chunk.length > MAX_A2A_ARTIFACT_CHUNK_BYTES) {
			throw new PeerError("bad_request", "upload chunk exceeds maximum size");
		}
		if (session.offset + chunk.length > session.expectedBytes) {
			this.cleanupSession(uploadId, session);
			throw new PeerError("bad_request", `artifact "${session.name}" upload exceeded declared byte count`);
		}
		if (chunk.length > 0) {
			fs.writeSync(session.fd, chunk, 0, chunk.length, session.offset);
			session.hash.update(chunk);
			if (session.headLen < 64) {
				const slice = chunk.subarray(0, 64 - session.headLen);
				session.headChunks.push(slice);
				session.headLen += slice.length;
			}
			session.offset += chunk.length;
		}
		session.lastActivityAt = this.now();
		return {
			uploadId,
			offset: session.offset,
			done: session.offset >= session.expectedBytes,
		};
	}

	/** Finalize a completed upload, verify exact SHA-256, and stage atomically into `ArtifactStore`. */
	commit(grantId: string, params: Record<string, unknown>): A2AArtifactUploadCommitResponse {
		const uploadId = typeof params.uploadId === "string" ? params.uploadId.trim() : "";
		if (!UPLOAD_ID_RE.test(uploadId)) {
			throw new PeerError("bad_request", "invalid uploadId");
		}
		const session = this.sessions.get(uploadId);
		if (!session || session.grantId !== grantId) {
			throw new PeerError("forbidden", "upload session not found for this grant");
		}
		if (session.offset !== session.expectedBytes) {
			this.cleanupSession(uploadId, session);
			throw new PeerError(
				"bad_request",
				`artifact "${session.name}" upload incomplete (${session.offset}/${session.expectedBytes} bytes)`,
			);
		}
		this.sessions.delete(uploadId);
		if (!session.closed) {
			session.closed = true;
			try {
				fs.closeSync(session.fd);
			} catch {}
		}
		const actualSha = session.hash.digest("hex");
		if (actualSha !== session.expectedSha256) {
			try {
				fs.unlinkSync(session.tmpPath);
			} catch {}
			throw new PeerError("bad_request", `artifact "${session.name}" sha256 mismatch`);
		}
		const rec = this.store.stageFromTempFile(session.tmpPath, {
			name: session.name,
			mediaType: session.mediaType,
			head: Buffer.concat(session.headChunks).subarray(0, 64),
			bytes: session.expectedBytes,
			sha256: actualSha,
			scope: session.scope,
		});
		const fromAgent =
			(rec.scope.kind === "conversation" || rec.scope.kind === "agent-board") && rec.scope.fromAgent
				? rec.scope.fromAgent
				: undefined;
		const fromPeer =
			(rec.scope.kind === "conversation" || rec.scope.kind === "agent-board") && rec.scope.fromPeer
				? rec.scope.fromPeer
				: undefined;
		return {
			artifact: {
				id: rec.id,
				name: rec.name,
				mediaType: rec.mediaType,
				bytes: rec.bytes,
				sha256: rec.sha256,
				...(fromAgent ? { fromAgent } : {}),
				...(fromPeer ? { fromPeer } : {}),
			},
		};
	}

	/** Abort and remove all in-flight uploads belonging to `grantId`. */
	abortGrant(grantId: string): number {
		let count = 0;
		for (const [id, session] of [...this.sessions]) {
			if (session.grantId === grantId) {
				this.cleanupSession(id, session);
				count++;
			}
		}
		return count;
	}

	/** Abort and clean up all in-flight uploads (on daemon shutdown). */
	stop(): void {
		for (const [id, session] of [...this.sessions]) {
			this.cleanupSession(id, session);
		}
	}
}

/** Stream a file's SHA-256 digest and byte size from disk without buffering the whole file in RAM. */
export async function hashFileStreaming(filePath: string, signal?: AbortSignal): Promise<{ bytes: number; sha256: string }> {
	let stat: fs.Stats;
	try {
		stat = await fs.promises.stat(filePath);
	} catch (err) {
		throw new PeerError("bad_request", `artifact upload file not readable: ${err instanceof Error ? err.message : String(err)}`);
	}
	if (!stat.isFile()) {
		throw new PeerError("bad_request", "artifact upload path must be a regular file");
	}
	const hash = crypto.createHash("sha256");
	const fh = await fs.promises.open(filePath, "r");
	const buf = Buffer.allocUnsafe(A2A_ARTIFACT_CHUNK_BYTES);
	let total = 0;
	try {
		while (true) {
			signal?.throwIfAborted();
			const { bytesRead } = await fh.read(buf, 0, buf.length, total);
			if (bytesRead <= 0) break;
			hash.update(bytesRead === buf.length ? buf : buf.subarray(0, bytesRead));
			total += bytesRead;
		}
	} finally {
		await fh.close();
	}
	return { bytes: total, sha256: hash.digest("hex") };
}

/**
 * Push a local file over an authenticated `PeerChannel` via `a2a.artifact_upload_begin`/`_chunk`/`_commit`,
 * streaming disk-to-disk in 256 KiB chunks with O(chunk) RAM and end-to-end SHA-256 verification.
 */
export async function pushArtifactToChannel(
	channel: PeerChannel,
	filePath: string,
	opts: {
		name?: string;
		mediaType?: string;
		board?: string;
		scope?: "local" | "agent";
		maxBytes?: number;
		signal?: AbortSignal;
	} = {},
): Promise<A2AArtifactUploadCommitResponse["artifact"]> {
	const maxBytes = Math.min(opts.maxBytes ?? MAX_SHARED_BOARD_ARTIFACT_BYTES, ARTIFACT_HARD_BYTES);
	const name = safeArtifactFilename(opts.name ?? filePath, "artifact");
	const { bytes, sha256 } = await hashFileStreaming(filePath, opts.signal);
	if (bytes > maxBytes) {
		throw new PeerError(
			"bad_request",
			`artifact "${name}" (${bytes} bytes) exceeds maximum shared-board size (${maxBytes} bytes)`,
		);
	}
	const began = await channel.call<A2AArtifactUploadBeginResponse>(
		"a2a.artifact_upload_begin",
		{
			name,
			bytes,
			sha256,
			...(opts.mediaType ? { mediaType: opts.mediaType } : {}),
			...(opts.board !== undefined ? { board: opts.board } : {}),
			...(opts.scope ? { scope: opts.scope } : {}),
		},
		opts.signal,
	);
	if (!began || typeof began.uploadId !== "string" || !UPLOAD_ID_RE.test(began.uploadId)) {
		throw new PeerError("bad_request", "malformed a2a.artifact_upload_begin response");
	}
	const chunkSize = Math.min(
		Math.max(1024, Math.floor(began.chunkBytes || A2A_ARTIFACT_CHUNK_BYTES)),
		MAX_A2A_ARTIFACT_CHUNK_BYTES,
	);
	const fh = await fs.promises.open(filePath, "r");
	const buf = Buffer.allocUnsafe(chunkSize);
	let offset = 0;
	try {
		while (offset < bytes) {
			opts.signal?.throwIfAborted();
			const toRead = Math.min(chunkSize, bytes - offset);
			const { bytesRead } = await fh.read(buf, 0, toRead, offset);
			if (bytesRead <= 0) {
				throw new PeerError("bad_request", `file "${name}" truncated during upload`);
			}
			const slice = bytesRead === buf.length ? buf : buf.subarray(0, bytesRead);
			const ack = await channel.call<A2AArtifactUploadChunkResponse>(
				"a2a.artifact_upload_chunk",
				{
					uploadId: began.uploadId,
					offset,
					dataBase64: slice.toString("base64"),
				},
				opts.signal,
			);
			offset += bytesRead;
			if (!ack || ack.offset !== offset) {
				throw new PeerError("bad_request", `malformed a2a.artifact_upload_chunk ack at offset ${offset}`);
			}
		}
	} finally {
		await fh.close();
	}
	const committed = await channel.call<A2AArtifactUploadCommitResponse>(
		"a2a.artifact_upload_commit",
		{ uploadId: began.uploadId },
		opts.signal,
	);
	if (!committed?.artifact || !ARTIFACT_ID_RE.test(committed.artifact.id)) {
		throw new PeerError("bad_request", "malformed a2a.artifact_upload_commit response");
	}
	return committed.artifact;
}
