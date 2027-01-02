import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig, type McpOAuthConfig, type McpServerConfig, mcpTaints, PINE_ROOT, type PineConfig, toPiMcp } from "./config.ts";
import { secretName, setEnv, unsetEnv } from "./env-file.ts";
import type { Kv } from "./store.ts";

/** Change a JSON configuration file in place, keeping what is not touched (including ${NAME} placeholders). */
export function editJson(file: string, change: (json: any) => void): void {
	const json = JSON.parse(fs.readFileSync(file, "utf8"));
	change(json);
	const mode = fs.statSync(file).mode & 0o777;
	// Whole or not at all: a reader (a UI, the daemon) never sees the file half written. (pine's home, which no agent writes.)
	const tmp = `${file}.${process.pid}.tmp`;
	fs.writeFileSync(tmp, `${JSON.stringify(json, null, 2)}\n`, { mode });
	fs.renameSync(tmp, file);
}

const fileFor = (cfg: PineConfig, agentId?: string) => (agentId ? path.join(cfg.agents[agentId].dir, "agent.json") : path.join(cfg.home, "pine.json"));

const REGISTRATION_MODES = new Set(["auto", "dcr", "cimd"]);
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

export interface McpAuthInput {
	/** "auto" clears pre-registered oauth & bearer header; "oauth" sets oauth client fields; "bearer" sets Authorization: Bearer token. */
	mode: "auto" | "oauth" | "bearer";
	clientId?: string;
	/** Plaintext secret to store in .env (undefined/empty keeps existing; null clears it). */
	clientSecret?: string | null;
	callbackPort?: number | null;
	callbackUrl?: string | null;
	scope?: string | null;
	/** Plaintext bearer token to store in .env (undefined/empty keeps existing). */
	bearerToken?: string;
}

export interface McpAuthSummary {
	mode: "auto" | "oauth" | "bearer";
	clientId?: string;
	hasClientSecret?: boolean;
	callbackPort?: number;
	callbackUrl?: string;
	scope?: string;
	hasBearerToken?: boolean;
}

function validateOAuth(oauth: McpOAuthConfig | undefined): void {
	if (oauth === undefined) return;
	if (!oauth || typeof oauth !== "object" || Array.isArray(oauth)) throw new Error("oauth must be an object");
	if (oauth.clientId !== undefined && (typeof oauth.clientId !== "string" || !oauth.clientId.trim() || /\s/.test(oauth.clientId))) {
		throw new Error("oauth.clientId must be a non-empty string without spaces");
	}
	if (oauth.clientSecret !== undefined && typeof oauth.clientSecret !== "string") throw new Error("oauth.clientSecret must be a string");
	if (oauth.callbackPort !== undefined) {
		if (!Number.isInteger(oauth.callbackPort) || oauth.callbackPort < 1 || oauth.callbackPort > 65535) {
			throw new Error("oauth.callbackPort must be an integer between 1 and 65535");
		}
	}
	if (oauth.callbackUrl !== undefined) {
		let parsed: URL;
		try {
			parsed = new URL(oauth.callbackUrl);
		} catch {
			throw new Error(`oauth.callbackUrl "${oauth.callbackUrl}" is not a valid URL`);
		}
		if (parsed.protocol !== "http:" || !LOOPBACK_HOSTS.has(parsed.hostname)) {
			throw new Error("oauth.callbackUrl must be an http loopback URL (http://127.0.0.1:... or http://localhost:...)");
		}
	}
	if (oauth.scope !== undefined && typeof oauth.scope !== "string") throw new Error("oauth.scope must be a string");
	if (oauth.clientName !== undefined && typeof oauth.clientName !== "string") throw new Error("oauth.clientName must be a string");
	if (oauth.clientRegistration !== undefined && !REGISTRATION_MODES.has(oauth.clientRegistration)) {
		throw new Error('oauth.clientRegistration must be "auto", "dcr" or "cimd"');
	}
}

