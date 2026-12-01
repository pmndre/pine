import type { ComponentType } from "react";
import type { Filter, Lens } from "../lenses.ts";
import { store } from "../model.ts";
import { AllAdd, AllBody } from "./all.tsx";
import { AutomationsAdd, AutomationsBody, automationCounts } from "./automations.tsx";
import { ProjectsAdd, ProjectsBody } from "./projects.tsx";

/** What a lens draws of its own: its "+" menu, its list, and its filter counts. */
interface LensParts {
	Add: ComponentType;
	Body: ComponentType;
	/** How many rows each filter keeps, asked when the filter menu opens. */
	counts: () => Partial<Record<Filter, number>>;
}

export const LENS_VIEW: Record<Lens, LensParts> = {
	all: { Add: AllAdd, Body: AllBody, counts: () => store.filterCounts("all") },
	projects: { Add: ProjectsAdd, Body: ProjectsBody, counts: () => store.filterCounts("projects") },
	automations: { Add: AutomationsAdd, Body: AutomationsBody, counts: automationCounts },
};

export { AgentConversations } from "./agents.tsx";
export { ConversationRow, Title } from "./rows.tsx";
