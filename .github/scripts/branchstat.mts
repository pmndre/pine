// Computes and posts/updates sticky `branchstat` PR comments, with stacked-PR support:
// - Always runs from the trusted default branch (skills-lock.json + branchstat.json).
// - Measures each PR against its immediate base branch, and for stacked PRs (whose base
//   is another open PR in this repo) appends a collapsible cumulative diff vs stack root.
// - Refreshes open stacked child/descendant PRs when a parent PR is updated or retargeted,
//   skipping already-current comments and aborting if a child moved to a newer commit.

import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const MARKER = "<!-- pine-branchstat -->";
const META_PREFIX = "<!-- pine-branchstat-meta ";
const TITLE = "## Branch size — net diff by bucket";
const MAX_CHILD_REFRESHES = 10;

export interface OpenPr {
	number: number;
	baseRef: string;
	baseSha: string;
	headRef: string;
	headSha: string;
	sameRepo: boolean;
}

export interface StackContext {
	ancestors: OpenPr[];
	rootBase: string;
	isStacked: boolean;
}

export interface CommentMeta {
	baseSha: string;
	headSha: string;
	rootBase: string;
	rootSha: string;
	chain: string;
}

export function resolveStack(
	prNumber: number,
	baseRef: string,
	openPrs: readonly OpenPr[],
	defaultBranch: string,
): StackContext {
	const byHead = new Map<string, OpenPr>();
	for (const pr of openPrs) {
		if (!pr.sameRepo) continue;
		const prev = byHead.get(pr.headRef);
		if (!prev) {
			byHead.set(pr.headRef, pr);
			continue;
		}
		// Deterministic tie-break if two open PRs share a head branch: prefer the one targeting defaultBranch, then lowest PR number.
		const prevDefault = prev.baseRef === defaultBranch;
		const curDefault = pr.baseRef === defaultBranch;
		if ((!prevDefault && curDefault) || (prevDefault === curDefault && pr.number < prev.number)) {
			byHead.set(pr.headRef, pr);
		}
	}

	const ancestors: OpenPr[] = [];
	const visitedPrs = new Set<number>([prNumber]);
	const visitedRefs = new Set<string>();
	let curBase = baseRef;

	while (curBase !== defaultBranch && !visitedRefs.has(curBase)) {
		visitedRefs.add(curBase);
		const parent = byHead.get(curBase);
		if (!parent || visitedPrs.has(parent.number)) break;
		visitedPrs.add(parent.number);
		ancestors.unshift(parent);
		curBase = parent.baseRef;
	}

	return {
		ancestors,
		rootBase: curBase,
		isStacked: ancestors.length > 0 && curBase !== baseRef,
	};
}

export function findChildPrs(
	prNumber: number,
	headRef: string,
	sameRepo: boolean,
	openPrs: readonly OpenPr[],
	transitive: boolean,
): OpenPr[] {
	if (!sameRepo) return [];
	const result: OpenPr[] = [];
	const seen = new Set<number>([prNumber]);
	const queue: string[] = [headRef];
	const queuedRefs = new Set<string>([headRef]);

	while (queue.length > 0 && result.length < MAX_CHILD_REFRESHES) {
		const targetBase = queue.shift()!;
		const children = openPrs
			.filter((pr) => !seen.has(pr.number) && pr.baseRef === targetBase)
			.sort((a, b) => a.number - b.number);
		for (const child of children) {
			if (result.length >= MAX_CHILD_REFRESHES) break;
			seen.add(child.number);
			result.push(child);
			if (transitive && child.sameRepo && !queuedRefs.has(child.headRef)) {
				queuedRefs.add(child.headRef);
				queue.push(child.headRef);
			}
		}
	}

	return result;
}

export function escapeHtml(value: string): string {
	return value
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;");
}

export function formatMeta(meta: CommentMeta): string {
	const safeRoot = meta.rootBase.replaceAll("-->", "").replace(/\s+/g, "_");
	return `${META_PREFIX}base=${meta.baseSha} head=${meta.headSha} root=${safeRoot}@${meta.rootSha} chain=${meta.chain} -->`;
}

