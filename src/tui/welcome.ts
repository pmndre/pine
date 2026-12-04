import { c } from "./theme.ts";

/** What the welcome offers to try, as the Pine app does: an agent that listens for something, made by main. */
export const TRY_EVENTS = "Make an agent that tells me about each new file in Downloads.";

/**
 * pine's welcome, at the top of the main agent's main conversation, as the Pine app shows it
 * (desktop/src/WelcomeLetter.tsx) in the terminal's words. pine wrote it, not a model, and it is no
 * part of what the model reads.
 */
export function welcome(main: string, problem: string | undefined, home: string): string {
	const lines = [c.bold("Welcome to pine!"), ""];
	if (problem) lines.push(`${c.yellow(c.bold("Connect a model first:"))} sign in to a subscription with pine login <provider> in another terminal, or add a model server of your own with pine model add.`, "");
	lines.push(
		`Let ${c.bold(main)} set pine up for you. Think of it as pine's administrator, and ask it whenever you're unsure about anything. In pine, agents come first: ask ${c.bold(main)} to create new agents for coding, work, automation, chat, or whatever else you need.`,
		"Your first session always stays. Other sessions are cleaned up over time unless you pin them.",
		`Chat, code, work in a folder (/folder), or let agents react to events while you're away. Try: ${c.cyan(TRY_EVENTS)}`,
		`Agents browse with pine's built-in browser. To let them work in your Chrome or Brave with your logins too: ${c.cyan("pine chrome install")}`,
		`Everything lives in ${home}, though telling ${c.bold(main)} is usually enough.`,
	);
	return lines.join("\n");
}
