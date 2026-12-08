import { SearchIcon, XIcon } from "lucide-react";
import { useRef } from "react";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { SidebarMenu, SidebarMenuItem } from "@/components/ui/sidebar";
import type { Lens } from "../lenses.ts";
import { store, useModel } from "../model.ts";

const PLACEHOLDER: Record<Lens, string> = {
	all: "Search conversations…",
	work: "Search work…",
	automations: "Search automations…",
};

const LABEL: Record<Lens, string> = {
	all: "Search conversations",
	work: "Search work",
	automations: "Search automations",
};

/**
 * Search field under the agent picker that narrows whatever the active sidebar lens currently shows
 * (after scope, filters, and group-by) by matching titles and contents.
 */
export function SidebarSearch() {
	const s = useModel(store);
	const input = useRef<HTMLInputElement>(null);
	const waiting = s.waitingForDaemon;

	const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
		if (e.key === "ArrowDown") {
			const first = document.querySelector<HTMLElement>("[data-slot=lens-list] [data-slot=sidebar-menu-button], [data-slot=lens-list] [role=option]");
			if (first) {
				e.preventDefault();
				first.focus();
			}
		} else if (e.key === "Escape") {
			if (s.searchQuery) {
				e.preventDefault();
				s.setSearchQuery("");
			} else {
				e.currentTarget.blur();
			}
		}
	};

	const clear = () => {
		s.setSearchQuery("");
		input.current?.focus();
	};

	return (
		<SidebarMenu>
			<SidebarMenuItem data-slot="search-header">
				<InputGroup>
					<InputGroupAddon>
						<SearchIcon />
					</InputGroupAddon>
					<InputGroupInput
						ref={input}
						data-slot="sidebar-search"
						type="text"
						disabled={waiting}
						aria-label={LABEL[s.lens]}
						placeholder={PLACEHOLDER[s.lens]}
						value={s.searchQuery}
						onFocus={() => void s.refreshSaid()}
						onChange={(e) => s.setSearchQuery(e.target.value)}
						onKeyDown={onKeyDown}
					/>
					{s.searchQuery && !waiting ? (
						<InputGroupAddon align="inline-end">
							<InputGroupButton size="icon-xs" aria-label="Clear search" onClick={clear}>
								<XIcon />
							</InputGroupButton>
						</InputGroupAddon>
					) : null}
				</InputGroup>
			</SidebarMenuItem>
		</SidebarMenu>
	);
}
