// Passive worktree/repo nudge detection for Agent workspace conversations.
// Pure filesystem inspection (no git subprocesses) so every tool completion check is sub-millisecond
// and read-only commands / normal chat never trigger a nudge.
import fs from "node:fs";
import path from "node:path";
import { isInside, realish } from "./security.ts";
import { expandHome } from "./util.ts";

/** One detected git worktree or repository candidate for an unattached conversation. */
export interface WorktreeNudgeCandidate {
	kind: "worktree" | "repo";
	/** Canonical path to the linked worktree (kind="worktree") or git repo root (kind="repo"). */
	path: string;
	/** Canonical path to the main repository checkout (same as `path` for kind="repo"). */
	repo: string;
	/** Short display label (repo directory name, or owner/repo slug once known). */
	label: string;
	/** Checked-out branch name when `kind === "worktree"`. */
	branch?: string;
	/** Pull request associated with this branch when already known from GitHub cache. */
	pr?: { number: number; state: "open" | "draft" | "merged" | "closed" };
	/** Epoch ms when this candidate was last modified in the conversation. */
	at: number;
}

/** Nudge state attached to an unattached Agent workspace conversation. */
export interface WorktreeNudge {
	candidates: WorktreeNudgeCandidate[];
}

const MAX_CANDIDATES = 5;

/**
 * Walk upward from `startDir` looking for `.git`.
 * Returns `{ top, linked: true }` when `.git` is a regular file (a linked git worktree)
 * or `{ top, linked: false }` when `.git` is a directory (main repository checkout).
 */
export function findGitTop(startDir: string): { top: string; linked: boolean } | undefined {
	try {
		let cur = realish(startDir);
		while (true) {
			const dotGit = path.join(cur, ".git");
			try {
				const st = fs.lstatSync(dotGit);
				if (st.isFile()) return { top: cur, linked: true };
				if (st.isDirectory()) return { top: cur, linked: false };
			} catch {}
			const up = path.dirname(cur);
			if (up === cur) return undefined;
			cur = up;
		}
	} catch {
		return undefined;
	}
}

/**
 * Read a linked git worktree's main repository root and checked-out branch directly from its
 * `.git` pointer file without spawning git.
 */
export function readLinkedWorktreeFast(top: string): { path: string; repo: string; branch?: string } | undefined {
	try {
		const raw = fs.readFileSync(path.join(top, ".git"), "utf8").trim();
		const m = /^gitdir:\s*(.+)$/m.exec(raw);
		if (!m) return undefined;
		const gitDir = realish(path.resolve(top, m[1].trim()));
		const commonRaw = fs.readFileSync(path.join(gitDir, "commondir"), "utf8").trim();
		if (!commonRaw) return undefined;
		const common = realish(path.resolve(gitDir, commonRaw));
		if (path.basename(common) !== ".git") return undefined;
		const repo = realish(path.dirname(common));
		const worktreePath = realish(top);
		if (repo === worktreePath) return undefined;
		let branch: string | undefined;
		try {
			const head = fs.readFileSync(path.join(gitDir, "HEAD"), "utf8").trim();
			const bm = /^ref:\s*refs\/heads\/(.+)$/.exec(head);
			if (bm) branch = bm[1].trim();
		} catch {}
		return { path: worktreePath, repo, ...(branch ? { branch } : {}) };
	} catch {
		return undefined;
	}
}

/**
 * Inspect `targetPath` on disk and return a nudge candidate if it lies inside a git repo or linked
 * worktree outside `skipRoots` (such as the agent's own workspace or pine home).
 */
export function detectTargetAt(
	targetPath: string,
	skipRoots: string[],
	now = Date.now(),
): WorktreeNudgeCandidate | undefined {
	try {
		const resolved = realish(path.resolve(expandHome(targetPath)));
		if (skipRoots.some((root) => root && isInside(realish(root), resolved))) return undefined;
		let start = resolved;
		try {
			if (!fs.statSync(resolved).isDirectory()) start = path.dirname(resolved);
		} catch {
			start = path.dirname(resolved);
		}
		const found = findGitTop(start);
		if (!found) return undefined;
		if (skipRoots.some((root) => root && isInside(realish(root), found.top))) return undefined;
		if (found.linked) {
			const wt = readLinkedWorktreeFast(found.top);
			if (!wt || !wt.branch) return undefined;
			return {
				kind: "worktree",
				path: wt.path,
				repo: wt.repo,
				label: path.basename(wt.repo),
				branch: wt.branch,
				at: now,
			};
		}
		return {
			kind: "repo",
			path: found.top,
			repo: found.top,
			label: path.basename(found.top),
			at: now,
		};
	} catch {
		return undefined;
	}
}

/** Strip surrounding single or double quotes from a shell token. */
function unquote(tok: string): string {
	const t = tok.trim();
	if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) return t.slice(1, -1);
	return t;
}

/** Split a simple shell segment into whitespace-delimited tokens respecting single/double quotes. */
function splitShellTokens(segment: string): string[] {
	const out: string[] = [];
	let cur = "";
	let quote: "'" | '"' | undefined;
	for (let i = 0; i < segment.length; i++) {
		const ch = segment[i];
		if (quote) {
			if (ch === quote) quote = undefined;
			else if (ch === "\\" && quote === '"' && i + 1 < segment.length) cur += segment[++i];
			else cur += ch;
		} else if (ch === "'" || ch === '"') {
			quote = ch;
		} else if (/\s/.test(ch)) {
			if (cur) (out.push(cur), (cur = ""));
		} else if (ch === "\\" && i + 1 < segment.length) {
			cur += segment[++i];
		} else {
			cur += ch;
		}
	}
	if (cur) out.push(cur);
	return out;
}