export function validateServer(cfg: PineConfig, name: string, server: McpServerConfig, agentId?: string): void {
	if (agentId && !Object.hasOwn(cfg.agents, agentId)) throw new Error(`unknown agent "${agentId}"`);
	// An existing name may overlap with Object.prototype. Only replace it in its original scope.
	const target = agentId ? cfg.agents[agentId].mcp : cfg.mcp;
	if (!/^[A-Za-z0-9_-]{1,40}$/.test(name) || (Object.hasOwn(Object.prototype, name) && !Object.hasOwn(target, name))) throw new Error(`"${name}" is not a usable server name (letters, digits, - and _)`);
	if (!server.url && !server.command && !server.pine) throw new Error("an MCP server needs a url, a command, or the name of a bundled server");
	if (server.agents !== undefined) {
		if (!Array.isArray(server.agents) || server.agents.some((id) => typeof id !== "string")) throw new Error("The agents field must be a list of agent IDs.");
		if (!agentId) for (const id of server.agents) if (id !== "*" && !Object.hasOwn(cfg.agents, id)) throw new Error(`unknown agent "${id}"`);
	}
	if (server.url) {
		let url: URL;
		try {
			url = new URL(server.url);
		} catch {
			throw new Error(`"${server.url}" is not a valid URL`);
		}
		if (url.protocol !== "https:" && !(url.protocol === "http:" && LOOPBACK_HOSTS.has(url.hostname))) throw new Error("a remote MCP server must use https");
	}
	validateOAuth(server.oauth);
}

/**
 * A command line as its program and arguments. No shell reads it, so what only a shell would act
 * on is refused instead of being handed to the program as text.
 */
export function splitCommand(line: string): string[] {
	const out: string[] = [];
	let cur = "";
	let quote = "";
	let open = false;
	for (const ch of line.trim()) {
		if (quote) {
			if (ch === quote) quote = "";
			else cur += ch;
		} else if (ch === '"' || ch === "'") {
			quote = ch;
			open = true;
		} else if (/\s/.test(ch)) {
			if (cur || open) out.push(cur);
			cur = "";
			open = false;
		} else if ("|&;<>`$()".includes(ch)) throw new Error(`a server is one program with arguments. "${ch}" means something to a shell only, and no shell runs this; leave it out`);
		else cur += ch;
	}
	if (quote) throw new Error("a quote in the command is not closed");
	if (cur || open) out.push(cur);
	return out;
}

/** Only keys pine put in .env for this server, not ones the owner named. */
function serverKeys(server?: McpServerConfig): string[] {
	const keys = new Set<string>();
	const scan = (value: unknown) => {
		if (typeof value !== "string") return;
		for (const m of value.matchAll(/\$\{(PINE_MCP_[A-Z0-9_]+)\}/g)) keys.add(m[1]);
	};
	for (const value of Object.values(server?.env ?? {})) scan(value);
	for (const value of Object.values(server?.headers ?? {})) scan(value);
	scan(server?.oauth?.clientSecret);
	return [...keys];
}

/**
 * Configure authentication (automatic OAuth, pre-registered OAuth app, or static Bearer token)
 * on an existing remote MCP server. Any client secret or bearer token is stored in `.env` under
 * a managed `PINE_MCP_*` key, referenced by placeholder in JSON, and applied in memory at once.
 */
