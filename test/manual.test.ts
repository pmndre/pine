import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import path from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import { chapter, chapters, createManual, loadManual, lookUp, partsOf, pineManual, showRead, showSearch, stem } from "../src/manual.ts";
import { harness, mockMsg } from "./support/harness.ts";

const run = promisify(execFile);
const CLI = path.resolve(import.meta.dirname, "../src/cli.ts");
const DOCS = path.resolve(import.meta.dirname, "../docs");

test("manual: a file is cut into a part per heading and a part per row that describes a named thing", () => {
	const parts = partsOf(
		"demo",
		"---\nname: demo\n---\n\n# Demo\n\nIntro.\n\n## Keys\n\n| Key | Default | Meaning |\n|---|---|---|\n| `bashTimeoutSec` | `300` | Longest shell command. |\n| plain | x | not a named thing |\n\n```md\n## not a heading\n```\n\n### Deeper\n\nText.\n\n## Keys\n\nAgain.\n",
	);
	assert.deepEqual(parts.map((p) => [p.id, p.kind, p.path.join(" › ")]), [
		["demo", "section", "Demo"],
		["demo#keys", "section", "Demo › Keys"],
		["demo#keys/bashtimeoutsec", "row", "Demo › Keys › bashTimeoutSec"],
		["demo#deeper", "section", "Demo › Keys › Deeper"],
		["demo#keys-2", "section", "Demo › Keys"],
	]);
	assert.equal(parts[2].text, "`bashTimeoutSec`\nDefault: `300`\nMeaning: Longest shell command.");
	assert.ok(parts[1].text.includes("## not a heading"), "a heading inside a code block is text");
	assert.deepEqual(parts[1].children, ["demo#deeper"]);
	assert.deepEqual(["subscribes", "subscribed", "subscribing", "subscribe"].map(stem), ["subscrib", "subscrib", "subscrib", "subscrib"]);
	assert.deepEqual(["schedules", "scheduled", "scheduling", "policies", "boxes"].map(stem), ["schedul", "schedul", "schedul", "policy", "box"]);
});

