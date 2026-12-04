export type OrderItem = { session: string } | { group: string };

export interface Arrangement {
	layout: OrderItem[];
	within: Record<string, string[]>;
}

export interface OrderRoot {
	session: string;
	group?: string;
	last: number;
	active?: number;
	pinned: boolean;
}

export const sameItem = (a: OrderItem | null | undefined, b: OrderItem | null | undefined): boolean => Boolean(a && b && ("session" in a ? "session" in b && a.session === b.session : "group" in b && a.group === b.group));

const isItem = (x: unknown): x is OrderItem => typeof x === "object" && x !== null && (typeof (x as any).session === "string" || typeof (x as any).group === "string");

export function pinnedFirst<T extends OrderItem>(items: T[], pinned: (session: string) => boolean): T[] {
	const loose = (x: OrderItem) => "session" in x && !pinned(x.session);
	const first = items.findIndex(loose);
	if (first < 0) return items;
	const lifted = items.filter((x, i) => i > first && "session" in x && pinned(x.session));
	if (!lifted.length) return items;
	const rest = items.filter((x) => !lifted.includes(x));
	rest.splice(first, 0, ...lifted);
	return rest;
}

export function landing(a: Arrangement, what: OrderItem, into: string | null, before: OrderItem | null, pinned: (session: string) => boolean): OrderItem | null {
	if (!("session" in what) || (into !== null && !Object.hasOwn(a.within, into)) || sameItem(what, before)) return before;
	const { layout, within } = without(a, what);
	const list: OrderItem[] = into === null ? layout : within[into].map((session) => ({ session }));
	let at = before ? list.findIndex((x) => sameItem(x, before)) : list.length;
	if (at < 0) return before;
	if (pinned(what.session)) {
		const loose = list.findIndex((x) => "session" in x && !pinned(x.session));
		if (loose >= 0 && at > loose) at = loose;
	} else {
		const last = list.findLastIndex((x) => "session" in x && pinned(x.session));
		if (at <= last) at = last + 1;
	}
	return list[at] ?? null;
}

const pinnedFirstNames = (names: string[], pinned: (session: string) => boolean) => pinnedFirst(names.map((session) => ({ session })), pinned).map((x) => x.session);

const table = (): Record<string, string[]> => Object.create(null);

export function arrange(saved: { layout?: unknown; within?: unknown } | undefined, roots: OrderRoot[], groups: string[]): Arrangement {
	const of = new Map(roots.map((r) => [r.session, r]));
	const placed = new Set<string>();
	const shown = new Set<string>();
	const layout: OrderItem[] = [];
	for (const x of Array.isArray(saved?.layout) ? saved.layout : []) {
		if (!isItem(x)) continue;
		if ("group" in x && typeof x.group === "string") {
			if (groups.includes(x.group) && !shown.has(x.group)) (shown.add(x.group), layout.push({ group: x.group }));
		} else if ("session" in x) {
			const r = of.get(x.session);
			if (r && !r.group && !placed.has(r.session)) (placed.add(r.session), layout.push({ session: r.session }));
		}
	}
	const kept = saved?.within && typeof saved.within === "object" ? (saved.within as Record<string, unknown>) : {};
	const within = table();
	for (const name of groups) {
		const list = Object.hasOwn(kept, name) && Array.isArray(kept[name]) ? (kept[name] as unknown[]) : [];
		within[name] = [];
		for (const s of list) if (typeof s === "string" && of.get(s)?.group === name && !placed.has(s)) (placed.add(s), within[name].push(s));
	}
	const fresh = roots.filter((r) => !placed.has(r.session)).sort((a, b) => b.last - a.last);
	for (const name of groups) within[name] = [...fresh.filter((r) => r.group === name).map((r) => r.session), ...within[name]];
	layout.unshift(...fresh.filter((r) => !r.group || !groups.includes(r.group)).map((r) => ({ session: r.session })), ...groups.filter((n) => !shown.has(n)).reverse().map((group) => ({ group })));
	const pinned = (s: string) => Boolean(of.get(s)?.pinned);
	for (const name of groups) within[name] = pinnedFirstNames(within[name], pinned);
	return { layout: pinnedFirst(layout, pinned), within };
}

export function sortedOrder(roots: OrderRoot[], groups: string[], order: "recent" | "name", title: (session: string) => string = (s) => s): Arrangement {
	const byName = order === "name";
	const sort = (rs: OrderRoot[]) => [...rs].sort((x, y) => Number(y.pinned) - Number(x.pinned) || (byName ? title(x.session).localeCompare(title(y.session)) : y.last - x.last)).map((r) => r.session);
	const newest = (n: string) => Math.max(-1, ...roots.filter((r) => r.group === n).map((r) => r.active ?? r.last));
	const names = byName ? [...groups].sort((x, y) => x.localeCompare(y)) : [...groups].sort((x, y) => newest(y) - newest(x));
	const within = table();
	for (const n of groups) within[n] = sort(roots.filter((r) => r.group === n));
	return { layout: [...names.map((group) => ({ group })), ...sort(roots.filter((r) => !r.group || !groups.includes(r.group))).map((session) => ({ session }))], within };
}

export function moveIn(a: Arrangement, what: OrderItem, into: string | null, before: OrderItem | null, pinned: (session: string) => boolean): Arrangement {
	if ("group" in what && into !== null) throw new Error("a group is not put into a group: groups are one level deep");
	if (into !== null && !Object.hasOwn(a.within, into)) throw new Error(`there is no group called "${into}"`);
	if (sameItem(what, before)) return a;
	before = landing(a, what, into, before, pinned);
	if (sameItem(what, before)) return a;
	const { layout, within } = without(a, what);
	if (into === null) {
		const at = before ? layout.findIndex((x) => sameItem(x, before)) : layout.length;
		if (at < 0) throw new Error("what it is to go before is not in the list it goes into");
		layout.splice(at, 0, what);
		return { layout: pinnedFirst(layout, pinned), within };
	}
	const list = within[into];
	const at = before ? ("session" in before ? list.indexOf(before.session) : -1) : list.length;
	if (at < 0) throw new Error(`what it is to go before is not in the group ${into}`);
	list.splice(at, 0, (what as { session: string }).session);
	within[into] = pinnedFirstNames(list, pinned);
	return { layout, within };
}

export function moveBlock(a: Arrangement, items: OrderItem[], into: string | null, before: OrderItem | null, pinned: (session: string) => boolean): Arrangement {
	let next = before;
	for (const what of [...items].reverse()) {
		a = moveIn(a, what, into, next, pinned);
		next = what;
	}
	return a;
}

export function without(a: { layout?: OrderItem[]; within?: Record<string, string[]> }, item: OrderItem): Arrangement {
	const within = table();
	for (const [n, list] of Object.entries(a.within ?? {})) within[n] = "session" in item ? list.filter((s) => s !== item.session) : [...list];
	return { layout: (a.layout ?? []).filter((x) => !sameItem(x, item)), within };
}
