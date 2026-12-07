import { ChevronDownIcon, PlusIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { MenuEntry } from "@/components/page-menu";
import { store } from "../model.ts";

/** The one agent something started from the side bar is with, when only one is shown (or there is only one). */
export const oneAgent = () => store.soleAgent() ?? (store.scopedAgents().length === 1 ? store.scopedAgents()[0] : undefined);

/** Agents ordered with active ones first, as right-click submenu entries under `prefix`. */
export const agentEntries = (prefix: string): MenuEntry[] => store.agentsActivityFirst().map((a) => ({ id: `${prefix}${a.id}`, label: a.id }));

/** Empty-state dropdown button that offers the lens's creation items. */
export function AddButton({ action, label, children }: { action: string; label: string; children: ReactNode }) {
	return (
		<DropdownMenu>
			<DropdownMenuTrigger render={<Button size="sm" data-empty-action={action} />}>
				<PlusIcon data-icon="inline-start" />
				{label}
				<ChevronDownIcon data-icon="inline-end" />
			</DropdownMenuTrigger>
			<DropdownMenuContent align="center" className="w-fit min-w-56">
				<DropdownMenuGroup>{children}</DropdownMenuGroup>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
