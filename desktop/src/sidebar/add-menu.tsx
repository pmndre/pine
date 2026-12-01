import { type LucideIcon, PlusIcon } from "lucide-react";
import type { ReactNode } from "react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { SidebarMenuButton } from "@/components/ui/sidebar";
import { TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { AgentAvatar } from "@/components/agent-avatar";
import { BotsIcon } from "@/components/bots-icon";
import { HoverTooltip } from "@/components/hover-tooltip";
import { EVERY } from "../lenses.ts";
import { store } from "../model.ts";

/** A lens's "+" beside the lens bar: a menu of what can be made in the lens. */
export function AddMenu({ label, children }: { label: string; children: ReactNode }) {
	return (
		<DropdownMenu>
			<HoverTooltip>
				<TooltipTrigger render={<DropdownMenuTrigger render={<SidebarMenuButton data-actions="lens" className="w-8 flex-none [-webkit-app-region:no-drag]" aria-label={label} />} />}>
					<PlusIcon />
				</TooltipTrigger>
				<TooltipContent>{label}</TooltipContent>
			</HoverTooltip>
			<DropdownMenuContent align="end" className="w-fit min-w-56">
				<DropdownMenuGroup>{children}</DropdownMenuGroup>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

/**
 * An item of a "+" menu that acts on an agent: it names the agent when the side bar shows one alone, and is otherwise a
 * submenu of the agents shown, those that call for something first (`agentsActivityFirst`); with `every`, "All
 * agents" before them (`onPick` is then given no agent). `asks` marks an item that asks for more before it acts, and
 * `bare` one whose label does not name the agent (New Group…).
 */
export function ForAgent({ action, icon: Icon, label, asks, bare, every, onPick }: { action: string; icon: LucideIcon; label: string; asks?: boolean; bare?: boolean; every?: boolean; onPick: (agent?: string) => void }) {
	const s = store;
	const sole = s.soleAgent();
	if (sole) return <DropdownMenuItem data-lens-action={action} data-agent={sole.id} onClick={() => onPick(sole.id)}><Icon />{`${label}${bare ? "" : ` ${sole.id}`}${asks ? "…" : ""}`}</DropdownMenuItem>;
	return (
		<DropdownMenuSub>
			<DropdownMenuSubTrigger data-lens-action={action}><Icon />{`${label}…`}</DropdownMenuSubTrigger>
			<DropdownMenuSubContent className="w-fit min-w-44">
				<DropdownMenuGroup>
					{every ? <DropdownMenuItem data-agent={EVERY} onClick={() => onPick()}><BotsIcon />All agents</DropdownMenuItem> : null}
					{s.agentsActivityFirst().map((a) => (
						<DropdownMenuItem key={a.id} data-agent={a.id} onClick={() => onPick(a.id)}>
							<AgentAvatar agent={a} size="sm" className="data-[size=sm]:size-4" />
							{a.id}
						</DropdownMenuItem>
					))}
				</DropdownMenuGroup>
			</DropdownMenuSubContent>
		</DropdownMenuSub>
	);
}
