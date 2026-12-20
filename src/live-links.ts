// Pure live-reference link parsing, participant attribution types, and `@` agent-mention helpers.
// Zero Node imports so both the daemon (`src/`) and renderers (`desktop/src/`, `web/`, `mobile/`) share it.

export type ShareRole = "viewer" | "chat" | "agent";

export interface ParsedLiveShareLink {
	service: string;
	peerId: string;
	secret: string;
}

export interface ChatParticipantMeta {
	kind: "host" | "guest" | "local-agent" | "remote-agent";
	name: string;
	/** Agent id for local/remote agents. */
	agentId?: string;
	/** Remote host display name for remote agents or guest rooms. */
	hostName?: string;
	/** Grant id on the host (for guests) or local remote-share id (for remote agents). */
	shareId?: string;
	grantId?: string;
	color?: string;
	initials?: string;
	sandboxed?: boolean;
}

export type PromptTarget =
	| { kind: "room" }
	| { kind: "local-agent"; agent: string }
	| { kind: "remote-agent"; shareId: string };

const PEER_ID_RE = /^[A-Za-z0-9_-]{43}$/;
const SHARE_SECRET_RE = /^[A-Za-z0-9_-]{22}$/;

/**
 * Parse a Pine live-reference link in either unified web form (`https://<host>/#share=<peerId>.<secret>`)
 * or Pine scheme alias (`pine://live#<service>.<peerId>.<secret>`). Returns `null` if not a live share link.
 */
export function parseLiveShareLink(raw: string): ParsedLiveShareLink | null {
	const text = raw.trim();
	if (!text || /\s/.test(text)) return null;

	// Alias form: pine://live#<service>.<peerId>.<secret>
	if (text.toLowerCase().startsWith("pine://live#")) {
		const frag = text.slice("pine://live#".length);
		const lastDot = frag.lastIndexOf(".");
		if (lastDot <= 0) return null;
		const secret = frag.slice(lastDot + 1);
		const beforeSecret = frag.slice(0, lastDot);
		const peerDot = beforeSecret.lastIndexOf(".");
		if (peerDot <= 0) return null;
		const peerId = beforeSecret.slice(peerDot + 1);
		const serviceToken = beforeSecret.slice(0, peerDot);
		if (!PEER_ID_RE.test(peerId) || !SHARE_SECRET_RE.test(secret)) return null;
		if (!serviceToken || /[\s/\\?#]/.test(serviceToken)) return null;
		try {
			const serviceUrl = serviceToken.startsWith("http~")
				? new URL(`http://${serviceToken.slice(5)}`)
				: new URL(`https://${serviceToken}`);
			if (serviceUrl.protocol !== "https:" && serviceUrl.protocol !== "http:") return null;
			return { service: serviceUrl.origin, peerId, secret };
		} catch {
			return null;
		}
	}

	// Unified URL form: https://<service>/#share=<peerId>.<secret>
	if (!/^https?:\/\//i.test(text)) return null;
	try {
		const u = new URL(text);
		if (u.protocol !== "https:" && u.protocol !== "http:") return null;
		const hash = u.hash.startsWith("#") ? u.hash.slice(1) : u.hash;
		const match = /(?:^|&)share=([^&]+)/.exec(hash);
		if (!match) return null;
		const token = decodeURIComponent(match[1]);
		const dot = token.indexOf(".");
		if (dot <= 0 || token.indexOf(".", dot + 1) !== -1) return null;
		const peerId = token.slice(0, dot);
		const secret = token.slice(dot + 1);
		if (!PEER_ID_RE.test(peerId) || !SHARE_SECRET_RE.test(secret)) return null;
		return { service: u.origin, peerId, secret };
	} catch {
		return null;
	}
}

/**
 * Parse a leading `@<handle>` mention at the start of a message against a list of known participant handles
 * (local agent ids or invited remote agent handles). Returns the matched handle (with original casing from
 * `knownHandles`) and the remaining message body, or `null` if the message does not start with a known `@handle`.
 */
export function parseAddressedMention(
	text: string,
	knownHandles: ReadonlyArray<string>,
): { handle: string; body: string } | null {
	const trimmed = text.trimStart();
	if (!trimmed.startsWith("@")) return null;
	const match = /^@([A-Za-z0-9][A-Za-z0-9._-]{0,63})(?:\s+([\s\S]*)|$)/.exec(trimmed);
	if (!match) return null;
	const typed = match[1].toLowerCase();
	const found = knownHandles.find((h) => h.toLowerCase() === typed);
	if (!found) return null;
	return { handle: found, body: (match[2] ?? "").trim() };
}

/** Check whether a value is a valid `ShareRole`. */
export function isShareRole(value: unknown): value is ShareRole {
	return value === "viewer" || value === "chat" || value === "agent";
}