export function setServerAuth(cfg: PineConfig, name: string, auth: McpAuthInput, agentId?: string): boolean {
	if (!auth || (auth.mode !== "auto" && auth.mode !== "oauth" && auth.mode !== "bearer")) {
		throw new Error('auth.mode must be "auto", "oauth" or "bearer"');
	}
	const target = agentId ? cfg.agents[agentId]?.mcp : cfg.mcp;
	if (!target || !Object.hasOwn(target, name)) return false;
	const live = target[name];
	if (!live.url) throw new Error(`"${name}" is a local server; only remote servers take OAuth or Bearer auth`);

	const clientId = typeof auth.clientId === "string" ? auth.clientId.trim() : undefined;
	const callbackUrl = typeof auth.callbackUrl === "string" ? auth.callbackUrl.trim() : undefined;
	const scope = typeof auth.scope === "string" ? auth.scope.trim() : undefined;
	const callbackPort = auth.callbackPort === null || auth.callbackPort === undefined ? undefined : Number(auth.callbackPort);
	const rawSecret = typeof auth.clientSecret === "string" ? auth.clientSecret.trim() : undefined;
	const rawBearer = typeof auth.bearerToken === "string" ? auth.bearerToken.trim().replace(/^Bearer\s+/i, "") : undefined;

	const envUpdates: Record<string, string> = {};
	const drop = new Set<string>();
	let nextOAuthJson: McpOAuthConfig | undefined;
	let nextOAuthLive: McpOAuthConfig | undefined;
	let nextAuthHeaderJson: string | undefined;
	let nextAuthHeaderLive: string | undefined;

	if (auth.mode === "oauth") {
		const effectiveClientId = clientId ?? live.oauth?.clientId;
		if (!effectiveClientId) throw new Error("OAuth app auth requires clientId");
		const candidate: McpOAuthConfig = {
			clientId: effectiveClientId,
			...(callbackPort !== undefined ? { callbackPort } : auth.callbackPort === null ? {} : live.oauth?.callbackPort !== undefined ? { callbackPort: live.oauth.callbackPort } : {}),
			...(callbackUrl ? { callbackUrl } : auth.callbackUrl === null ? {} : live.oauth?.callbackUrl ? { callbackUrl: live.oauth.callbackUrl } : {}),
			...(scope ? { scope } : auth.scope === null ? {} : live.oauth?.scope ? { scope: live.oauth.scope } : {}),
		};
		validateOAuth(candidate);
		nextOAuthJson = { ...candidate };
		nextOAuthLive = { ...candidate };
		if (rawSecret) {
			const envKey = mcpEnvName(name, agentId, "OAUTH_CLIENT_SECRET");
			envUpdates[envKey] = rawSecret;
			nextOAuthJson.clientSecret = `\${${envKey}}`;
			nextOAuthLive.clientSecret = rawSecret;
		} else if (auth.clientSecret !== null && live.oauth?.clientSecret) {
			// Keep existing secret placeholder on disk and resolved value in memory.
			nextOAuthLive.clientSecret = live.oauth.clientSecret;
		}
	} else if (auth.mode === "bearer") {
		if (rawBearer) {
			const envKey = mcpEnvName(name, agentId, "BEARER_TOKEN");
			envUpdates[envKey] = rawBearer;
			nextAuthHeaderJson = `Bearer \${${envKey}}`;
			nextAuthHeaderLive = `Bearer ${rawBearer}`;
		} else if (live.headers?.Authorization) {
			nextAuthHeaderLive = live.headers.Authorization;
		} else {
			throw new Error("Bearer auth requires bearerToken");
		}
	}

	if (Object.keys(envUpdates).length) setEnv(cfg.home, envUpdates);
	editJson(fileFor(cfg, agentId), (json) => {
		const entry: McpServerConfig | undefined = json.mcp && Object.hasOwn(json.mcp, name) ? json.mcp[name] : undefined;
		if (!entry || typeof entry !== "object") return;
		const beforeKeys = new Set(serverKeys(entry));
		const prevSecretPlaceholder = entry.oauth?.clientSecret;
		const prevAuthHeader = entry.headers?.Authorization;
		if (auth.mode === "auto") {
			delete entry.oauth;
			if (entry.headers) {
				delete entry.headers.Authorization;
				if (!Object.keys(entry.headers).length) delete entry.headers;
			}
		} else if (auth.mode === "oauth") {
			if (nextOAuthJson) {
				if (!rawSecret && auth.clientSecret !== null && prevSecretPlaceholder) nextOAuthJson.clientSecret = prevSecretPlaceholder;
				entry.oauth = nextOAuthJson;
			}
			if (entry.headers) {
				delete entry.headers.Authorization;
				if (!Object.keys(entry.headers).length) delete entry.headers;
			}
		} else if (auth.mode === "bearer") {
			delete entry.oauth;
			const headerVal = nextAuthHeaderJson ?? prevAuthHeader;
			if (headerVal) entry.headers = { ...(entry.headers ?? {}), Authorization: headerVal };
		}
		const afterKeys = new Set(serverKeys(entry));
		for (const k of beforeKeys) if (!afterKeys.has(k)) drop.add(k);
	});
	if (drop.size) unsetEnv(cfg.home, [...drop]);

	if (auth.mode === "auto") {
		delete live.oauth;
		if (live.headers) {
			delete live.headers.Authorization;
			if (!Object.keys(live.headers).length) delete live.headers;
		}
	} else if (auth.mode === "oauth") {
		live.oauth = nextOAuthLive;
		if (live.headers) {
			delete live.headers.Authorization;
			if (!Object.keys(live.headers).length) delete live.headers;
		}
	} else if (auth.mode === "bearer") {
		delete live.oauth;
		if (nextAuthHeaderLive) live.headers = { ...(live.headers ?? {}), Authorization: nextAuthHeaderLive };
	}
	return true;
}

