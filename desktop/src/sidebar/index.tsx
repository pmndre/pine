import type { ComponentType } from "react";
import type { Filter, Lens } from "../lenses.ts";
import { store } from "../model.ts";
import { AllAdd, AllBody } from "./all.tsx";
import { AutomationsAdd, AutomationsBody, automationCounts, automationsEmpty } from "./automations.tsx";
import { ProjectsAdd, ProjectsBody } from "./projects.tsx";

/** What a lens draws of its own: its "+" menu, its list, its filter counts, and whether its list is empty. */
interface LensParts {
	Add: ComponentType;
	Body: ComponentType;
	/** How many rows each filter keeps, asked when the filter menu opens. */
	counts: () => Partial<Record<Filter, number>>;
	/** Whether the lens currently shows no sections (`empty`), and whether it also has nothing before filters (`unfilteredEmpty`). */
	state: () => { empty: boolean; unfilteredEmpty: boolean };
}

export const LENS_VIEW: Record<Lens, LensParts> = {
	all: { Add: AllAdd, Body: AllBody, counts: () => store.filterCounts("all"), state: () => store.lensEmpty("all") },
	projects: { Add: ProjectsAdd, Body: ProjectsBody, counts: () => store.filterCounts("projects"), state: () => store.lensEmpty("projects") },
	automations: { Add: AutomationsAdd, Body: AutomationsBody, counts: automationCounts, state: automationsEmpty },
};

export { AgentConversations } from "./agents.tsx";
export { ConversationRow, Title } from "./rows.tsx";