function splitBranchstatMd(raw: string): {
	heading: string;
	headline: string | null;
	body: string;
	disclaimer: string | null;
	footer: string | null;
} {
	const trimmed = raw.trim();
	const footerIdx = trimmed.indexOf("\n---\n");
	const mainPart = footerIdx >= 0 ? trimmed.slice(0, footerIdx).trim() : trimmed;
	const footer = footerIdx >= 0 ? trimmed.slice(footerIdx + 1).trim() : null;

	const lines = mainPart.split("\n");
	let heading = TITLE;
	let start = 0;
	if (lines[0]?.startsWith("## ")) {
		heading = lines[0];
		start = 1;
		while (start < lines.length && lines[start] === "") start++;
	}

	let end = lines.length;
	let disclaimer: string | null = null;
	if (end > start && lines[end - 1].startsWith("<sub>The total above is the whole diff")) {
		disclaimer = lines[end - 1];
		end--;
		while (end > start && lines[end - 1] === "") end--;
	}

	const bodyLines = lines.slice(start, end);
	let headline: string | null = null;
	if (bodyLines[0]?.startsWith("**")) {
		headline = bodyLines[0];
	}

	return {
		heading,
		headline,
		body: bodyLines.join("\n"),
		disclaimer,
		footer,
	};
}

export function assembleComment(
	sliceMd: string,
	cumulativeMd: string | null,
	prNumber: number,
	stack: StackContext,
	metaLine: string,
): string {
	const header = `${MARKER}\n${metaLine}\n`;
	if (!stack.isStacked || !cumulativeMd) {
		return `${header}${sliceMd.trimEnd()}\n`;
	}

	const slice = splitBranchstatMd(sliceMd);
	const cum = splitBranchstatMd(cumulativeMd);

	const breadcrumb = `Stacked on \`${stack.rootBase}\` → ${stack.ancestors.map((p) => `#${p.number}`).join(" → ")} → **#${prNumber}**`;

	// Strip markdown bold markers from the cumulative headline so it sits cleanly inside <summary>.
	const plainHeadline = cum.headline ? cum.headline.replaceAll("**", "") : null;
	const summaryTitle = plainHeadline
		? `Cumulative stack vs <code>origin/${escapeHtml(stack.rootBase)}</code> — ${escapeHtml(plainHeadline)}`
		: `Cumulative stack vs <code>origin/${escapeHtml(stack.rootBase)}</code>`;

	const cumBodyLines = cum.body.split("\n");
	const cumContent = cum.headline
		? cumBodyLines.slice(1).join("\n").trimStart()
		: cum.body;

	const cumulativeBlock = [
		`<details><summary>${summaryTitle}</summary>`,
		"",
		cumContent,
		"",
		`<sub>Reproduce locally with \`/branchstat origin/${stack.rootBase}\`.</sub>`,
		"",
		"</details>",
	].join("\n");

	const sections = [slice.heading, breadcrumb, slice.body, cumulativeBlock];
	if (slice.disclaimer) sections.push(slice.disclaimer);
	if (slice.footer) sections.push(slice.footer);

	return `${header}${sections.join("\n\n")}\n`;
}

