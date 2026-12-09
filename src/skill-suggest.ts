/**
 * Colon-scoped `/skill:` autocomplete shared by the Pine app and the terminal UI:
 *   /skill:                 -> extension namespaces (`<pack>:`) + standalone skills
 *   /skill:<pack>:          -> skills inside `<pack>`
 *   /skill:<query>          -> matching packs, standalone skills, and pack skills directly
 *   /skill:<pack>:<query>   -> skills inside `<pack>` matching `<query>`
 *
 * Items with `submenu: true` end with `:` and keep autocomplete open for the next segment.
 */

export interface SkillEntry {
	name: string;
	description: string;
	scope: "local" | "agent" | "global";
	agent?: string;
	session?: string;
	agents?: string[];
	fromExtension?: string;
	argumentHint?: string;
}

export interface SkillSuggestion {
	/** Value after the leading `/`, e.g. `"skill:"`, `"skill:mattpocock-skills:"`, `"skill:mattpocock-skills:grill-me"`, `"skill:invoices"`. */
	value: string;
	/** Displayed label with leading `/` and optional argument hint. */
	label: string;
	about?: string;
	/** True for namespace steps ending in `:` (`/skill:`, `/skill:<pack>:`) — insert without trailing space and open the next menu. */
	submenu?: boolean;
}

const SCOPE_ORDER: Record<SkillEntry["scope"], number> = { local: 0, agent: 1, global: 2 };

/** Skills active for one conversation, nearest scope first; distinct extensions keep their own entries under their namespace. */
export function activeSkillsFor(all: SkillEntry[], agent: string, session: string): SkillEntry[] {
	const relevant = all
		.filter((s) => (s.scope === "global" && (!s.agents || s.agents.includes(agent))) || (s.agent === agent && (s.scope === "agent" || s.session === session)))
		.sort((a, b) => SCOPE_ORDER[a.scope] - SCOPE_ORDER[b.scope] || Number(Boolean(a.fromExtension)) - Number(Boolean(b.fromExtension)) || a.name.localeCompare(b.name));
	const seen = new Set<string>();
	const out: SkillEntry[] = [];
	for (const s of relevant) {
		const key = `${(s.fromExtension ?? "").toLowerCase()}\0${s.name}`;
		if (seen.has(key)) continue;
		seen.add(key);
		out.push(s);
	}
	return out;
}

/** The top-level `/skill:` command entry shown in `/` command autocomplete. */
export function skillCommandEntry(count: number): SkillSuggestion {
	return {
		value: "skill:",
		label: "/skill:<name>",
		about: count ? `Run a skill (${count} available)` : "Run a skill by name",
		submenu: true,
	};
}

/** Whether `text` is a complete `/skill:<name>` or `/skill:<pack>:<name>` invocation to send to the daemon. */
export function isSkillInvocation(text: string): boolean {
	const t = text.trim();
	if (!/^\/skill:[^\s]+/i.test(t)) return false;
	const token = t.split(/\s+/, 1)[0];
	return !token.endsWith(":");
}

/** Whether `text` is an unfinished `/skill:` or `/skill:<pack>:` namespace waiting for the next segment. */
export function isSkillSubmenu(text: string): boolean {
	return /^\/skill:(?:[^\s]*:)?$/i.test(text.trim());
}

const skillLeaf = (s: SkillEntry): SkillSuggestion => {
	const target = s.fromExtension ? `skill:${s.fromExtension}:${s.name}` : `skill:${s.name}`;
	return {
		value: target,
		label: `/${target}${s.argumentHint ? ` ${s.argumentHint}` : ""}`,
		about: s.description,
	};
};

/**
 * Compute `/skill:` suggestions for the text before the cursor.
 * Returns `undefined` when the cursor is not in a `/skill:` token.
 */
