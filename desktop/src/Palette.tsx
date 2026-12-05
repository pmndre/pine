import { useEffect, useMemo, useState } from "react";
import { Command, CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandShortcut } from "@/components/ui/command";
import { cn } from "@/lib/utils";
import { api, type ManualHit } from "./api.ts";
import { COMMANDS } from "./commands.ts";
import { projects } from "./lenses.ts";
import { bridge } from "./bridge.ts";
import { SHOW_IN } from "./FileActions.tsx";
import { computerWord, isLocalHome, localHomeOf } from "./machines.ts";
import { useNamedLine } from "./lists.tsx";
import { store, useModel } from "./model.ts";
import { ago, baseName, fuzzy, plural, shortcut, tilde } from "./text.ts";
import { offersAccess, useSettingsIndex } from "./Settings.tsx";
import { goTo } from "./things.ts";
import { LABELS, NAV_GROUPS, search } from "./settings-index.ts";
import { Skeleton } from "@/components/ui/skeleton";

export function Palette() {
	const s = store;
	const [query, setQuery] = useState("");
	const line = useNamedLine(query);
	useModel(s);
	// What Settings has, found by the same search as in Settings: asked for once the palette opens.
	const index = useSettingsIndex(true);
	useEffect(() => {
		if (s.local) void s.refreshLocalDaemons();
	}, [s, s.local]);
	// What the manual says about the words, asked of the daemon once the typing pauses.
	const [manual, setManual] = useState<ManualHit[]>([]);
	useEffect(() => {
		const q = query.trim();
		if (q.length < 3) return setManual([]);
		let live = true;
		const t = setTimeout(() => void api.manualSearch(q).then((list) => live && setManual(list.slice(0, 4)), () => live && setManual([])), 200);
		return () => ((live = false), clearTimeout(t));
	}, [query]);
	type Row = { id: string; group: string; label: string; about?: string; keys?: string; run: () => void; conv?: { agent: string; session: string } };
	const all = useMemo(() => {
		const chat = s.active?.kind === "chat";
		const rows: Row[] = [];
		for (const t of s.tabs) rows.push({ id: `t:${t.id}`, group: "Open tabs", label: t.kind === "chat" ? `${t.agent} · ${s.titleOf(t.agent, t.session)}` : t.kind === "task" ? `${t.agent} task #${t.task}` : t.kind === "settings" ? "Settings" : t.kind === "manual" ? "Manual" : t.kind === "files" ? "Files" : "Events", run: () => s.activate(t), conv: t.kind === "chat" ? { agent: t.agent, session: t.session } : undefined });
		for (const [agent, convs] of s.conversations) for (const c of convs) if (!s.tabs.some((t) => t.kind === "chat" && t.agent === agent && t.session === c.session)) rows.push({ id: `s:${agent}:${c.session}`, group: "Conversations", label: `${agent} · ${s.titleOf(agent, c.session)}`, about: `${ago(c.last)}${c.folder ? ` · ${c.folder}` : ""}`, run: () => void s.openTab(agent, c.session), conv: { agent, session: c.session } });
		for (const p of projects(s.allEntries())) {
			const name = s.projectName(p.folder);
			rows.push({ id: `j:${p.folder}`, group: "Projects", label: name, about: tilde(p.folder), run: () => s.showProject(p.folder) });
			for (const w of p.worktrees) rows.push({ id: `w:${w.path}`, group: "Projects", label: `${name} · ${w.branch}`, about: plural(w.entries.length, "conversation"), run: () => void s.openTab(w.entries[0].agent, w.entries[0].c.session) });
		}
		for (const c of COMMANDS) if (!c.chat || chat) rows.push({ id: `c:${c.name}`, group: "Commands", label: c.title, about: c.about, keys: c.keys, run: () => void c.run("", s.active) });
		if (chat && s.active) {
			const dir = s.active.worktree?.path ?? s.active.folder ?? s.active.workspace;
			const branch = s.branchOf(s.active);
			if (branch) rows.push({ id: "c:copy-branch", group: "Commands", label: "Copy branch name", about: branch, run: () => void s.copyText(branch, `Copied ${branch}.`) });
			if (dir) rows.push({ id: "c:copy-path", group: "Commands", label: "Copy folder path", about: tilde(dir), run: () => void s.copyText(dir, "Copied the path.") });
			if (!s.remote && dir) rows.push({ id: "c:reveal-folder", group: "Commands", label: SHOW_IN[s.platform] ?? SHOW_IN.darwin, about: tilde(dir), run: () => void bridge.reveal(dir) });
		}
		if (typeof bridge.newWindow === "function") rows.push({ id: "c:new-window", group: "Commands", label: "New window", about: "Open another Pine window", keys: "⌘N", run: () => void bridge.newWindow?.() });
		for (const a of s.agents) rows.push({ id: `a:${a.id}`, group: "Agents", label: `New conversation with ${a.id}`, about: a.description, run: () => void s.newConversation(a.id) });
		for (const id of NAV_GROUPS.flatMap((g) => g.sections)) if (id !== "access" || offersAccess(s)) rows.push({ id: `p:${id}`, group: "Settings", label: `Settings: ${LABELS[id]}`, run: () => void s.command(`settings:${id}`) });
		// The environments whose pine the app can use (Settings > Environments + running local daemons), except the one it uses.
		const envHosts = [...(s.local ? [undefined] : []), ...s.prefs.hosts, ...(s.local ? s.runningLocalDaemons.map((d) => d.host) : [])];
		for (const host of envHosts)
			if (host !== s.service.host)
				rows.push({
					id: `e:${host ?? ""}`,
					group: "Environments",
					label: `Use the pine ${isLocalHome(host) ? `in ${s.nameOf(host!)}` : `on ${host ? s.nameOf(host) : `this ${computerWord(s.platform)}`}`}`,
					about: isLocalHome(host) ? tilde(localHomeOf(host)!) : undefined,
					run: () => void s.useMachine(host),
				});
		return rows;
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [s.titles, s.titled, s.localDaemons, s.prefs.hosts, s.service.host, [...s.conversations.values()].reduce((n, c) => n + c.length, s.conversations.size)]);
	// Until every agent's conversations and what was said are in, a query that fits nothing may yet fit one of them.
	const loading = !s.titled || s.agents.some((a) => !s.conversations.has(a.id));
	// What fits by its name comes first; then the conversations in which the words were said; then
	// what only fits by its description, and last what fits by letters in order.
	const shown = useMemo(() => {
		if (!query.trim()) return all;
		const q = query.trim().toLowerCase();
		const named: Row[] = [];
		const described: Row[] = [];
		const loose: Row[] = [];
		for (const r of all) {
			if (r.label.toLowerCase().includes(q)) named.push(r);
			else if ((r.about ?? "").toLowerCase().includes(q)) described.push(r);
			else if (fuzzy(q, r.label) >= 0) loose.push(r);
		}
		// A conversation is listed once. One that fits by its name and also holds the words opens at the words.
		const found = s.searchSaid(q);
		const holds = (r: Row) => (r.conv ? found.find((m) => m.agent === r.conv!.agent && m.session === r.conv!.session) : undefined);
		const listed = new Set<string>();
		const here = (r: Row): Row => {
			const m = holds(r);
			if (!m) return r;
			listed.add(`${m.agent}:${m.session}`);
			return { ...r, about: `${m.who}: ${m.snippet}`, keys: ago(m.ts), run: () => void s.openFound(m.agent, m.session, query.trim()) };
		};
		const byName = named.map(here);
		const settings: Row[] = search(index, q).slice(0, 8).map((e) => ({ id: `f:${e.id}`, group: "In Settings", label: e.title, about: e.path.join(" › "), run: () => goTo(e.place) }));
		const read: Row[] = manual.map((h) => ({ id: `r:${h.id}`, group: "In the manual", label: h.title, about: h.where.split(" › ").slice(1).join(" › ") || undefined, run: () => s.openManual({ chapter: h.chapter, section: h.section, row: h.row ? h.title : undefined }) }));
		const said: Row[] = found.filter((m) => !listed.has(`${m.agent}:${m.session}`)).map((m) => ({ id: `m:${m.agent}:${m.session}`, group: "In conversations", label: `${m.agent} · ${s.titleOf(m.agent, m.session)}`, about: `${m.who}: ${m.snippet}`, keys: ago(m.ts), run: () => void s.openFound(m.agent, m.session, query.trim()) }));
		return [...byName, ...settings, ...read, ...said, ...described.filter((r) => !holds(r) || !listed.has(`${r.conv!.agent}:${r.conv!.session}`)), ...loose.filter((r) => !r.conv || !listed.has(`${r.conv.agent}:${r.conv.session}`))].slice(0, 80);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [query, all, s.said, index, manual]);
	// Rows that follow each other under the same heading are one group.
	const groups: Array<{ name: string; rows: Row[] }> = [];
	for (const r of shown) groups.at(-1)?.name === r.group ? groups.at(-1)!.rows.push(r) : groups.push({ name: r.group, rows: [r] });
	const close = () => ((s.palette = false), s.touch());
	const run = (r: Row) => (close(), r.run());
	return (
		<CommandDialog open onOpenChange={(open) => open || close()} title="Search everything" description="Find conversations by name or content, plus commands, agents and settings" className="sm:max-w-xl">
			<Command {...line} shouldFilter={false} loop>
				<CommandInput placeholder="Search conversations, commands, agents and settings" value={query} onValueChange={setQuery} />
				<CommandList className="scroll-fade">
					{groups.map((g, n) => (
						<CommandGroup key={`${n}:${g.name}`} heading={g.name}>
							{g.rows.map((r) => (
								<CommandItem key={r.id} value={r.id} onSelect={() => run(r)}>
									<span className="max-w-3/5 flex-none truncate">{r.conv && !s.titleKnown(r.conv.agent, r.conv.session) ? <>{r.conv.agent} · <Skeleton className="inline-block h-3 w-24 align-middle" /></> : r.label}</span>
									{r.about ? <span className="min-w-0 truncate text-xs text-muted-foreground">{r.about}</span> : null}
									{r.keys ? <CommandShortcut>{shortcut(r.keys)}</CommandShortcut> : null}
								</CommandItem>
							))}
						</CommandGroup>
					))}
					{loading ? (
						shown.length ? null : (
							<div aria-busy="true" aria-label="Loading conversations" className="flex flex-col gap-1 p-1">
								{["w-1/2", "w-2/3", "w-2/5"].map((w) => <div key={w} className="flex h-8 items-center px-2"><Skeleton className={cn("h-4", w)} /></div>)}
							</div>
						)
					) : (
						<CommandEmpty>No matches.</CommandEmpty>
					)}
				</CommandList>
			</Command>
		</CommandDialog>
	);
}
