import { ChevronDownIcon, PlusIcon } from "lucide-react";
import { cloneElement, type ReactElement, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { SidebarMenuButton } from "@/components/ui/sidebar";
import { TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { AgentAvatar } from "@/components/agent-avatar";
import { BotsIcon } from "@/components/bots-icon";
import { HoverTooltip } from "@/components/hover-tooltip";
import type { MenuEntry } from "@/components/page-menu";
import { EVERY } from "../lenses.ts";
import { store } from "../model.ts";

// With whom something is started, where the place does not say: one way in the whole side bar. With one agent shown
// it is that agent, and nothing is asked. With several it is a menu of them, at the button or as a submenu of the item:
// never a dialog, and never an agent picked unseen.

/** The one agent something started from the side bar is with, when only one is shown (or there is only one). */
export const oneAgent = () => store.soleAgent() ?? (store.scopedAgents().length === 1 ? store.scopedAgents()[0] : undefined);

/** The agents shown, as the items of a menu, those that call for something first; with `every`, All agents before them (`onPick` is then given no agent). */
export function AgentItems({ every, onPick }: { every?: boolean; onPick: (agent?: string) => void }) {
	return (
		<>
			{every ? <DropdownMenuItem data-agent={EVERY} onClick={() => onPick()}><BotsIcon />All agents</DropdownMenuItem> : null}
			{store.agentsActivityFirst().map((a) => (
				<DropdownMenuItem key={a.id} data-agent={a.id} onClick={() => onPick(a.id)}>
					<AgentAvatar agent={a} size="xs" />
					{a.id}
				</DropdownMenuItem>
			))}
		</>
	);
}

/** The same agents as the entries of a submenu of a right click's menu (`MenuEntry.items`), their ids under `prefix`. */
export const agentEntries = (prefix: string): MenuEntry[] => store.agentsActivityFirst().map((a) => ({ id: `${prefix}${a.id}`, label: a.id }));

/**
 * A button that starts something with an agent (`render`: a side-bar button or a line's action, `children` its
 * content). With one agent shown it starts it with that one; with several it opens a menu of them under `label`.
 * `tooltip` says what it does, for the agent it is for or for none.
 */
export function StartWith({ render, label, tooltip, onPick, onOpenChange, footer, children }: { render: ReactElement<{ onClick?: () => void }>; label: string; tooltip: (agent?: string) => string; onPick: (agent: string) => void; onOpenChange?: (open: boolean) => void; footer?: ReactNode; children: ReactNode }) {
	const one = oneAgent();
	if (one) {
		return (
			<HoverTooltip>
				<TooltipTrigger render={cloneElement(render, { onClick: () => onPick(one.id) })}>{children}</TooltipTrigger>
				<TooltipContent side="bottom">{tooltip(one.id)}</TooltipContent>
			</HoverTooltip>
		);
	}
	return (
		<DropdownMenu onOpenChange={onOpenChange}>
			<HoverTooltip>
				<TooltipTrigger render={<DropdownMenuTrigger render={render} />}>{children}</TooltipTrigger>
				<TooltipContent side="bottom">{tooltip()}</TooltipContent>
			</HoverTooltip>
			<DropdownMenuContent align="end" className="w-fit min-w-48">
				<DropdownMenuGroup>
					<DropdownMenuLabel>{label}</DropdownMenuLabel>
					<AgentItems onPick={(agent) => agent && onPick(agent)} />
				</DropdownMenuGroup>
				{footer ? (
					<>
						<DropdownMenuSeparator />
						<DropdownMenuGroup>{footer}</DropdownMenuGroup>
					</>
				) : null}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

/** What a lens starts, where there are several kinds of it: an icon button beside the picker, and a menu of the kinds. */
export function AddMenu({ label, children }: { label: string; children: ReactNode }) {
	return (
		<DropdownMenu>
			<HoverTooltip>
				<TooltipTrigger render={<DropdownMenuTrigger render={<SidebarMenuButton data-actions="lens" className="w-8 flex-none" aria-label={label} />} />}>
					<PlusIcon />
				</TooltipTrigger>
				<TooltipContent side="bottom">{label}</TooltipContent>
			</HoverTooltip>
			<DropdownMenuContent align="end" className="w-fit min-w-56">
				<DropdownMenuGroup>{children}</DropdownMenuGroup>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

/** Empty-state dropdown button that offers the same lens creation items. */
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
