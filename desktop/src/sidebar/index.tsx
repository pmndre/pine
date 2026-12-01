import type { ComponentType } from "react";
import type { Lens } from "../lenses.ts";
import { AgentsAdd, AgentsBody, AgentsHeader } from "./agents.tsx";
import { AllAdd, AllBody, AllHeader } from "./all.tsx";
import { AutomationsAdd, AutomationsBody, AutomationsHeader } from "./automations.tsx";
import { ProjectsAdd, ProjectsBody, ProjectsHeader } from "./projects.tsx";

export interface LensView {
	Header: ComponentType;
	Add: ComponentType;
	Body: ComponentType;
}

export const LENS_VIEW: Record<Lens, LensView> = {
	agents: { Header: AgentsHeader, Add: AgentsAdd, Body: AgentsBody },
	all: { Header: AllHeader, Add: AllAdd, Body: AllBody },
	projects: { Header: ProjectsHeader, Add: ProjectsAdd, Body: ProjectsBody },
	automations: { Header: AutomationsHeader, Add: AutomationsAdd, Body: AutomationsBody },
};

export { AgentConversations } from "./agents.tsx";
export { ConversationRow, Title } from "./rows.tsx";
