import { ChevronDownIcon, PlusIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar";
import { store } from "../model.ts";

/** The one agent something started from the side bar is with, when only one is shown (or there is only one). */
export const oneAgent = () => store.soleAgent() ?? (store.scopedAgents().length === 1 ? store.scopedAgents()[0] : undefined);

/** Primary lens creation menu rendered directly below the sidebar toolbar (Work / Automations). */
export function LensNewMenu({ label, disabled, children }: { label: string; disabled?: boolean; children: ReactNode }) {
	return (
		<SidebarMenuItem>
			<DropdownMenu>
				<DropdownMenuTrigger render={<SidebarMenuButton data-actions="lens" disabled={disabled} />}>
					<PlusIcon />
					<span className="min-w-0 flex-1 truncate">{label}</span>
					<ChevronDownIcon className="ml-auto" />
				</DropdownMenuTrigger>
				<DropdownMenuContent align="start" className="w-(--anchor-width) min-w-52">
					<DropdownMenuGroup>{children}</DropdownMenuGroup>
				</DropdownMenuContent>
			</DropdownMenu>
		</SidebarMenuItem>
	);
}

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
