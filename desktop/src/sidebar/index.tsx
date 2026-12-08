import type { ComponentType } from "react";
import type { Filter, Lens } from "../lenses.ts";
import { store } from "../model.ts";
import { AllBody, AllNew } from "./all.tsx";
import { AutomationsBody, AutomationsNew, automationCounts, automationsEmpty } from "./automations.tsx";
import { WorkBody, WorkNew, workCounts, workEmpty } from "./work.tsx";

/** What a lens draws of its own: what it starts (the left of its toolbar), its list, its filter counts, and whether its list is empty. */
interface LensParts {
	New: ComponentType;
	Body: ComponentType;
	/** How many rows each filter keeps, asked when the view menu opens. */
	counts: () => Partial<Record<Filter, number>>;
	/** Whether the lens currently shows no rows (`empty`), and whether it also has nothing before filters (`unfilteredEmpty`). */
	state: () => { empty: boolean; unfilteredEmpty: boolean };
}

export const LENS_VIEW: Record<Lens, LensParts> = {
	all: { New: AllNew, Body: AllBody, counts: () => store.filterCounts("all"), state: () => store.lensEmpty() },
	work: { New: WorkNew, Body: WorkBody, counts: workCounts, state: workEmpty },
	automations: { New: AutomationsNew, Body: AutomationsBody, counts: automationCounts, state: automationsEmpty },
};

export { AgentConversations } from "./agents.tsx";
export { ConversationRow, Title } from "./rows.tsx";