export function suggestSkills(skills: SkillEntry[], before: string): SkillSuggestion[] | undefined {
	const m = /^\/skill:([^\s]*)$/i.exec(before);
	if (!m) return undefined;
	const rest = m[1];

	const groups = new Map<string, SkillEntry[]>();
	const plain: SkillEntry[] = [];
	for (const s of skills) {
		if (s.fromExtension) {
			const list = groups.get(s.fromExtension) ?? [];
			list.push(s);
			groups.set(s.fromExtension, list);
		} else {
			plain.push(s);
		}
	}
	const packs = [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([ext, list]) => [ext, [...list].sort((a, b) => a.name.localeCompare(b.name))] as const);
	plain.sort((a, b) => a.name.localeCompare(b.name));

	const packItem = (ext: string, list: readonly SkillEntry[]): SkillSuggestion => ({
		value: `skill:${ext}:`,
		label: `/skill:${ext}:`,
		about: `${list.length} skill${list.length === 1 ? "" : "s"}`,
		submenu: true,
	});

	// Level 2: `/skill:<pack>:<query>`
	const colon = rest.indexOf(":");
	if (colon >= 0) {
		const extQ = rest.slice(0, colon).toLowerCase();
		const skillQ = rest.slice(colon + 1).toLowerCase();
		const exact = packs.filter(([ext]) => ext.toLowerCase() === extQ);
		const matchedPacks = exact.length ? exact : packs.filter(([ext]) => ext.toLowerCase().startsWith(extQ));
		const inPacks = matchedPacks.flatMap(([, list]) => list);
		if (!skillQ) return inPacks.map(skillLeaf);
		const prefix = inPacks.filter((s) => s.name.toLowerCase().startsWith(skillQ));
		const contains = inPacks.filter((s) => !s.name.toLowerCase().startsWith(skillQ) && s.name.toLowerCase().includes(skillQ));
		return [...prefix, ...contains].map(skillLeaf);
	}

	// Level 1: `/skill:` or `/skill:<query>`
	const q = rest.toLowerCase();
	if (!q) return [...packs.map(([ext, list]) => packItem(ext, list)), ...plain.map(skillLeaf)];

	const packSkills = packs.flatMap(([, list]) => list);
	const ordered: SkillSuggestion[] = [
		...packs.filter(([ext]) => ext.toLowerCase().startsWith(q)).map(([ext, list]) => packItem(ext, list)),
		...plain.filter((s) => s.name.toLowerCase().startsWith(q)).map(skillLeaf),
		...packSkills.filter((s) => s.name.toLowerCase().startsWith(q)).map(skillLeaf),
		...packs.filter(([ext]) => !ext.toLowerCase().startsWith(q) && ext.toLowerCase().includes(q)).map(([ext, list]) => packItem(ext, list)),
		...plain.filter((s) => !s.name.toLowerCase().startsWith(q) && s.name.toLowerCase().includes(q)).map(skillLeaf),
		...packSkills.filter((s) => !s.name.toLowerCase().startsWith(q) && s.name.toLowerCase().includes(q)).map(skillLeaf),
	];
	const seen = new Set<string>();
	return ordered.filter((item) => (seen.has(item.value) ? false : (seen.add(item.value), true)));
}

/**
 * Search active skills when typing `/<query>` (e.g. `/grill` or `/foo`) so skills appear below
 * matching built-in commands and autocomplete straight into `/skill:<pack>:<name>` (or `/skill:<name>`).
 * Returns nothing for an empty query so bare `/` stays clean.
 */
export function searchSkillsForSlash(skills: SkillEntry[], query: string): SkillSuggestion[] {
	const q = query.trim().toLowerCase();
	if (!q) return [];
	const sorted = [...skills].sort((a, b) => a.name.localeCompare(b.name) || (a.fromExtension ?? "").localeCompare(b.fromExtension ?? ""));
	const prefix = sorted.filter((s) => s.name.toLowerCase().startsWith(q));
	const contains = sorted.filter((s) => !s.name.toLowerCase().startsWith(q) && (s.name.toLowerCase().includes(q) || (s.fromExtension ?? "").toLowerCase().includes(q)));
	const seen = new Set<string>();
	return [...prefix, ...contains].map(skillLeaf).filter((item) => (seen.has(item.value) ? false : (seen.add(item.value), true)));
}