/**
 * Add or replace an MCP server: in pine.json for everyone, or in one agent's agent.json. The file
 * and the loaded configuration are both updated; sessions pick the server up when they next start.
 */
export function addServer(cfg: PineConfig, name: string, server: McpServerConfig, agentId?: string): void {
	validateServer(cfg, name, server, agentId);
	let drop: string[] = [];
	editJson(fileFor(cfg, agentId), (json) => {
		// Promote a conversation server in place, keeping keys the replacement still uses.
		if (agentId && json.mcp && Object.hasOwn(json.mcp, name) && json.mcp[name]?.session && !server.session) {
			const kept = new Set(serverKeys(server));
			drop = serverKeys(json.mcp[name]).filter((key) => !kept.has(key));
		}
		json.mcp = { ...json.mcp, [name]: server };
	});
	(agentId ? cfg.agents[agentId].mcp : cfg.mcp)[name] = server;
	unsetEnv(cfg.home, drop);
}

const APPROVE_MODES = new Set(["never", "tainted", "always"]);

/** Update approval / taint / allowTools flags on an existing MCP server in place, preserving all other fields and ${SECRET} refs. */
export function updateServer(cfg: PineConfig, name: string, patch: { approve?: "never" | "tainted" | "always"; taints?: boolean; allowTools?: string[] }, agentId?: string): boolean {
	if (patch.approve !== undefined && !APPROVE_MODES.has(patch.approve)) throw new Error('"approve" must be "never", "tainted" or "always"');
	let allowTools: string[] | undefined;
	if (patch.allowTools !== undefined) {
		if (!Array.isArray(patch.allowTools)) throw new Error('"allowTools" must be a list of tool names');
		allowTools = [...new Set(patch.allowTools.map((x) => String(x).trim()).filter(Boolean))];
	}
	const target = agentId ? cfg.agents[agentId]?.mcp : cfg.mcp;
	if (!target || !Object.hasOwn(target, name)) return false;
	const apply = (entry: McpServerConfig) => {
		if (patch.approve !== undefined) {
			if (patch.approve === "never") delete entry.approve;
			else entry.approve = patch.approve;
		}
		if (patch.taints !== undefined) {
			if (patch.taints) entry.taints = true;
			else delete entry.taints;
		}
		if (allowTools !== undefined) {
			if (allowTools.length) entry.allowTools = allowTools;
			else delete entry.allowTools;
		}
	};
	editJson(fileFor(cfg, agentId), (json) => {
		if (json.mcp && Object.hasOwn(json.mcp, name) && json.mcp[name] && typeof json.mcp[name] === "object") apply(json.mcp[name]);
	});
	apply(target[name]);
	return true;
}

/** The name under which a key of a server's environment is kept in .env. */
export function mcpEnvName(server: string, agentId: string | undefined, variable: string): string {
	return secretName("MCP", server, agentId, variable);
}