test("manual: questions in an agent's own words find the part of pine's manual that answers them", () => {
	const manual = createManual(loadManual(DOCS));
	assert.ok(manual.parts.length > 300, `${manual.parts.length} parts`);
	// What the agent is shown: the `manual` tool gives 6 parts for one question and 4 for each of several
	// (`showSearch`), so an answer among the first 4 is found. Asking for less would hold every question
	// to the ranking of all the others, and a sentence added anywhere in docs/ could push one out.
	const top = (q: string, n = 4) => manual.search(q, n).hits.map((h) => h.id);
	// [what is asked, a part that must be among the first four]
	const cases: Array<[string, RegExp]> = [
		["telegram pairing code", /^source-types#telegram$/],
		["the mcp server wants me to log in but the login page never opened in my browser", /^mcp#a-page-a-sandboxed-program-opens/],
		["have an agent do something every time pine starts up after a reboot", /^events#(when-pine-starts|schedules)/],
		["can an agent that is not the main one add a route on a board or on its own finished tasks", /^events#an-agent-s-own-routes/],
		["let the helper agent react to my own event house/door that I publish with pine emit", /^(events#the-listen-list|events#an-agent-s-own-routes|configuration#.*listen)/],
		["one save in my editor wakes the agent several times, how do I make it act once when I am done", /^sources#how-often-the-agent-is-woken/],
		["should I use throttle or debounce for a folder that many files are copied into", /^sources#(how-often-the-agent-is-woken|in-the-configuration\/(throttle|debounce))/],
		["the agent misses clicks, every second event is lost", /^sources#(how-often-the-agent-is-woken|in-the-configuration\/throttle)/],
		["five alerts fired at once from a webhook, does the agent see all of them or only one", /^sources#(how-often-the-agent-is-woken|in-the-configuration\/(throttle|debounce)|what-the-agent-is-woken-with)/],
		["where can I read the documentation myself in the app", /^desktop#the-manual$/],
		["save a half written message for later and write something else first", /^desktop#stashing-a-message$/],
		["the app's side bar only lists one agent, how do I see another agent's conversations", /^desktop#the-window/],
		["how do I see which of my other agents needs me or failed while the side bar shows one agent", /^desktop#the-window/],
		["I have fifty agents, how do I find one in the switcher", /^desktop#the-window/],
		["show the conversations of just two of my agents in the side bar", /^desktop#the-window/],
		["what are the little avatars with dots and the +3 at the top of the side bar", /^desktop#the-window/],
		["show only unread conversations in the app's side bar", /^desktop#the-window/],
		["group the side bar's conversations by agent instead of by day", /^desktop#the-window/],
		["show all conversations of all agents in one list sorted by time in the app", /^desktop#(the-window|lens)/],
		["where in the app's side bar do I see the worktrees of a project", /^desktop#(the-window|lens)/],
		["group the side bar's conversations by project folder", /^desktop#(the-window|lens)/],
		["rename an agent or change its color in the app without switching the side bar to it", /^desktop#/],
		["where did the app's right click menu on an agent go", /^desktop#/],
		["give a project folder a shorter name in the app's side bar", /^desktop#/],
		["sort the app's side bar by name instead of by last used", /^desktop#/],
		["delete many conversations at once in the app", /^desktop#/],
		["look at pine's own configuration files in the app without a terminal", /^(desktop#|configuration#|overview#)/],
		["give a conversation I had with one agent to another agent to continue", /^(agents#moving-a-conversation-to-another-agent|desktop#|api#)/],
		["drag several conversations into a group in the app's side bar", /^desktop#/],
		["add a schedule or a source from the app's side bar without opening Settings", /^desktop#(the-window|lens)/],
		["where in the app do I see the schedules and routes one agent made for itself", /^desktop#settings/],
		["my owner typed a message instead of picking one of the answers I offered", /^(agents#when-the-agent-asks-you-something|agents#a-message-while-the-agent-works|desktop#when-the-agent-asks-you-something|setup)/],
		["turn off the card that shows an agent's questions above the input", /^desktop#/],
		["how do I answer an agent's question", /^(agents#when-the-agent-asks-you-something|desktop#when-the-agent-asks-you-something|setup)/],
		["the agent asked me several questions, how do I say which one my answer is for", /^(tui|desktop)#when-the-agent-asks-you-something/],
		["quote one of the agent's questions in my reply", /^desktop#quoting-part-of-a-conversation/],
		["install the mac app with brew", /^desktop#getting-it/],
		["pair my browser with a pull request preview of the web client instead of the usual service", /^desktop#(for-contributors|without-scanning-a-code)/],
		["does a question time out", /^(agents#when-the-agent-asks-you-something|tui#when-the-agent-asks-you-something|configuration#|security#4-taint-and-approvals)/],
		["only wake the agent for mail that is probably urgent, as a number I can filter on", /^events#typed-questions/],
		["a decision model service that answers with a probability instead of text", /^(events#typed-questions|configuration#decision-models)/],
		["set up jev with my typesafe key", /^configuration#decision-models/],
		["here is my brave search api key, make the agents search with it", /^mcp#a-key-for-brave-or-keenable/],
		["I bought a key for Brave Search, how does pine use it without editing files", /^mcp#a-key-for-brave-or-keenable/],
		["which search engine should I use for recent news", /^mcp#search-engines/],
		["difference between brave keenable and duckduckgo search", /^mcp#search-engines/],
		["web search keeps failing with too many requests", /^mcp#search-engines/],
		["use the decision model pinecone serves on my mac for a route", /^(configuration#decision-models|events#typed-questions)/],
		["test a route without waiting for a real event", /^events#trying-a-route/],
		["react to each click on my page with a script instead of waking the agent", /^(events#running-a-script|interfaces)/],
		["can the agent use bold text and formatting in telegram messages, markdown", /^source-types#telegram$/],
		["why do questions of one agent show up in the telegram bot of another agent", /^source-types#telegram$/],
		["the agent asks me to pick several things, how do I tick more than one in the terminal", /^tui#when-the-agent-asks-you-something$/],
		["the agent asked me a question in the terminal, can I answer with the number of an answer", /^tui#when-the-agent-asks-you-something$/],
		["answer a question with several choices from telegram", /^source-types#telegram/],
		["my schedule asked me something while I was away, how do I reply from my phone", /^source-types#telegram/],
		["how do sub-agents know which of them looks at which file", /^boards(#a-pool-of-sub-agents)?$/],
		["ten agents on one project: how do they share what they found", /^boards/],
		["more than four sub-agents at once", /^boards#a-pool-of-sub-agents$/],
		["i wrote while the agent was working and it ignored my message", /^(agents#a-message-while-the-agent-works|operations#.*tasks-id-now)/],
		["let more sub-agents work at the same time", /^(configuration#.*maxsubagents|setup#.*maxsubagents|boards#a-pool-of-sub-agents|agents#sub-agents)/],
		["how many agents can work at the same time", /^(configuration#.*maxconcurrentruns|setup#.*maxconcurrentruns)/],
		["split a job into more than a hundred tasks", /^(configuration#.*maxpooltasks|setup#.*maxpooltasks|boards#a-pool-of-sub-agents)/],
		["log pine in to my Claude subscription for me", /^(setup#.*sign|SKILL)/],
		["the MCP server says unauthorized, can you log it in", /^(setup#.*sign|mcp|SKILL)/],
		["tell all sub-agents of a pool the same thing before they start", /^boards#a-pool-of-sub-agents$/],
		["have sub-agents do the tasks i was given on the global board", /^(boards#a-pool-of-sub-agents|agents#.*ids)/],
		["create two new sub-agents for this work", /^(agents#sub-agents|setup#creating-an-agent)/],
		["an agent made its own copy of the board instead of using the shared one", /^boards#which-boards-there-are$/],
		["a board that every agent can use", /^boards#which-boards-there-are/],
		["a sub-agent of the pool cannot decide something and asks a question", /^boards#(the-agent-stays-in-the-loop|a-pool-of-sub-agents)/],
		["have a second sub-agent check the first one's work", /^boards#(a-check-after-the-work|a-pool-of-sub-agents)/],
		["board_answer", /^(boards#the-tools\/board-answer|setup#the-tools\/boards)/],
		["have a team of agents work on one big job together", /^(boards#a-swarm|agents#a-swarm|tui#swarms)/],
		["/swarm", /^(boards#a-swarm|agents#a-swarm|tui#swarms|tui#.*swarm)/],
		["the agent should coordinate sub-agents instead of doing the work itself", /^(boards#a-swarm|agents#a-swarm|tui#swarms)/],
		["how many rounds does a swarm get", /^(configuration#.*swarmrounds|boards#a-swarm)/],
		["my local model can only handle two requests at once", /^(configuration#|operations#)/],
		["see the tasks of a board in the terminal", /^(tui#.*board|tui#commands\/board|boards#)/],
		["have a different model check the swarm's answer", /^(configuration#.*checker|boards#a-swarm|setup#.*checker)/],
		["tasks that have to wait until other tasks are finished", /^(boards#stages|boards#the-tools|boards#a-pool-of-sub-agents)/],
		["a critic that scores the result and it is redone until it passes", /^boards#(a-check-after-the-work|a-check-of-the-whole|a-swarm)/],
		["what happens when the check of a task fails", /^boards#a-check-after-the-work/],
		["check the whole result at the end by somebody who did not do the work", /^boards#(a-check-of-the-whole|a-swarm)/],
		["a sub-agent ends its answer with a question", /^boards#the-agent-stays-in-the-loop$/],
		["delete a board", /^(boards#the-tools\/board-remove|setup#the-tools\/boards)/],
		["how do I get rid of a board my agent made", /^boards#(the-tools\/board-remove|which-boards-there-are)/],
		["is a pool worth it or should I use plain sub-agents", /^boards#when-a-pool-pays-and-what-it-costs$/],
		["how many tokens do boards cost", /^boards#when-a-pool-pays-and-what-it-costs$/],
		["I changed the office view and after an update my changes are gone", /^views($|#)/],
		["a task stays taken after the agent crashed", /^boards#nothing-stays-taken$/],
		["wake an agent when somebody posts a task", /^boards#events-of-a-board/],
		["how do agents talk to each other", /^boards/],
		["board_claim", /^boards#the-tools\/board-claim$/],
		["stop the agents from introducing themselves", /^(agents#meeting-an-agent|configuration#.*defaults-introduce|setup#.*defaults-introduce)/],
		["why did my new agent say hello before answering", /^agents#meeting-an-agent/],
		["what was in pine's welcome message", /^(agents#meeting-an-agent|desktop#the-first-start)/],
		["I signed in to a subscription, which model do the agents use now", /^(desktop#the-first-start|operations|tui#models-to-try-it-with)/],
		["put my coding chats into folders so the list stays tidy", /^agents#groups-of-conversations/],
		["group the okapi conversations together", /^(agents#groups-of-conversations|setup#conversations-and-tabs)/],
		["delete a whole group with its conversations", /^(agents#groups-of-conversations|setup#conversations-and-tabs)/],
		["start the daemon from a desktop app and get its token", /^commands($|#a-ui-of-its-own|#pine-service)/],
		["how do I see which pine daemons are running on my computer", /^commands($|#pine-list)/],
		["kill every pine process that is still running", /^commands($|#pine-killall)/],
		["change a setting over the control api from a script", /^api($|#setting-pine-up-through-the-control-api)/],
		["save a file from an editor through the daemon", /^(api#setting-pine-up-through-the-control-api\/post-agents-id-view-write|security#3-the-sandbox|coding#from-a-script)/],
		["sign in to a model provider from another program", /^api#setting-pine-up-through-the-control-api/],
		["I restarted my llama server with a bigger context window, how does pine know", /^setup#setting-up-a-model/],
		["my server loaded another model but pine does not show it", /^(setup#setting-up-a-model|operations#problems)/],
		["turn off thinking for one of my local models", /^(setup#setting-up-a-model|configuration#thinking-levels)/],
		["only one request at a time to the model on my laptop", /^(setup#setting-up-a-model|configuration#.*limits-models)/],
		["which models does my llama server have that pine does not know about", /^setup#(setting-up-a-model|.*\/models$)/],
		["configure_model", /configure-model$/],
		["remove_model", /remove-model$/],
		["alert my owner unattended without approval for each message", /^sources#telling-you-needs-no-approval$/],
		["send a photo or a video clip to my owner on telegram", /^sources#a-picture-or-a-video-with-the-message$/],
		["camera events pile up in my conversation and the context grows", /^sources#a-fresh-conversation-for-every-event$/],
		["what did another agent say in its chat", /^setup#conversations-and-tabs/],
		["open a tab for my owner on a conversation", /^setup#conversations-and-tabs/],
		["close a tab from a tool call", /^setup#conversations-and-tabs/],
		["remove_conversation", /^setup#conversations-and-tabs\/remove-conversation$/],
		["why does the model read the whole conversation again when I switch to another tab", /^(agents#what-the-model-server-keeps|operations#problems)/],
		["the first answer in a new conversation takes long", /^(agents#what-the-model-server-keeps|operations#problems)/],
		["the tools take too many tokens of the prompt, how do I make it smaller", /^(agents#how-tools-are-declared|operations#problems)/],
		["I do not have a tool called add_source, only pine_sources", /^(agents#how-tools-are-declared|pine#if-you-are-an-agent-running-inside-pine)/],
		["llama.cpp slots", /^agents#what-the-model-server-keeps/],
		["warmSlots", /limits-warmslots$/],
		["slotPages", /limits-slotpages$/],
		["I have more conversations than the model server has slots, is each read again", /^(agents#what-the-model-server-keeps|operations#problems)/],
		["can I talk to pine instead of typing", /^(tui|desktop)#(dictating-a-message|commands|keys)/],
		["is there an app with a window instead of the terminal", /^desktop/],
		["getting started with pine", /^desktop#onboarding/],
		["how do I get started", /^desktop#onboarding/],
		["set pine up", /^desktop#onboarding/],
		["pine did not find the Ollama running on my computer", /^setup#a-model-server-on-this-computer/],
		["the app opened a setup conversation, what is it", /^desktop#onboarding/],
		["what is Onboarding", /^desktop#onboarding/],
		["I typed in setup and it says there is no model yet to answer that", /^desktop#onboarding/],
		["how do I search my old sessions for something that was said", /^desktop#finding-a-conversation/],
		["the Pine app keeps forgetting the ssh server I entered", /^desktop#environments/],
		["how do I reply to one sentence of the agent's answer in the app", /^desktop#quoting-part-of-a-conversation/],
		["put two conversations side by side in the app", /^desktop#groups-of-tabs/],
		["where did the browser panel go in the Pine app", /^desktop#(the-browser|groups-of-tabs|the-window)/],
		["a site refuses the agent's browser, can it use my real chrome where I am logged in", /^mcp#your-own-browser/],
		["hand the agent a tab I already have open in brave", /^mcp#your-own-browser/],
		["pine chrome", /^(mcp#your-own-browser|commands#)/],
		["my owner wants me to move the mouse cursor on the page in their browser, how do I do that without moving their real mouse", /^mcp#your-own-browser/],
		["when it starts pine asks me to download a browser or to get an extension, where does that come from and how do I say not now", /^desktop#the-first-start/],
		["how do I search the settings in the Pine app for a setting whose name I know", /^desktop#settings/],
		["where did the list of conversations go when I made the pine window narrow, to put it beside another app", /^desktop#the-window/],
		["close the other tabs in the app; does a conversation go away with its tab", /^desktop#the-window/],
		["move between the tabs of the pine app with the arrow keys instead of clicking", /^desktop#the-window$/],
		["the gear and folder buttons beside an agent in the side bar only show when I hover, can I reach them with the keyboard", /^desktop#the-window$/],
		["pull a tab out of the pine app into its own window, like in chrome", /^desktop#multiple-windows/],
		["is there a settings panel where I can change pine's configuration by clicking", /^desktop#settings/],
		["an editor to change a file myself beside the conversation", /^desktop#the-code-panel-and-the-editor/],
		["how do I rename or delete several files in the side panel, can I select more than one", /^desktop#files/],
		["search for a word inside the files of my project, not just file names", /^desktop#(files|the-code-panel-and-the-editor)/],
		["can I run the commands the agent gives me with a play button", /^desktop#the-terminal/],
		["where do I type shell commands myself in the Pine app", /^desktop#the-terminal/],
		["does the mac app start pine or do I have to start it first", /^desktop#the-daemon-started-or-reused/],
		["the mac app says an older pine runs, the one I started in a terminal", /^desktop#the-daemon-started-or-reused/],
		["can I use pine on my phone", /^mobile/],
		["where do I download pine for Android", /^mobile#getting-it/],
		["how do I install pine on my iPhone", /^mobile#(getting-it|on-an-iphone)/],
		["install the iphone app without a computer or a cable", /^mobile#on-an-iphone-from-testflight/],
		["where is the testflight link for pine", /^mobile#on-an-iphone-from-testflight/],
		["I moved from AltStore to TestFlight and my server refuses the phone", /^mobile#(the-phone-s-key|on-an-iphone-from-testflight)/],
		["does the iphone app collect any data about me", /^mobile#(privacy|what-the-app-is-careful-about)/],
		["the app on my iphone stopped opening after a week", /^mobile#on-an-iphone-sideloaded/],
		["I reinstalled the app with another Apple ID and my server refuses me", /^mobile#the-phone-s-key/],
		["the phone app shows a key, where do I add it on my server", /^mobile#the-phone-s-key/],
		["the app on my phone says the host key of my server changed", /^mobile#the-machine-s-host-key/],
		["how do I reach the computer at home from my mobile when I am out", /^mobile#making-a-machine-reachable/],
		["where do I download the mac app, and do I have to install node first", /^desktop#getting-it/],
		["I only installed the app, how do I get the pine command in my shell", /^desktop#pine-in-a-terminal/],
		["how do I log out of the machine I'm connected to in the browser without forgetting it", /^(desktop#environments-the-pine-of-another-machine|web#using-it)$/],
		["the app says it could not load the agents of my server, what now", /^desktop#environments-the-pine-of-another-machine$/],
		["does the mac app tell me when there is a newer version, or do I have to look myself", /^desktop#a-newer-version/],
		["check for updates", /^desktop#a-newer-version/],
		["will restarting the app for an update cut off my agents while they work", /^desktop#a-newer-version/],
		["does the pine app install a new release by itself or do I drag it in place", /^desktop#a-newer-version/],
		["the browser in the app is empty, how do I get back to the page my agent had open", /^desktop#the-browser/],
		["can I watch the page the agent has open inside the app, and click in it myself", /^desktop#(the-browser|the-code-panel-and-the-editor)/],
		["log in to a site for the agent in the mac app without a second window", /^(desktop#the-browser|mcp#)/],
		["make a web page with buttons my owner can click, and be told what was clicked", /^interfaces/],
		["build a user interface for my owner in the browser", /^interfaces/],
		["play tic tac toe with my owner in the browser, how do I get their moves", /^interfaces/],
		["my page server ends with listen EPERM", /^interfaces#the-steps/],
		["WebSocket connection failed: Establishing a tunnel via proxy server failed", /^(operations#problems|interfaces#the-steps|mcp#)/],
		["my page cannot reach its websocket server on another port in the browser", /^(operations#problems|interfaces#the-steps|mcp#)/],
		["I installed the mac app, how do I use my ChatGPT or Claude subscription with it", /^desktop#the-first-start/],
		["sign in with my Gemini subscription or Antigravity", /^operations#choosing-a-model/],
		["the app says the browser for the web tools is not on this Mac", /^(desktop#the-first-start|desktop#settings|operations#problems)/],
		["my agent says its model cannot answer because the claude command is missing", /^(desktop#the-first-start|operations#problems)/],
		["try the beta before it is released", /^operations#trying-a-version-before-it-is-released/],
		["use the app with pine running on my server over ssh", /^desktop#environments/],
		["switch the window between the pine on my laptop and the one on a remote machine", /^desktop#environments/],
		["open the terminal ui on the pine running on my server, from my laptop", /^(tui#the-pine-of-another-machine|commands#pine---ssh)/],
		["voice input does not work on linux", /^tui#dictating-a-message/],
		["how many tokens per second does my model make, and how fast does it process the prompt", /^tui#(how-fast-the-model-is|what-a-model-thinks)/],
		["when I send a message the conversation jumps and my message goes to the top", /^(configuration#identity-and-model|setup#changing-and-removing-an-agent|desktop#)/],
		["keep my message at the bottom and follow the answer like a terminal", /^(configuration#identity-and-model|setup#changing-and-removing-an-agent|desktop#)/],
		["show initials on an agent's avatar instead of its first letter", /^(configuration#identity-and-model|setup#changing-and-removing-an-agent|desktop#)/],
		["how do I give an agent its own colour", /^(setup#(changing-and-removing-an-agent\/color|changing-and-removing-an-agent|creating-an-agent)|configuration#.*color)/],
		["my owner wants an agent deleted together with its folder", /^(setup#(changing-and-removing-an-agent|the-main-agent-administers-pine|the-tools)|pine#if-you-are-an-agent-running-inside-pine)/],
		["give another agent a different model and let it read a folder", /^setup#(changing-and-removing-an-agent|the-main-agent-administers-pine|the-tools)/],
		["set up a schedule for another agent instead of for myself", /^setup#(the-main-agent-administers-pine|the-tools|who-can-set-up-what)/],
		["add a rule that wakes an agent only when the door opens while nobody is home", /^(events#|setup#routes)/],
		["remove an agent from the command line", /^(operations#|setup#changing-and-removing-an-agent)/],
		["my owner wants to rename the books agent to ledger", /^setup#(renaming-an-agent|the-tools)/],
		["what does an agent that delegates see about the other agent", /^agents#handing-work-to-another-agent/],
		["change what an agent is for", /^setup#(changing-and-removing-an-agent|the-main-agent-administers-pine)/],
		["update an agent's settings from the command line", /^(setup#(the-main-agent-administers-pine|changing-and-removing-an-agent)|commands)/],
		["my owner was asked to let me read a folder although I never asked for it", /^(security#(when-a-call-needs-something-outside|modes-how-much-an-agent-does-without-asking)|operations#problems)/],
		["ls says no such file for a folder in my owner's home that I wrote with ~", /^(security#when-a-call-needs-something-outside|operations#problems)/],
		["a command was refused a file it did not name, what happens then", /^security#when-a-call-needs-something-outside/],
		["why was my owner asked before I could save a note in my memory after reading a web page", /^security#(its-own-memory-and-instructions-after-outside-content|4-taint-and-approvals)$/],
		["a sub-agent was not allowed to change MEMORY.md", /^security#its-own-memory-and-instructions-after-outside-content$/],
		["how do I turn off the question pine asks itself when a command needs a folder outside the sandbox", /^(configuration#pine-json|security#when-a-call-needs-something-outside)/],
		["how do I see what the model was thinking before it answered", /^tui#what-a-model-thinks/],
		["the conversation is cluttered with tool calls, can they be collapsed so that I only see the answer", /^tui#the-tool-calls-of-a-turn/],
		["after the answer came the tool calls are gone and there is only one line, how do I see them again", /^tui#(the-tool-calls-of-a-turn|mouse)/],
		["while the agent works I want to see every tool call it makes, not only the last few", /^(tui#the-tool-calls-of-a-turn|configuration#.*toolcalls|setup#.*toolcalls)/],
		["hide the tool calls while the agent is working and only show the summary line", /^(tui#the-tool-calls-of-a-turn|configuration#.*toolcalls|setup#.*toolcalls)/],
		["a long message takes up the whole screen, can it be folded away", /^tui#folded-parts-of-an-answer/],
		["collapsible section in my answer that my owner can expand", /^(tui#folded-parts-of-an-answer|agents#)/],
		["the context window is nearly full, how do I shorten the conversation", /^tui#(commands|mouse)/],
		["save the conversation as a file", /^tui#commands/],
		["keep track of the steps of a long task so I do not lose my place", /^(setup#the-tools|tui#the-agent-s-list-of-steps)/],
		["let my owner choose between two options before I go on", /^(setup#the-tools|tui#when-the-agent-asks)/],
		["can the agent only propose what it would do, without changing any file yet", /^(tui#modes|security#|configuration#)/],
		["how do I point the agent at one file and a few lines of it", /^tui#pointing-at-a-file/],
		["tell me with a sound when the agent has finished", /^tui#commands/],
		["open the browser so my owner can see it and log in", /^mcp#seeing-the-browser/],
		["does my agent see the usage notes an mcp server sends when it connects", /^mcp#/],
		["is the browser headless", /^mcp#(seeing-the-browser|bundled-browser)/],
		["remind me every morning at seven", /^events#(ask-the-agent|in-the-files|schedules)/],
		["cron job", /^(events#|operations#coming-from-openclaw)/],
		["set a reminder in 20 minutes", /^events#ask-the-agent/],
		["bashTimeoutSec", /^configuration#.*bashtimeoutsec$/],
		["bashtimeoutsec", /^configuration#.*bashtimeoutsec$/],
		["add_schedule", /add-schedule$|^events#ask-the-agent/],
		["who may set something up for all agents", /^setup(#who-can-set-up-what|#three-scopes)?$|^sources#ask-the-agent$/],
		["where do passwords and tokens go", /^sources#secrets|^configuration#secrets/],
		["watch a website for a price", /^source-types#http$/],
		// The types beyond the everyday ones, asked for by what they are for.
		["which kind of source do I need for a service or a device", /^source-types#(which-type-for-what|which-type-for-which-service|source-types)/],
		["tell my owner when a project on github publishes a new release", /^source-types#(feed|which-type-for-which-service)/],
		["rss", /^source-types#(feed|which-type)/],
		["be told when somebody adds or moves an appointment in a shared calendar", /^source-types#calendar/],
		["remind my owner ten minutes before a meeting from their calendar", /^(source-types#(calendar|which-type-for-what|what-there-is-no-type-for)|events#)/],
		["the price is inside a span with a class, how do I watch just that", /^source-types#(one-element-of-a-page|http)/],
		["the price only shows up after the page has loaded, and the source finds nothing", /^source-types#(a-page-that-a-script-fills-in|http|one-element-of-a-page)/],
		["watch a website that is built with javascript", /^source-types#/],
		["only wake me when the price is below 500", /^(source-types#(an-amount-as-a-number|http)|sources#being-woken-only-for-what-counts)/],
		["the api wants a POST with a graphql query", /^source-types#(several-fields-and-an-address-that-is-asked-with-post|http)/],
		["get push notifications from ntfy into an agent", /^source-types#(stream|what-a-stream-reaches|which-type-for-which-service)/],
		["a websocket that needs a login message after connecting", /^source-types#(stream|what-a-stream-reaches)/],
		["receive github webhooks on a machine that has no public address", /^(source-types#(stream|what-a-stream-reaches|which-type-for-which-service|webhook)|events#webhooks)/],
		["tell me when my boss writes in slack", /^source-types#slack/],
		["a slack message refers to something said earlier in the thread, how do I see what", /^(source-types#(reading-what-was-written-before|slack)|sources#reading-through-a-source)/],
		["can I read the history of a slack channel or a direct conversation", /^(source-types#(reading-what-was-written-before|slack)|sources#reading-through-a-source)/],
		["read_source", /read-source$|^sources#reading-through-a-source|^source-types#reading-what-was-written-before/],
		["be told when somebody writes to me personally or tags me in slack", /^source-types#slack/],
		["wake me only for slack messages that mention me, not for the others", /^(source-types#slack|sources#being-woken-only-for-what-counts)/],
		["which scopes does the slack app need and what is the xapp token", /^source-types#slack/],
		["my laptop was asleep, did I miss slack messages that were written meanwhile", /^source-types#(after-a-time-without-a-connection|slack)/],
		["slack was disconnected for a while, is what came in during that time complete or incomplete", /^source-types#(after-a-time-without-a-connection|slack)/],
		["messages in an encrypted matrix room do not arrive", /^source-types#matrix/],
		["discord closes the connection, something about message content intent", /^source-types#discord/],
		["the bot on our zulip never notices when somebody mentions it", /^source-types#zulip/],
		["tell me when an email from my bank arrives", /^source-types#(mail|which-type)/],
		["does watching my inbox mark messages as read", /^source-types#mail/],
		["my NAS can only send email notifications", /^source-types#(smtp|which-type-for-which-service)/],
		["get the log of my router or firewall", /^source-types#(syslog|which-type)/],
		["my camera detects a person, can it tell pine without uploading a picture", /^source-types#(onvif|which-type)/],
		["read the power of my solar inverter over the network", /^source-types#(modbus|which-type)/],
		["my arduino prints temperatures over usb, can pine read them", /^source-types#(serial|which-type)/],
		["is my phone at home", /^source-types#(presence|which-type)/],
		["do something when the laptop is unlocked or runs on battery", /^source-types#(system|which-type)/],
		["follow a log file and wake me for every line that says error", /^source-types#(following-a-command-that-keeps-running|command|which-type)/],
		["docker events", /^source-types#(following-a-command-that-keeps-running|which-type)/],
		["perMinute", /perminute$/],
		["can the agent write an email, and to whom", /^source-types#mail/],
		["my mailbox is at outlook.com and the password is refused", /^source-types#(mail|a-microsoft-mailbox-signing-in-instead-of-a-password|which-type-for-which-service)/],
		["sign in to an Outlook mailbox", /^source-types#(a-microsoft-mailbox-signing-in-instead-of-a-password|mail)/],
		["clientId", /clientid$|^source-types#a-microsoft-mailbox/],
		["the camera uploaded a video and I cannot open the file", /^sources#files-a-source-received$/],
		["why is the clip not shown to me like the picture", /^(sources#files-a-source-received|source-types#ftp)$/],
		["access to uploads in pine's data folder blocked", /^sources#files-a-source-received$|^security#/],
		["run a command again and again to check disk space", /^source-types#command$/],
		["device with its own protocol new kind of source", /^sources#(a-source-type-of-your-own|ask-the-main-agent)/],
		["what counts as outside content", /^security#|^sources#trust|^configuration#pine-json\/security-taint/],
		["approval dialog always allow in this conversation", /^(security#4|tui#approvals)/],
		["clicking allow for every single skill, can I confirm them all at once", /^(tui#several-at-once|tui#approvals|desktop#|security#4)/],
		["write down how to do something as a skill", /^agents#(skills|ask-the-agent)/],
		["how does one agent get pictures or documents that another agent keeps", /^agents#files-between-agents|^setup#give_files/],
		["can agents exchange files, the other agent's workspace is closed", /^agents#files-between-agents|^setup#give_files|^agents#problems/],
		["can an agent edit its own skills, or keep a folder of skills in its workspace that it updates itself", /^agents#(two-kinds-of-skills|a-skill-folder)|^setup#add_skill/],
		["which kind of skill is safer, one that stays fixed or one the agent changes", /^agents#(two-kinds-of-skills|a-skill-folder)/],
		["my skill does not show up in the list and could not be loaded", /^agents#(a-skill-that-cannot-be-loaded|skills|troubleshooting)/],
		["install a plugin from npm that gives agents more tools", /^extensions#/],
		["which plugins are installed", /^extensions#/],
		["sub-agents in parallel", /^agents#sub-agents/],
		["run a helper on a different model than my own", /^agents#sub-agents/],
		["give a sub task to a bigger model with more reasoning", /^agents#sub-agents/],
		["can a sub-agent ask my owner for permission", /^(agents#sub-agents|security#)/],
		["which models can I use", /^(setup#|agents#sub-agents)/],
		["hand work to another agent", /^agents#handing-work-to-another-agent/],
		["where do I see all my agents and what they are doing at a glance", /^(desktop#the-view|views#)/],
		["the pixel office building with little robots for the agents", /^(desktop#the-view|views#)/],
		["how do I write my own plugin that draws my agents", /^(views|desktop#the-view)/],
		["what can a view script see of my conversations", /^(views|desktop#the-view)/],
		["in the office view a letter with wings flies between two robots, what does that mean", /^desktop#the-view/],
		["what are the starred books and the rack in a robot's room", /^desktop#the-view/],
		["the christmas view with santa and his elves, what is a gumball in the machine", /^desktop#the-workshop/],
		["in the overview, what does a line between two boxes mean", /^desktop#the-overview/],
		["zoom into the overview's board and drag it, and make its camera follow what happens again", /^desktop#the-overview/],
		["a technical view of everything at once: agents, events, mcp servers, skills and their work over time", /^(desktop#the-(overview|view)|views)/],
		["why does the view zoom in and out by itself", /^(desktop#the-view|views)/],
		["my safe agent hands a task to an agent in bypass mode, does that run in bypass", /^agents#handing-work-to-another-agent/],
		["which agents may an agent hand tasks to by default", /^(agents#handing-work-to-another-agent|configuration#working-with-other-agents)/],
		["open a project folder for a conversation", /^coding#a-folder-for-a-conversation/],
		["the agent messed up my files with its last change, how do I get them back the way they were", /^coding#(taking-a-message-back|what-is-restored)/],
		["revert what the agent just did and ask again differently", /^(coding#(taking-a-message-back|what-is-restored)|tui#commands\/undo)/],
		["go back to an earlier message of mine and undo everything after it", /^coding#taking-a-message-back/],
		["/redo", /redo$/],
		["can I fork a chat to try something else without losing the original", /^(agents#branching-a-conversation|tui#.*branch|desktop#)/],
		["try a second way from an earlier point of the conversation without losing the first", /^agents#branching-a-conversation/],
		["/branch", /branch/],
		["two conversations working on the same repository at the same time without getting in each other's way", /^coding#a-worktree-for-a-conversation/],
		["my sub-agents overwrite each other's files when they change the same project", /^(agents#sub-agents|coding#a-worktree)/],
		["merge the work of a worktree back into main", /^coding#(a-worktree|merging)/],
		["/worktree", /worktree/],
		["what is manual auto bypass mode", /^(security#modes|tui#modes)/],
		["mqtt publish to a device", /^(source-types#mqtt|sources#sending-through-a-source)/],
		["poll failed looks back off", /^source-types#looking-again-and-again/],
		["create a new agent", /^(setup#creating-an-agent|agents#creating-an-agent)/],
		["what happens when a conversation is removed", /^(setup#|tui#|agents#sessions)/],
		["connect an mcp server", /^(mcp#|setup#)/],
		["which mcp servers do you have", /^(setup#the-tools|setup#what-an-agent-has|mcp)/],
		["list what I have been given", /^setup#what-an-agent-has/],
		["the server shows as connected but the agent says it does not have its tools", /^(mcp#|setup#the-tools)/],
		["the tool gave a file path but cp says no such file or directory", /^mcp#files-and-pictures-from-a-remote-server$/],
		["copy the file a remote mcp server made into my workspace", /^(mcp#files-and-pictures-from-a-remote-server|setup#the-tools)/],
		["play audio so that I can hear it", /^(tui#|agents#)/],
		["can pine play speech or music", /^(tui#|agents#)/],
		["the animated waveform next to a sound does not show for my mp3", /^(tui#pictures|stack#)/],
		["what do the moving bars beside a playing sound mean", /^tui#pictures/],
		["does the mac app start a voice message from the agent by itself, or do I have to click it", /^desktop#a-sound-in-an-answer/],
		["how do I stop audio that keeps playing in the desktop app", /^desktop#a-sound-in-an-answer/],
		["can I use my VS Code color theme in the app", /^desktop#themes/],
		["how do I make the app light instead of dark", /^desktop#themes/],
		["set a different color scheme", /^desktop#themes/],
		["install a local mcp server with npx command", /^(mcp#adding-a-server|setup#the-tools)/],
		["look at my dev server on localhost in the browser", /^mcp#local-addresses$/],
		["click a button in an application on my mac", /^(computer|mcp#bundled-computer)/],
		["control the desktop and use native programs", /^(computer|mcp#bundled-computer)/],
		["read what a window of TextEdit shows as text", /^computer#(two-ways-to-work|the-tools)/],
		["app_click", /^computer#the-tools\/app-click$/],
		["macos does not let pine operate apps accessibility permission", /^computer#(what-macos-has-to-be-told-once|when-something-does-not-work)/],
		["screen recording permission for screenshots", /^computer#(what-macos-has-to-be-told-once|when-something-does-not-work)/],
		["why does my agent not have the tools to operate apps", /^computer#(who-has-it|when-something-does-not-work)/],
		["how often am I asked before the agent uses an app", /^(computer#what-the-owner-is-asked|security#)/],
		["model cannot see pictures leave out screenshot tools", /^computer#options/],
		["app control on linux", /^(computer|mcp#bundled-computer)/],
		["swift compiler missing xcode command line tools", /^computer#(the-helper-and-what-it-needs|when-something-does-not-work)/],
		["kill operation not permitted cannot stop dev server it started", /^(operations#|security#the-whole-account)/],
		["let the agent work in my other projects and home folder", /^(security#(the-whole-account|3)|configuration#.*scope)/],
		["does the agent lose access to my files after reading a web page", /^(security#|tui#modes)/],
		["why am I asked before the agent runs sudo or a force push", /^(security#(what-asks-you|modes)|tui#modes|operations#problems)/],
		["the agent wants to send a telegram message after a web search and I am asked", /^(security#(what-asks-you|4-taint-and-approvals)|sources#|operations#problems)/],
		["which model decides whether a goal is met", /^(configuration#.*defaults-judge$|agents#goal-mode)/],
		["defaults.mode", /^configuration#.*defaults-mode$/],
		["change another agent's personality and how it sounds", /^(setup#changing-and-removing-an-agent|agents#the-files-an-agent-keeps-itself)/],
		// The mode is what says whether an agent works in a sandbox: asked by somebody who does not know that.
		["switch the sandbox off for an agent", /^(security#(3-the-sandbox|modes)|configuration#containment\/(mode|sandbox)|tui#modes)/],
		["which mode keeps an agent inside its own folders", /^(security#(3-the-sandbox|modes)|tui#modes)/],
		["give another agent my whole account like the main agent has", /^(setup#changing-and-removing-an-agent|security#(the-whole-account|modes|3-the-sandbox)|tui#modes|computer#who-has-it)/],
		["can an agent read pine's .env or token when it has no sandbox", /^security#(the-whole-account|pine-s-own-files-without-a-sandbox)/],
		["pine in docker without a sandbox what happens to the agents", /^(operations#in-a-container|security#(3-the-sandbox|on-linux))/],
		["which servers did the agent leave running and how do I stop them", /^(coding#what-an-agent-left-running|coding#the-code-pane|setup#the-tools|pine#if-you-are-an-agent-running-inside-pine)/],
		["stop_program", /stop-program$/],
		["keep chatting with the agent while its sub-agents run in the background", /^agents#sub-agents/],
		["make my agents never wait for their sub-agents", /^(agents#sub-agents|setup#pine-s-settings\/defaults-subagentwait|configuration#.*subagentwait)/],
		["run a long build without waiting for it to finish", /^coding#commands-in-the-background/],
		["run a command async and be notified when it finishes", /^coding#commands-in-the-background/],
		["command takes longer than the time limit", /^coding#commands-in-the-background/],
		["background", /^coding#commands-in-the-background\/background$/],
		["mcp server needs an api key", /^(mcp#adding-a-server|setup#the-tools)/],
		["a preference for a tool that only one agent should have", /^agents#(where-a-default-or-a-preference-goes|what-holds-for-all-agents|the-files-an-agent-keeps-itself|every-file-that-is-read-as-instructions)/],
		["which markdown files are read into an agent's prompt", /^agents#(every-file-that-is-read-as-instructions|what-an-agent-sees|the-files-an-agent-keeps-itself)/],
		["the difference between the TOOLS.md in pine's home and the one in my workspace", /^agents#(where-a-default-or-a-preference-goes|what-holds-for-all-agents|the-files-an-agent-keeps-itself|every-file-that-is-read-as-instructions)/],
		["the list of steps still says 0 of 6 done although the work is finished", /^(tui#|setup#the-tools)/],
		["the agent wrote a link to the sound file instead of playing it", /^(mcp#files-and-pictures-from-a-remote-server|tui#)/],
		["set a default voice for all agents", /^agents#what-holds-for-all-agents/],
		["a preference that every agent should follow", /^agents#what-holds-for-all-agents/],
		["is there a global instructions file injected into all agents", /^agents#(what-holds-for-all-agents|the-files-an-agent-keeps-itself)/],
		["global AGENTS.md", /^agents#(what-holds-for-all-agents|the-files-an-agent-keeps-itself)/],
		["where do I write which voice to speak with by default", /^agents#(what-holds-for-all-agents|where-a-default-or-a-preference-goes)/],
		["my owner told me a preference for a tool, which file does it go into", /^(agents#(what-holds-for-all-agents|where-a-default-or-a-preference-goes)|pine#if-you-are-an-agent-running-inside-pine)/],
		["cannot write MEMORY.md holds agent instructions outside content", /^(security#(4-taint-and-approvals|what-asks-you)|agents#)/],
		["new mcp tools not visible need a new chat", /^(mcp#adding-a-server|setup#)/],
		["browser refused not reachable local address", /^(mcp#local-addresses|operations#)/],
		// The first words of agents that knew nothing about pine, from runs with puzzles.
		["stretch reminder working days 6 pm recurring", /^events#ask-the-agent/],
		["nag stretch 6 pm every working day reminder", /^events#ask-the-agent/],
		["telegram stranger unknown sender bot owner connected", /^source-types#telegram$/],
		["one-off reminder missed pine not running startup", /^events#(ask-the-agent|in-the-files)/],
		["watcher all agents main agent", /^setup#(who-can-set-up-what|three-scopes)|^sources#ask-the-agent/],
		["shell command timeout default seconds per agent", /^configuration#/],
		["skill single conversation location on disk", /^(setup#what-is-written|agents#)/],
		["code pane open terminal columns beside conversation", /^coding#the-code-pane/],
		["web address watch failed checks unreachable down up", /^source-types#http/],
		["pine schedules list scheduled command", /^(commands|events#ask-the-agent)/],
		["shell command list every skill list scheduled tasks", /^commands/],
		["rename a conversation to a name with spaces and an emoji in it", /^(agents#sessions|setup#conversations-and-tabs|tui#commands\/rename)/],
		["conversation removed renamed sources set up for one conversation", /^setup#(three-scopes|what-is-written|conversations-and-tabs)/],
		["sub-agents helpers run at the same time default concurrency", /^(agents#sub-agents|configuration#working-with-other-agents)/],
		["model runs agent no model named default model", /^(configuration#|setup#setting-up-a-model)/],
		["notify owner phone message away push", /^(source-types#telegram|sources#sending-through-a-source)/],
		["autonomy levels without asking", /^(security#modes|tui#modes)/],
		["drag folder onto terminal window drop", /^(coding#a-folder-for-a-conversation|tui#attachments)/],
		// Goal mode, asked for by somebody who does not know what it is called.
		["make the agent keep working by itself until the job is finished without me saying go on", /^(agents#goal-mode|tui#goals)/],
		["work autonomously towards an objective overnight", /^(agents#goal-mode|tui#goals)/],
		["the agent stops after each step and asks shall I go on", /^(agents#goal-mode|tui#goals|operations#problems)/],
		["who checks whether the objective is reached", /^(agents#goal-mode|tui#goals)/],
		["/goal", /^(agents#goal-mode|tui#goals|tui#commands\/goal)/],
		["limits.goalRounds", /^configuration#.*limits-goalrounds$/],
		["limits.goalIdleRounds", /^configuration#.*limits-goalidlerounds$/],
		// The web client, asked for by somebody who does not know it exists.
		["can I use pine from a browser on another computer", /^web/],
		["reach my pine from a work laptop where I cannot install anything", /^web/],
		["the browser shows a fingerprint SHA256 what do I do with it", /^web#/],
		["where is the key of the browser kept and can a web page steal it", /^web#/],
		["use the web client with a machine on my tailscale network", /^web#a-machine-on-a-tailnet/],
		["the browser cannot reach my mac that is only on tailscale", /^web#a-machine-on-a-tailnet/],
		// The first screen's link to the SSH view: in "The first screen" (Using it), and the official service's row of the paired section.
		["the web page only shows a qr code, where do I type my server's user@host", /^web#(using-it|a-computer-paired-by-qr-code)/],
		// "The relay" row (How it works: SSH end to end, neither key nor token), or the first screen's relay line (Using it).
		["does the official web address relay my ssh connection and can it read it", /^web#(how-it-works|using-it)/],
		// Browser access to the Pine app's pine, asked for by somebody who does not know its name.
		["use pine from my phone without ssh", /^(desktop#(browser-access|from-a-phone-without-ssh)|web#a-computer-paired-by-qr-code)/],
		["scan a qr code on the mac to open my conversations on my phone", /^(desktop#browser-access|web#a-computer-paired-by-qr-code)/],
		["scan a qr code on my computer to open my conversations on my phone", /^(desktop#browser-access|web#a-computer-paired-by-qr-code)/],
		["my phone says your mac does not answer", /^(web#when-a-paired-computer-does-not-answer|desktop#when-a-paired-device-does-not-connect)/],
		["my phone says your computer does not answer", /^(web#when-a-paired-computer-does-not-answer|desktop#when-a-paired-device-does-not-connect)/],
		["my phone cannot connect from mobile data", /^desktop#a-relay-server-of-your-own/],
		["set up a turn server so my phone connects from mobile data", /^desktop#a-relay-server-of-your-own/],
		["remove a phone that can reach my mac", /^desktop#(pairing-a-device|browser-access)/],
		["remove a phone that can reach my computer", /^desktop#(pairing-a-device|browser-access)/],
		["link my phone to pine with a barcode", /^(web#a-computer-paired-by-qr-code|desktop#(pairing-a-device|browser-access)|mobile#pairing-with-a-computer)/],
		// Pairing in the mobile app, asked for by somebody who does not know that the app can pair.
		["connect the android app to my mac by scanning the code instead of typing user@host", /^mobile#(pairing-with-a-computer|how-the-link-reaches-the-app)/],
		["the qr code opens safari and not the pine app on my iphone", /^(mobile#how-the-link-reaches-the-app|web#.*open-in-the-pine-app)/],
		["my android phone opens the scanned code in chrome instead of the app", /^mobile#how-the-link-reaches-the-app/],
		["I deleted my computer in the phone app, can the phone still get in", /^mobile#a-paired-computer/],
		["why does the android app want to see the network state", /^mobile#what-the-app-is-careful-about/],
		["unpair the phone app from my computer", /^(mobile#a-paired-computer|desktop#pairing-a-device)/],
		["the deeplink does not open the android app", /^mobile#how-the-link-reaches-the-app/],
		// Pairing without a code on the same network (ADR 0005), asked for by somebody who does not know it exists.
		["can my phone find my mac on the wifi without scanning a code", /^(mobile#a-computer-on-this-network|desktop#(without-scanning-a-code|from-a-phone-without-ssh|browser-access))/],
		["stop phones on the same network from seeing my computer", /^desktop#(without-scanning-a-code|pairing-a-device|what-the-app-is-careful-about)/],
		["the phone app lists no computer under on this network", /^(mobile#a-computer-on-this-network|desktop#when-a-paired-device-does-not-connect)/],
		// Found while the manual was checked against the code.
		["is a run that a webhook started ever asked about anything", /^security#(2-where-content-came-from-decides-what-it-may-do|modes-how-much-an-agent-does-without-asking)/],
		["can a downloaded file make the conversation count as outside content", /^security#(downloads|4-taint-and-approvals)/],
		["the telegram bot gets no messages, another program reads them", /^source-types#telegram$/],
		["read a serial device on windows", /^source-types#serial/],
	];
	const missed = cases.filter(([q, want]) => !top(q).some((id) => want.test(id))).map(([q]) => `${q} → ${top(q).join(", ")}`);
	assert.deepEqual(missed, []);

	// A row answers by itself; a section with the sentence that matched.
	const key = manual.search("bashTimeoutSec").hits[0];
	assert.match(key.line, /`bashTimeoutSec` · Default: from `defaults` · Meaning: Longest shell command\./);
	assert.match(manual.search("looking again failed look").hits[0].line, /failed look/i);
	// Nothing found is said as what it is, and never as "pine cannot".
	assert.match(showSearch(manual, ["zzzqqq"]), /nothing in the manual has these words\. That does not mean pine cannot do it/);
	assert.equal(manual.search("the of and").hits.length, 0);
	// Reading: a part in full with what lies below it, a long one in pages, a wrong id with what is close.
	const read = showRead(manual, ["source-types#telegram"]);
	assert.ok(read.startsWith("## source-types#telegram   (source-types.md › The types › telegram)") && read.includes("six-digit code"));
	assert.match(showRead(manual, ["configuration#tools-and-extensions/bashtimeoutsec"]), /\(This is one row of a table in configuration#tools-and-extensions\. Read that part for what stands around it\.\)$/);
	assert.match(showRead(manual, ["sources"]), /Parts below this one: sources#a-first-example, sources#configuring-sources/);
	const long = createManual(partsOf("long", `# Long\n\n${Array.from({ length: 300 }, (_, i) => `Paragraph ${i} of a long part.\n`).join("\n")}`));
	assert.match(showRead(long, ["long"]), /^## long   \(long\.md › Long, page 1 of 2\)[\s\S]*\(continues: read long@2\)$/);
	assert.match(showRead(long, ["long@2"]), /page 2 of 2\)[\s\S]*Paragraph 299 of a long part\.$/);
	assert.match(showRead(manual, ["telegram"]), /^## source-types#telegram/, "the last piece of an id is enough when it is the only one");
	assert.match(showRead(manual, ["source-types#telegramm"]), /"source-types#telegramm" is not a part of the manual\. Close to it: [^\n]*source-types#telegram/);
	assert.match(manual.contents(), /^pine: Introduction\n[\s\S]*\nsources: Event sources and subscriptions\n    sources#a-first-example/);
});

test("manual: every agent has it as a tool instead of a skill in its prompt, and pine manual is the same search in a shell", async () => {
	const h = await harness({ pine: { main: "main", sourceTypes: { bell: "./sources/bell.ts" } }, files: { "sources/bell.ts": `export const type = { summary: "a doorbell on the network", options: { type: "object", properties: { url: { type: "string", description: "its address" } }, required: ["url"] } };\nexport default function () {}\n` }, agents: { main: {} } });
	const call = (args: any) => ({ name: "manual", args });
	await h.pine.agents.run({ agent: "main", prompt: mockMsg([{ tools: [call({ search: "telegram pairing code" }), call({ search: ["doorbell", "bashTimeoutSec"] }), call({ read: "source-types#telegram" }), call({})] }]), trust: "owner" });
	const [one, two, read, all] = h.toolResults().slice(-4);
	assert.match(one, /^"telegram pairing code": \d of \d+ parts, the best first\n1\. source-types#telegram /);
	assert.match(two, /"doorbell": [^\n]*\n1\. source-type#bell   \(this pine › bell, registered in this pine\)\n   `bell`: a doorbell on the network · Options: url \(required\): its address/, "what this installation has beyond the manual is found too");
	assert.match(two, /"bashTimeoutSec": [^\n]*\n1\. configuration#/);
	assert.ok(read.startsWith("## source-types#telegram") && all.startsWith("The parts of pine's manual."));
	const req = h.mock.state.requests[0];
	assert.ok(h.toolsOffered(req).includes("manual"));
	assert.ok(!h.system(req).includes("<name>pine</name>"), "the manual is not carried in the prompt");
	assert.ok(h.system(req).length < 9000, `the fixed part of a prompt stays small: ${h.system(req).length}`);
	await h.close();

	const found = await run(process.execPath, [CLI, "manual", "telegram", "pairing"]);
	assert.match(found.stdout, /^"telegram pairing": \d of \d+ parts, the best first\n1\. source-types#telegram /);
	const part = await run(process.execPath, [CLI, "manual", "--read", "source-types#telegram"]);
	assert.ok(part.stdout.startsWith("## source-types#telegram"));
});

test("manual: a person reads it as a book, chapters in the order of the index's table, each whole, and searches it as an agent does", () => {
	const manual = pineManual(DOCS);
	const list = chapters(manual);
	assert.equal(list[0].id, "pine", "the index comes first");
	assert.equal(list[1].id, "overview", "then the files in the order the index's table names them");
	assert.deepEqual([...new Set(list.map((c) => c.group))], ["Start here", "Where you talk to pine", "Agents", "Reacting to the world", "Setting pine up", "Reference"], "each chapter in its part of the manual, the index in the first");
	assert.equal(new Set(list.map((c) => c.id)).size, list.length);
	assert.ok(list.find((c) => c.id === "sources")!.sections.some((x) => x.id === "sources#a-first-example"));

	const sources = chapter(manual, "sources")!;
	assert.equal(sources.sections[0].level, 1);
	assert.ok(sources.sections.slice(1).every((x) => x.level === 2 || x.level === 3));
	assert.ok(sources.sections.every((x) => x.id === "sources" || x.id.startsWith("sources#")), "a chapter holds its own file and nothing else");
	assert.equal(chapter(manual, "../package"), undefined, "a chapter is named by its id, never a path");
	assert.equal(chapter(manual, "sources#a-first-example"), undefined, "a section is not a chapter");

	const hits = lookUp(manual, "remind me every morning");
	assert.ok(hits.length);
	assert.equal(hits[0].chapter, "events", "a reminder is a schedule");
	const row = lookUp(manual, "bashTimeoutSec").find((h) => h.row);
	assert.ok(row, "a key is found by its name");
	assert.ok(chapter(manual, row!.chapter)!.sections.some((x) => x.id === row!.section), "a row opens at the section it stands in");
});

test("manual: the control API hands the owner's UI the chapters, a chapter and a search", async () => {
	const h = await harness({ pine: { http: { port: 0 } }, agents: { main: {} } });
	const base = `http://127.0.0.1:${h.pine.http!.port}`;
	const get = async (url: string, token = h.pine.token) => {
		const res = await fetch(base + url, { headers: { authorization: `Bearer ${token}` } });
		return { status: res.status, body: (await res.json()) as any };
	};
	const list = await get("/manual");
	assert.equal(list.status, 200);
	assert.equal(list.body[0].id, "pine");
	const one = await get("/manual/chapter?id=overview");
	assert.equal(one.body.title, "How pine works");
	assert.equal((await get("/manual/chapter?id=..%2F..%2Fpackage.json")).status, 404);
	const found = await get(`/manual/search?q=${encodeURIComponent("telegram pairing")}`);
	assert.ok(found.body.some((x: any) => x.chapter === "source-types"));
	assert.equal((await get("/manual", "wrong")).status, 401, "the manual is behind the token like the rest of the control API");
});