const GIT_MUTATION_RE = /\bgit\b[\s\S]*?\b(?:worktree\s+add|commit|push|merge|rebase|cherry-pick|am|apply|checkout\s+-[bB]|switch\s+-[cC])\b/;
const GH_PR_MUTATION_RE = /\bgh\s+pr\s+(?:create|merge|edit|ready|reopen|close)\b/;

/**
 * Extract existing directory paths referenced by a mutating git or `gh pr` bash command.
 * Returns an empty array for read-only commands (`git status`, `git log`, `gh pr list`, etc.)
 * and for any shell command that does not touch git worktrees, commits, or PRs.
 */
export function extractBashWritePaths(command: string, cwd: string): string[] {
	if (!GIT_MUTATION_RE.test(command) && !GH_PR_MUTATION_RE.test(command)) return [];
	const rawPaths: string[] = [];
	let currentDir = cwd;
	const segments = command.split(/\s*(?:&&|\|\||;|\n)\s*/);
	for (const seg of segments) {
		const toks = splitShellTokens(seg.trim());
		if (!toks.length) continue;

		// Track `cd <dir>` across chained segments.
		if (toks[0] === "cd" && toks[1] && !toks[1].startsWith("-")) {
			const next = unquote(toks[1]);
			if (!next.includes("$")) currentDir = path.resolve(currentDir, expandHome(next));
			continue;
		}

		// `git [-C <dir>] worktree add [opts...] <path> [<commit-ish>]`
		const gitIdx = toks.indexOf("git");
		if (gitIdx >= 0) {
			let repoDir = currentDir;
			let i = gitIdx + 1;
			while (i < toks.length && toks[i].startsWith("-")) {
				if (toks[i] === "-C" && i + 1 < toks.length) {
					const d = unquote(toks[i + 1]);
					if (!d.includes("$")) repoDir = path.resolve(currentDir, expandHome(d));
					i += 2;
				} else if (toks[i] === "-c" && i + 1 < toks.length) {
					i += 2;
				} else {
					i += 1;
				}
			}
			const sub = toks[i];
			if (sub === "worktree" && toks[i + 1] === "add") {
				let j = i + 2;
				while (j < toks.length && toks[j].startsWith("-")) {
					if (toks[j] === "-b" || toks[j] === "-B" || toks[j] === "--reason" || toks[j] === "--orphan") j += 2;
					else j += 1;
				}
				if (j < toks.length) {
					const wtTok = unquote(toks[j]);
					if (wtTok && !wtTok.includes("$")) rawPaths.push(path.resolve(repoDir, expandHome(wtTok)));
				}
				continue;
			}
			if (sub && ["commit", "push", "merge", "rebase", "cherry-pick", "am", "apply"].includes(sub)) {
				rawPaths.push(repoDir);
				continue;
			}
			if ((sub === "checkout" && toks.slice(i + 1).some((t) => t === "-b" || t === "-B")) || (sub === "switch" && toks.slice(i + 1).some((t) => t === "-c" || t === "-C"))) {
				rawPaths.push(repoDir);
				continue;
			}
		}

		// `gh pr create|merge|...` inside a `cd <worktree>` segment.
		const ghIdx = toks.indexOf("gh");
		if (ghIdx >= 0 && toks[ghIdx + 1] === "pr" && ["create", "merge", "edit", "ready", "reopen", "close"].includes(toks[ghIdx + 2] ?? "")) {
			rawPaths.push(currentDir);
		}
	}

	const seen = new Set<string>();
	const out: string[] = [];
	for (const p of rawPaths) {
		try {
			if (!fs.existsSync(p)) continue;
			const canon = realish(p);
			if (seen.has(canon)) continue;
			seen.add(canon);
			out.push(canon);
		} catch {}
	}
	return out;
}

/**
 * Merge a newly observed candidate into a conversation's nudge list:
 * - Deduplicates by canonical path (refreshing timestamp/branch/label).
 * - A linked worktree for a repo supersedes a plain `repo` entry for the same repo.
 * - Sorts linked worktrees first, then most recently touched, capped at `MAX_CANDIDATES`.
 */
export function mergeCandidate(
	existing: WorktreeNudgeCandidate[],
	next: WorktreeNudgeCandidate,
): WorktreeNudgeCandidate[] {
	const nextPath = realish(next.path);
	const nextRepo = realish(next.repo);
	const filtered = existing.filter((c) => {
		const cp = realish(c.path);
		if (cp === nextPath) return false;
		// A concrete worktree in the same repo replaces a generic repo-only nudge.
		if (next.kind === "worktree" && c.kind === "repo" && realish(c.repo) === nextRepo) return false;
		return true;
	});
	// If we already have a concrete worktree in this repo, ignore a downgrade to plain repo.
	if (next.kind === "repo" && filtered.some((c) => c.kind === "worktree" && realish(c.repo) === nextRepo)) {
		return filtered;
	}
	const merged = [...filtered, { ...next, path: nextPath, repo: nextRepo }];
	merged.sort((a, b) => {
		if (a.kind !== b.kind) return a.kind === "worktree" ? -1 : 1;
		return b.at - a.at;
	});
	return merged.slice(0, MAX_CANDIDATES);
}