function assertSafeRef(ref: string): void {
	if (
		!ref ||
		ref.startsWith("-") ||
		ref.includes("..") ||
		ref.includes("@{") ||
		/[\s\x00-\x1f\x7f~^:?*[\\]/.test(ref)
	) {
		throw new Error(`Unsafe git ref: ${JSON.stringify(ref)}`);
	}
}

function run(cmd: string, args: string[], env?: NodeJS.ProcessEnv): string {
	return execFileSync(cmd, args, {
		encoding: "utf8",
		env: env ?? process.env,
		maxBuffer: 32 * 1024 * 1024,
		stdio: ["ignore", "pipe", "pipe"],
	});
}

function git(args: string[]): string {
	return run("git", ["-c", "core.hooksPath=/dev/null", ...args]);
}

function fetchBranch(ref: string, defaultBranch: string): string | null {
	assertSafeRef(ref);
	if (ref === defaultBranch) {
		try {
			return git(["rev-parse", "--verify", "--quiet", `refs/remotes/origin/${ref}`]).trim();
		} catch {
			// Fall through to fetch.
		}
	}
	try {
		git(["fetch", "--no-tags", "origin", "--", `+refs/heads/${ref}:refs/remotes/origin/${ref}`]);
		return git(["rev-parse", "--verify", `refs/remotes/origin/${ref}`]).trim();
	} catch {
		return null;
	}
}

function fetchPrHead(prNumber: number): { fullSha: string; shortSha: string } {
	const localRef = `refs/branchstat-pr/${prNumber}`;
	git(["fetch", "--no-tags", "origin", "--", `+refs/pull/${prNumber}/head:${localRef}`]);
	const fullSha = git(["rev-parse", localRef]).trim();
	const shortSha = git(["rev-parse", "--short", localRef]).trim();
	return { fullSha, shortSha };
}

function runBranchstat(scriptPath: string, shortSha: string, baseRef: string): string {
	assertSafeRef(baseRef);
	return run("bash", [scriptPath, "--md", "--of", shortSha, `origin/${baseRef}`], {
		...process.env,
		BRANCHSTAT_REPRO: "/branchstat",
	});
}

async function downloadWithRetry(url: string, destPath: string): Promise<void> {
	const maxAttempts = 5;
	let lastError: unknown;
	for (let attempt = 1; attempt <= maxAttempts; attempt++) {
		try {
			const res = await fetch(url);
			if (res.ok) {
				writeFileSync(destPath, await res.text(), "utf8");
				return;
			}
			const retryable = res.status === 429 || res.status >= 500;
			lastError = new Error(`HTTP ${res.status} fetching ${url}`);
			if (!retryable) throw lastError;
		} catch (err) {
			lastError = err;
			if (err instanceof Error && /^HTTP 4(?!29)/.test(err.message)) throw err;
		}
		if (attempt < maxAttempts) {
			const delayMs = 1000 * 2 ** (attempt - 1);
			console.error(`Retry ${attempt}/${maxAttempts - 1} for ${url} after ${delayMs}ms (${lastError})`);
			await new Promise((r) => setTimeout(r, delayMs));
		}
	}
	throw lastError;
}

interface RawGhPr {
	number: number;
	state?: string;
	base?: { ref?: string; sha?: string };
	head?: { ref?: string; sha?: string; repo?: { full_name?: string } | null };
}

function toOpenPr(raw: RawGhPr, repo: string): OpenPr | null {
	if (!raw || typeof raw.number !== "number" || !raw.base?.ref || !raw.head?.ref) return null;
	return {
		number: raw.number,
		baseRef: raw.base.ref,
		baseSha: raw.base.sha ?? "",
		headRef: raw.head.ref,
		headSha: raw.head.sha ?? "",
		sameRepo: raw.head.repo?.full_name === repo,
	};
}

function listOpenPrs(repo: string): OpenPr[] {
	const raw = run("gh", ["api", "--paginate", "--slurp", `repos/${repo}/pulls?state=open&per_page=100`]);
	const pages = JSON.parse(raw) as RawGhPr[][];
	const prs: OpenPr[] = [];
	for (const page of pages) {
		if (!Array.isArray(page)) continue;
		for (const item of page) {
			const pr = toOpenPr(item, repo);
			if (pr) prs.push(pr);
		}
	}
	return prs;
}

function getLivePr(repo: string, prNumber: number): (OpenPr & { state: string }) | null {
	const raw = JSON.parse(run("gh", ["api", `repos/${repo}/pulls/${prNumber}`])) as RawGhPr;
	const pr = toOpenPr(raw, repo);
	if (!pr) return null;
	return { ...pr, state: raw.state ?? "open" };
}

function findStickyComment(repo: string, prNumber: number): { id: number; body: string } | null {
	const raw = run("gh", ["api", "--paginate", "--slurp", `repos/${repo}/issues/${prNumber}/comments?per_page=100`]);
	const pages = JSON.parse(raw) as Array<Array<{ id: number; body?: string; user?: { login?: string } }>>;
	for (const page of pages) {
		if (!Array.isArray(page)) continue;
		for (const c of page) {
			if (c.user?.login === "github-actions[bot]" && typeof c.body === "string" && c.body.startsWith(MARKER)) {
				return { id: c.id, body: c.body };
			}
		}
	}
	return null;
}

function upsertStickyComment(
	repo: string,
	prNumber: number,
	existingId: number | null,
	body: string,
	tmpDir: string,
): void {
	const bodyFile = join(tmpDir, `comment-${prNumber}.md`);
	writeFileSync(bodyFile, body, "utf8");
	if (existingId !== null) {
		run("gh", ["api", "--method", "PATCH", `repos/${repo}/issues/comments/${existingId}`, "-F", `body=@${bodyFile}`]);
	} else {
		run("gh", ["api", "--method", "POST", `repos/${repo}/issues/${prNumber}/comments`, "-F", `body=@${bodyFile}`]);
	}
}

function processPr(options: {
	repo: string;
	prNumber: number;
	baseRef: string;
	defaultBranch: string;
	openPrs: readonly OpenPr[];
	scriptPath: string;
	tmpDir: string;
	isChildRefresh: boolean;
}): void {
	const { repo, prNumber, defaultBranch, openPrs, scriptPath, tmpDir, isChildRefresh } = options;
	let baseRef = options.baseRef;

	const existing = findStickyComment(repo, prNumber);
	// Child refreshes only update an existing sticky comment so concurrent `opened` runs never double-POST.
	if (isChildRefresh && !existing) {
		console.log(`Skipping child PR #${prNumber}: no existing branchstat comment yet.`);
		return;
	}

	let baseSha = fetchBranch(baseRef, defaultBranch);
	if (!baseSha) {
		const live = getLivePr(repo, prNumber);
		if (!live || live.state !== "open") {
			console.log(`Skipping PR #${prNumber}: base branch ${baseRef} is gone and PR is not open.`);
			return;
		}
		if (live.baseRef !== baseRef) {
			baseRef = live.baseRef;
			baseSha = fetchBranch(baseRef, defaultBranch);
		}
		if (!baseSha) {
			console.log(`Skipping PR #${prNumber}: base branch ${baseRef} could not be fetched.`);
			return;
		}
	}

	const stack = resolveStack(prNumber, baseRef, openPrs, defaultBranch);
	let rootSha = baseSha;
	if (stack.isStacked) {
		const fetchedRoot = fetchBranch(stack.rootBase, defaultBranch);
		if (fetchedRoot) {
			rootSha = fetchedRoot;
		} else {
			console.log(`Warning: stack root ${stack.rootBase} unavailable for PR #${prNumber}; falling back to slice only.`);
			stack.isStacked = false;
		}
	}

	const { fullSha: headSha, shortSha } = fetchPrHead(prNumber);
	const chain = stack.isStacked
		? `${stack.rootBase}:${stack.ancestors.map((p) => p.number).join(",")}:${prNumber}`
		: `${baseRef}:${prNumber}`;
	const metaLine = formatMeta({
		baseSha: baseSha.slice(0, 12),
		headSha: headSha.slice(0, 12),
		rootBase: stack.rootBase,
		rootSha: rootSha.slice(0, 12),
		chain,
	});

	if (isChildRefresh && existing && existing.body.includes(metaLine)) {
		console.log(`Skipping child PR #${prNumber}: comment already matches ${metaLine}.`);
		return;
	}

	const sliceMd = runBranchstat(scriptPath, shortSha, baseRef);
	const cumulativeMd = stack.isStacked ? runBranchstat(scriptPath, shortSha, stack.rootBase) : null;
	const body = assembleComment(sliceMd, cumulativeMd, prNumber, stack, metaLine);

	if (isChildRefresh) {
		// Re-check live head SHA so a parent's run never overwrites a child's newer push.
		const live = getLivePr(repo, prNumber);
		if (!live || live.state !== "open" || live.headSha !== headSha) {
			console.log(`Skipping child PR #${prNumber}: head moved while computing.`);
			return;
		}
	}

	upsertStickyComment(repo, prNumber, existing?.id ?? null, body, tmpDir);
	console.log(`Updated branchstat comment on PR #${prNumber} (${isChildRefresh ? "child refresh" : "trigger"}, base=${baseRef}${stack.isStacked ? `, root=${stack.rootBase}` : ""}).`);
}

async function main(): Promise<void> {
	const prRaw = process.env.PR ?? "";
	if (!/^[0-9]+$/.test(prRaw)) {
		throw new Error(`Invalid PR number: ${prRaw}`);
	}
	const prNumber = Number(prRaw);
	const eventAction = process.env.EVENT_ACTION ?? "";
	const baseRef = process.env.BASE_REF ?? "";
	const headRef = process.env.HEAD_REF ?? "";
	const headSameRepo = process.env.HEAD_SAME_REPO === "true";
	const defaultBranch = process.env.DEFAULT_BRANCH ?? "next";
	const repo = process.env.GH_REPO ?? "";

	if (!repo || !baseRef || !defaultBranch) {
		throw new Error("Missing required environment variables (GH_REPO, BASE_REF, DEFAULT_BRANCH).");
	}

	const lock = JSON.parse(readFileSync("skills-lock.json", "utf8")) as {
		skills?: { branchstat?: { commit?: string } };
	};
	const commit = lock?.skills?.branchstat?.commit ?? "";
	if (!/^[0-9a-f]{40}$/.test(commit)) {
		throw new Error("Invalid or missing skills.branchstat.commit in skills-lock.json");
	}

	const tmpDir = mkdtempSync(join(tmpdir(), "branchstat-"));
	try {
		const baseUrl = `https://raw.githubusercontent.com/abernier/dotagents/${commit}/shared/skills/branchstat`;
		const scriptPath = join(tmpDir, "branchstat.sh");
		const reportPath = join(tmpDir, "branchstat.report.mts");
		await downloadWithRetry(`${baseUrl}/branchstat.sh`, scriptPath);
		await downloadWithRetry(`${baseUrl}/branchstat.report.mts`, reportPath);

		const openPrs = listOpenPrs(repo);

		// Ensure the triggering PR's latest event baseRef/headRef is reflected in openPrs
		// even if the REST list endpoint lags briefly behind the webhook event.
		const triggerIdx = openPrs.findIndex((p) => p.number === prNumber);
		const triggerEntry: OpenPr = {
			number: prNumber,
			baseRef,
			baseSha: triggerIdx >= 0 ? openPrs[triggerIdx].baseSha : "",
			headRef: headRef || (triggerIdx >= 0 ? openPrs[triggerIdx].headRef : ""),
			headSha: process.env.HEAD_SHA || (triggerIdx >= 0 ? openPrs[triggerIdx].headSha : ""),
			sameRepo: headSameRepo,
		};
		if (triggerIdx >= 0) openPrs[triggerIdx] = triggerEntry;
		else openPrs.push(triggerEntry);

		processPr({
			repo,
			prNumber,
			baseRef,
			defaultBranch,
			openPrs,
			scriptPath,
			tmpDir,
			isChildRefresh: false,
		});

		// Refresh open stacked child/descendant PRs targeting this PR's branch.
		// - `synchronize`: direct children (their base branch just moved).
		// - `opened`/`reopened`/`edited`: transitive descendants (their stack ancestor chain changed).
		if (headSameRepo && headRef) {
			const transitive = eventAction !== "synchronize";
			const children = findChildPrs(prNumber, headRef, headSameRepo, openPrs, transitive);
			for (const child of children) {
				try {
					const liveChild = getLivePr(repo, child.number);
					if (!liveChild || liveChild.state !== "open") continue;
					processPr({
						repo,
						prNumber: child.number,
						baseRef: liveChild.baseRef,
						defaultBranch,
						openPrs,
						scriptPath,
						tmpDir,
						isChildRefresh: true,
					});
				} catch (err) {
					// Never fail the parent PR's check because a child PR refresh hit a transient error.
					console.error(`Warning: failed to refresh child PR #${child.number}:`, err);
				}
			}
		}
	} finally {
		rmSync(tmpDir, { recursive: true, force: true });
	}
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
	main().catch((err) => {
		console.error(err);
		process.exit(1);
	});
}