export function removeServer(cfg: PineConfig, name: string, agentId?: string): boolean {
	const target = agentId ? cfg.agents[agentId]?.mcp : cfg.mcp;
	if (!target || !Object.hasOwn(target, name)) return false;
	let drop: string[] = [];
	editJson(fileFor(cfg, agentId), (json) => {
		if (json.mcp && Object.hasOwn(json.mcp, name)) drop = serverKeys(json.mcp[name]);
		delete json.mcp?.[name];
		// Nothing is left behind: an empty list of servers is no entry at all.
		if (json.mcp && !Object.keys(json.mcp).length) delete json.mcp;
	});
	unsetEnv(cfg.home, drop);
	delete target[name];
	return true;
}

const SEEDED_MCP_KEY = "seeded:mcp";

/**
 * A home from before a bundled MCP server existed (such as `computer`) gets pine's bundled set
 * from `examples/home/pine.json`, once per server. A server the owner already has (under the same
 * name or the same bundled `pine` kind, even with `enabled: false`) is left untouched and marked
 * seen; a server the owner later removes stays gone because its name is already recorded in `kv`.
 */
export function seedBundledMcp(cfg: PineConfig, kv: Kv): string[] {
	const target = path.join(cfg.home, "pine.json");
	const source = path.join(PINE_ROOT, "examples", "home", "pine.json");
	if (!fs.existsSync(target) || !fs.existsSync(source)) return [];
	const example = JSON.parse(fs.readFileSync(source, "utf8"));
	const bundled = Object.entries<McpServerConfig>(example?.mcp ?? {}).filter(([, s]) => Boolean(s && typeof s === "object" && typeof s.pine === "string"));
	if (!bundled.length) return [];

	const stored = kv.get<unknown>(SEEDED_MCP_KEY);
	const seen = new Set(Array.isArray(stored) ? stored.filter((x): x is string => typeof x === "string") : []);
	const beforeSize = seen.size;
	const add: Array<[string, McpServerConfig]> = [];

	for (const [name, entry] of bundled) {
		if (seen.has(name)) continue;
		seen.add(name);
		const exists = Object.hasOwn(cfg.mcp, name) || Object.values(cfg.mcp).some((s) => s.pine === entry.pine);
		if (!exists) add.push([name, entry]);
	}

	if (add.length) {
		editJson(target, (json) => {
			json.mcp ??= {};
			for (const [name, entry] of add) {
				if (!Object.hasOwn(json.mcp, name)) json.mcp[name] = entry;
			}
		});
		let reloaded: PineConfig | undefined;
		try {
			reloaded = loadConfig(cfg.home);
		} catch {
			// keep the raw entry if this home has custom in-memory configuration
		}
		for (const [name, entry] of add) cfg.mcp[name] = reloaded?.mcp[name] ?? entry;
	}

	if (seen.size !== beforeSize || !Array.isArray(stored)) kv.set(SEEDED_MCP_KEY, [...seen]);
	return add.map(([name]) => name);
}

export interface ServerInfo {
	name: string;
	/** "global", or the id of the agent that owns it. */
	scope: string;
	/** The one conversation of that agent that has it, when it was added for a conversation alone. */
	session?: string;
	/** Agents that end up with it. */
	agents: string[];
	target: string;
	remote: boolean;
	taints: boolean;
	approve: string;
	allowTools?: string[];
	enabled: boolean;
	/** Non-secret auth summary for remote servers (never exposes tokens or client secrets). */
	auth?: McpAuthSummary;
}

function summarizeAuth(s: McpServerConfig): McpAuthSummary | undefined {
	if (!s.url) return undefined;
	if (s.headers && Object.keys(s.headers).some((k) => k.toLowerCase() === "authorization" && s.headers![k])) {
		return { mode: "bearer", hasBearerToken: true };
	}
	if (s.oauth && (s.oauth.clientId || s.oauth.clientSecret || s.oauth.callbackPort !== undefined || s.oauth.callbackUrl || s.oauth.scope)) {
		return {
			mode: "oauth",
			...(s.oauth.clientId ? { clientId: s.oauth.clientId } : {}),
			...(s.oauth.clientSecret ? { hasClientSecret: true } : {}),
			...(s.oauth.callbackPort !== undefined ? { callbackPort: s.oauth.callbackPort } : {}),
			...(s.oauth.callbackUrl ? { callbackUrl: s.oauth.callbackUrl } : {}),
			...(s.oauth.scope ? { scope: s.oauth.scope } : {}),
		};
	}
	return { mode: "auto" };
}

