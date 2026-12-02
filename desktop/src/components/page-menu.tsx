import { Fragment, useEffect, useRef, useState } from "react";
import { bridge } from "../bridge.ts";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuShortcut, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { shortcut } from "../text.ts";

/**
 * One entry of a menu. `keys` is its shortcut, shown beside it, written as `shortcut()` takes it ("⌥⌘C"); the menu does
 * not press it. With `items` it opens a submenu of them (one level), and what is picked there is what the menu answers.
 */
export type MenuEntry = { id: string; label: string; enabled?: boolean; separator?: boolean; danger?: boolean; checked?: boolean; keys?: string; items?: MenuEntry[] };

type Request = { items: MenuEntry[]; at: { x: number; y: number }; done: (id?: string) => void };

let at = { x: 0, y: 0 };
let show: ((r: Request) => void) | undefined;

window.addEventListener("contextmenu", (e) => void (at = { x: e.clientX, y: e.clientY }), true);

/**
 * A menu at the pointer, which is the system's own where there is one (a right click); or at `where`, for one a button
 * opens: that one the page draws, at its button, in every app (a phone has no menu of the system's, and a button's menu
 * belongs to its button).
 */
export function contextMenu(items: MenuEntry[], where?: { x: number; y: number }): Promise<string | undefined> {
	if (bridge.contextMenu && !where) return bridge.contextMenu(items);
	if (!show) return Promise.resolve(undefined);
	const open = show;
	return new Promise((done) => open({ items, at: { ...(where ?? at) }, done }));
}

export function PageMenus() {
	const [shown, setShown] = useState<Request & { key: number }>();
	useEffect(() => {
		let key = 0;
		show = (r) => setShown((was) => (was?.done(), { ...r, key: ++key }));
		return () => void (show = undefined);
	}, []);
	if (!shown) return null;
	return <PageMenu key={shown.key} items={shown.items} at={shown.at} onDone={shown.done} onGone={() => setShown((was) => (was?.key === shown.key ? undefined : was))} />;
}

export function PageMenu({ items, at, onDone, onGone }: { items: MenuEntry[]; at: { x: number; y: number }; onDone: (id?: string) => void; onGone?: () => void }) {
	const [open, setOpen] = useState(true);
	const [back] = useState(() => (document.activeElement instanceof HTMLElement ? document.activeElement : null));
	const ended = useRef(false);
	// Where the keyboard goes when the menu is gone. Dismissed, back to where it was, once the menu has closed. With an
	// item picked, back there at once and never later: what was picked may open a field of its own (a name to type, a
	// dialog), and a focus handed back after that would take the keyboard away from it.
	const [handBack, setHandBack] = useState(true);
	const end = (id?: string) => {
		if (ended.current) return;
		ended.current = true;
		if (id) {
			setHandBack(false);
			back?.focus({ preventScroll: true });
		}
		setOpen(false);
		onDone(id);
	};
	const runs = items.reduce<MenuEntry[][]>((all, i) => (i.separator ? all.push([]) : all[all.length - 1].push(i), all), [[]]).filter((run) => run.length);
	const entry = (i: MenuEntry) =>
		i.items ? (
			<DropdownMenuSub key={i.id}>
				<DropdownMenuSubTrigger disabled={i.enabled === false}>{i.label}</DropdownMenuSubTrigger>
				<DropdownMenuSubContent className="w-auto min-w-44">
					{i.items.reduce<MenuEntry[][]>((all, x) => (x.separator ? all.push([]) : all[all.length - 1].push(x), all), [[]]).filter((run) => run.length).map((run, n) => (
						<Fragment key={n}>
							{n ? <DropdownMenuSeparator /> : null}
							<DropdownMenuGroup>
								{run.map((x) => <DropdownMenuItem key={x.id} variant={x.danger ? "destructive" : "default"} disabled={x.enabled === false} onClick={() => end(x.id)}>{x.label}</DropdownMenuItem>)}
							</DropdownMenuGroup>
						</Fragment>
					))}
				</DropdownMenuSubContent>
			</DropdownMenuSub>
		) : typeof i.checked === "boolean" ? (
			<DropdownMenuRadioItem key={i.id} value={i.id} closeOnClick disabled={i.enabled === false} onClick={() => end(i.id)}>
				{i.label}
			</DropdownMenuRadioItem>
		) : (
			<DropdownMenuItem key={i.id} variant={i.danger ? "destructive" : "default"} disabled={i.enabled === false} onClick={() => end(i.id)}>
				{i.label}
				{i.keys ? <DropdownMenuShortcut>{shortcut(i.keys)}</DropdownMenuShortcut> : null}
			</DropdownMenuItem>
		);
	return (
		<DropdownMenu open={open} onOpenChange={(now) => now || queueMicrotask(() => end())} onOpenChangeComplete={(now) => now || onGone?.()}>
			<DropdownMenuTrigger render={<button type="button" tabIndex={-1} aria-hidden className="pointer-events-none fixed size-0" style={{ left: at.x, top: at.y }} />} />
			<DropdownMenuContent className="w-auto min-w-48" finalFocus={handBack && back ? { current: back } : false}>
				{runs.map((run, n) => (
					<Fragment key={n}>
						{n ? <DropdownMenuSeparator /> : null}
						{run.some((i) => typeof i.checked === "boolean") ? (
							<DropdownMenuRadioGroup value={run.find((i) => i.checked)?.id ?? ""}>{run.map(entry)}</DropdownMenuRadioGroup>
						) : (
							<DropdownMenuGroup>{run.map(entry)}</DropdownMenuGroup>
						)}
					</Fragment>
				))}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
