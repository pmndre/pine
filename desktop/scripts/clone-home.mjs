// Clones an existing pine home into a temporary directory so a checkout's Electron app and daemon
// can be tried against real data without touching the live ~/.pine or stopping its daemon.
//   npm run desktop:clone                      (clones ~/.pine or $PINE_HOME)
//   npm run desktop -- --clone /path/to/home   (clones another home)
//   npm run dev -- --clone                     (the same, with Vite reload)
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const expandHome = (p) => (p === "~" ? os.homedir() : /^~[/\\]/.test(p) ? path.join(os.homedir(), p.slice(2)) : p);

/** Extracts `--clone [dir]` / `--clone=<dir>` from script arguments, leaving everything else for Electron. */
export function parseCloneArgs(argv, env = process.env) {
	let cloneFrom;
	const rest = [];
	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i];
		if (arg === "--clone") {
			const next = argv[i + 1];
			if (next && !next.startsWith("-")) {
				cloneFrom = next;
				i++;
			} else {
				cloneFrom = env.PINE_HOME || path.join(os.homedir(), ".pine");
			}
		} else if (arg.startsWith("--clone=")) {
			const value = arg.slice("--clone=".length);
			cloneFrom = value || env.PINE_HOME || path.join(os.homedir(), ".pine");
		} else {
			rest.push(arg);
		}
	}
	return { cloneFrom: cloneFrom ? path.resolve(expandHome(cloneFrom)) : undefined, rest };
}

/** Copies `source` into `target`, using copy-on-write clones on macOS APFS and Linux reflinks when supported. */
export function copyTree(source, target, platform = process.platform) {
	if (platform === "darwin" || platform === "linux") {
		const [cmd, args] = platform === "darwin" ? ["/bin/cp", ["-c", "-R", source, target]] : ["cp", ["--reflink=auto", "-a", source, target]];
		try {
			execFileSync(cmd, args, { stdio: "ignore" });
			return;
		} catch {
			// Cross-volume or non-CoW filesystem: remove any partial copy and fall back to Node's recursive copy.
			fs.rmSync(target, { recursive: true, force: true });
		}
	}
	fs.cpSync(source, target, { recursive: true, verbatimSymlinks: true });
}

function editJson(file, update) {
	if (!fs.existsSync(file)) return;
	const raw = JSON.parse(fs.readFileSync(file, "utf8"));
	update(raw);
	fs.writeFileSync(file, `${JSON.stringify(raw, null, 2)}\n`);
}

/**
 * Neutralizes a cloned pine home so it always starts its own daemon on a free port without
 * duplicating live event sources, subscriptions, schedules, routes, or control tokens.
 */
export function sanitizeClonedHome(home) {
	let dataDir = path.join(home, "data");
	editJson(path.join(home, "pine.json"), (cfg) => {
		const host = cfg.http && typeof cfg.http === "object" && typeof cfg.http.host === "string" ? cfg.http.host : "127.0.0.1";
		cfg.http = { host, port: 0, hooks: {} };
		cfg.sources = {};
		cfg.subscribe = [];
		cfg.schedules = [];
		cfg.routes = [];
		if (typeof cfg.dataDir === "string") {
			if (path.isAbsolute(cfg.dataDir)) delete cfg.dataDir;
			else dataDir = path.resolve(home, cfg.dataDir);
		}
	});

	const agentsDir = path.join(home, "agents");
	if (fs.existsSync(agentsDir)) {
		for (const entry of fs.readdirSync(agentsDir, { withFileTypes: true })) {
			if (!entry.isDirectory()) continue;
			editJson(path.join(agentsDir, entry.name, "agent.json"), (agent) => {
				agent.sources = {};
				agent.subscribe = [];
				agent.schedules = [];
			});
		}
	}

	// Fresh token for the cloned daemon, and drop stale SQLite -shm indexes (rebuilt from -wal on open).
	if (fs.existsSync(dataDir)) {
		fs.rmSync(path.join(dataDir, "http-token"), { force: true });
		for (const entry of fs.readdirSync(dataDir)) {
			if (entry.endsWith(".db-shm")) fs.rmSync(path.join(dataDir, entry), { force: true });
		}
	}
}

/** Clones `sourceDir` into a temp folder with its own Electron userData dir, returning env vars and a cleanup callback. */
export function prepareClonedHome(sourceDir, { tmpDir = os.tmpdir(), platform = process.platform } = {}) {
	if (!fs.existsSync(path.join(sourceDir, "pine.json"))) {
		throw new Error(`No pine home at ${sourceDir} (missing pine.json). Pass --clone <dir> to clone another home.`);
	}
	const dir = fs.mkdtempSync(path.join(tmpDir, "pine-clone-"));
	const home = path.join(dir, "home");
	const data = path.join(dir, "data");
	try {
		copyTree(sourceDir, home, platform);
		sanitizeClonedHome(home);
	} catch (err) {
		fs.rmSync(dir, { recursive: true, force: true });
		throw err;
	}
	let cleaned = false;
	const cleanup = () => {
		if (cleaned) return;
		cleaned = true;
		fs.rmSync(dir, { recursive: true, force: true });
	};
	return {
		source: sourceDir,
		dir,
		home,
		data,
		env: { PINE_HOME: home, PINE_DESKTOP_DATA: data },
		cleanup,
	};
}