export function listServers(cfg: PineConfig): ServerInfo[] {
	const describe = (s: McpServerConfig) => s.url ?? (s.pine ? `bundled: ${s.pine}` : [s.command, ...(s.args ?? [])].join(" "));
	const out: ServerInfo[] = [];
	for (const [name, s] of Object.entries(cfg.mcp)) {
		const agents = Object.values(cfg.agents).filter((a) => {
			if (Object.hasOwn(a.mcp, name)) return false;
			const scope = s.agents ?? ["*"];
			return a.globalMcp === true ? scope.includes("*") || scope.includes(a.id) : Array.isArray(a.globalMcp) && a.globalMcp.includes(name);
		});
		const auth = summarizeAuth(s);
		out.push({ name, scope: "global", agents: agents.map((a) => a.id), target: describe(s), remote: Boolean(s.url), taints: mcpTaints(s), approve: s.approve ?? "never", ...(s.allowTools?.length ? { allowTools: s.allowTools } : {}), enabled: s.enabled !== false, ...(auth ? { auth } : {}) });
	}
	for (const a of Object.values(cfg.agents)) for (const [name, s] of Object.entries(a.mcp)) {
		const auth = summarizeAuth(s);
		out.push({ name, scope: a.id, ...(s.session ? { session: s.session } : {}), agents: [a.id], target: describe(s), remote: Boolean(s.url), taints: mcpTaints(s), approve: s.approve ?? "never", ...(s.allowTools?.length ? { allowTools: s.allowTools } : {}), enabled: s.enabled !== false, ...(auth ? { auth } : {}) });
	}
	return out;
}

export function findServer(cfg: PineConfig, name: string, agentId?: string): McpServerConfig | undefined {
	const inScope = (servers?: Record<string, McpServerConfig>) => servers && Object.hasOwn(servers, name) ? servers[name] : undefined;
	if (agentId) return inScope(cfg.agents[agentId]?.mcp);
	return inScope(cfg.mcp) ?? Object.values(cfg.agents).find((a) => Object.hasOwn(a.mcp, name))?.mcp[name];
}

let piMcpQueue: Promise<unknown> = Promise.resolve();

/** Remove any stale temporary `data/pi/mcp.json` left behind by an unclean daemon exit. */
export function cleanStalePiMcp(dataDir: string): void {
	fs.rmSync(path.join(dataDir, "pi", "mcp.json"), { force: true });
}

/** Default maximum time an interactive browser OAuth sign-in waits for a loopback callback before cancelling cleanly. */
export const MCP_LOGIN_TIMEOUT_MS = 3 * 60_000;

/**
 * Run pi's own `mcp` command (list, login, logout) for the given servers. pi keeps OAuth tokens per
 * server name and URL in its agent folder; pine points that folder at data/pi, which is where the
 * daemon's sessions look too. The servers are written to a temporary mcp.json there, because the
 * command only knows that file. The daemon's sessions never read that file (see createMcpExtension
 * in agents.ts), so it cannot hand a server to an agent that is not meant to have it.
 */
export function piMcp(
	cfg: PineConfig,
	servers: Record<string, McpServerConfig>,
	args: string[],
	opts: { capture?: boolean; onOutput?: (text: string) => void; signal?: AbortSignal; timeoutMs?: number } = {},
): Promise<{ code: number; out: string }> {
	if (opts.signal?.aborted) return Promise.resolve({ code: 1, out: "cancelled" });
	const run = (): Promise<{ code: number; out: string }> => {
		if (opts.signal?.aborted) return Promise.resolve({ code: 1, out: "cancelled" });
		const dir = path.join(cfg.dataDir, "pi");
		fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
		const file = path.join(dir, "mcp.json");
		const mcpServers = Object.fromEntries(Object.entries(servers).map(([name, s]) => [name, toPiMcp(name, s)]));
		const cli = path.join(path.dirname(fileURLToPath(import.meta.resolve("@earendil-works/pi-coding-agent"))), "bundle", "cli.js");
		return new Promise<{ code: number; out: string }>((resolve) => {
			fs.writeFileSync(file, JSON.stringify({ mcpServers }, null, 2), { mode: 0o600 });
			const child = spawn(process.execPath, [cli, "mcp", ...args], {
				cwd: dir,
				env: { ...process.env, PI_CODING_AGENT_DIR: dir, PI_SKIP_VERSION_CHECK: "1", PI_TELEMETRY: "0" },
				stdio: opts.capture ? ["ignore", "pipe", "pipe"] : "inherit",
			});
			let out = "";
			let settled = false;
			let timedOut = false;
			let killTimer: NodeJS.Timeout | undefined;
			let timeoutTimer: NodeJS.Timeout | undefined;
			const cleanup = () => {
				if (killTimer) clearTimeout(killTimer);
				if (timeoutTimer) clearTimeout(timeoutTimer);
				opts.signal?.removeEventListener("abort", onAbort);
			};
			const finish = (code: number, text: string) => {
				if (settled) return;
				settled = true;
				cleanup();
				resolve({ code, out: text });
			};
			const stopChild = (reason: string) => {
				if (settled) return;
				try {
					child.kill("SIGTERM");
				} catch {
					// already exited
				}
				killTimer = setTimeout(() => {
					try {
						child.kill("SIGKILL");
					} catch {
						// already exited
					}
					finish(1, out || reason);
				}, 1500);
				killTimer.unref();
			};
			const onAbort = () => stopChild("cancelled");
			opts.signal?.addEventListener("abort", onAbort, { once: true });
			if (opts.timeoutMs && opts.timeoutMs > 0) {
				timeoutTimer = setTimeout(() => {
					timedOut = true;
					stopChild("Sign-in timed out waiting for the browser callback.");
				}, opts.timeoutMs);
				timeoutTimer.unref();
			}
			const take = (text: string) => {
				out += text;
				opts.onOutput?.(text);
			};
			child.stdout?.setEncoding("utf8").on("data", take);
			child.stderr?.setEncoding("utf8").on("data", take);
			child.on("error", (e) => finish(1, out + e.message));
			child.on("close", (code) =>
				finish(
					code ?? 1,
					timedOut ? `${out ? `${out.trim()}\n` : ""}Sign-in timed out waiting for the browser callback.` : out || (opts.signal?.aborted ? "cancelled" : ""),
				),
			);
		}).finally(() => fs.rmSync(file, { force: true }));
	};
	const queued = piMcpQueue.then(run);
	piMcpQueue = queued.then(() => {}, () => {});
	if (!opts.signal) return queued;
	return new Promise<{ code: number; out: string }>((resolve) => {
		const onAbort = () => resolve({ code: 1, out: "cancelled" });
		if (opts.signal!.aborted) return onAbort();
		opts.signal!.addEventListener("abort", onAbort, { once: true });
		queued.then((res) => {
			opts.signal?.removeEventListener("abort", onAbort);
			resolve(res);
		});
	});
}

/** Connection state of every configured server, as pi reports it ("connected", "needs sign-in", an error). */
export async function serverStates(cfg: PineConfig): Promise<Record<string, string>> {
	const all: Record<string, McpServerConfig> = Object.create(null);
	for (const a of Object.values(cfg.agents)) Object.assign(all, a.mcp);
	Object.assign(all, cfg.mcp);
	const enabled = Object.fromEntries(Object.entries(all).filter(([, s]) => s.enabled !== false));
	if (!Object.keys(enabled).length) return {};
	const { out } = await piMcp(cfg, enabled, ["list"], { capture: true });
	const states: Record<string, string> = Object.create(null);
	for (const line of out.split("\n")) {
		const m = line.match(/^([A-Za-z0-9_-]+): (.+?)(?: \([^)]*\))?$/);
		if (m && Object.hasOwn(enabled, m[1])) states[m[1]] = m[2];
	}
	return states;
}
