<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/logo-dark.svg">
    <img src="docs/images/logo-light.svg" alt="pine" width="360">
  </picture>
</h1>

pine runs AI agents that react to real-world events as well as chat. It's a daemon
built on the pi coding agent, paired with a desktop app, a terminal UI, a phone app, and a web client.

## Install

**[Download the Pine app](https://github.com/pmndre/pine/releases/latest)** for macOS, Windows,
and Linux. It bundles pine along with its own Node runtime and installs the `pine` command for your
terminal. On macOS with Homebrew:

```bash
brew tap pmndre/pine https://github.com/pmndre/pine
```

```bash
brew install --cask pmndre/pine/pmndre-pine
```

For a terminal or a server, with Node 24 or newer:

```bash
npm install -g @pmndre/pine
```

```bash
pine init
```

```bash
pine
```

`pine init` creates pine's home directory (`~/.pine`) and downloads the browser used by the web
tools. On Linux, it also sets up the sandbox after showing what it plans to install and asking
once. Running `pine` opens the terminal UI.

A fresh install doesn't come with a model configured. On first launch, the app asks you to pick
one: a Claude, ChatGPT, or GitHub Copilot subscription, an agent CLI over ACP (Antigravity, Gemini
CLI, Claude Code, Codex, or OpenCode), an API key, or a local model server on your computer. From a
terminal:

```bash
pine login anthropic
```

```bash
pine acp add antigravity-acp
```

```bash
pine model add studio http://127.0.0.1:8080
```

`pine login openai-codex` signs in with a ChatGPT subscription, and passing an unknown name to
`pine login` lists every supported provider. `pine acp available` lists the agent CLIs pine can run
with your existing plan ([acp.md](docs/references/acp.md)). `pine model add` works with llama.cpp,
vLLM, LM Studio, Ollama, or anything else exposing OpenAI's chat API
([operations.md](docs/references/operations.md)).

## pine makes AI reactive

Most agent harnesses just wait for you to type, or maybe run a task on a timer. pine's agents wake
up when something actually happens: a file drops into a folder, an email lands, a price changes on
a page, a camera spots someone at the door, or a build fails. Just tell an agent what to watch:

> Watch ~/Documents/scans. For every new file, pull out a summary and any payment details.

The agent picks the right event source, asks you to confirm, and keeps reacting for as long as pine
is running. Regular chat, coding, memory, schedules, and multi-agent orchestration are all built in
too.

```
          you:  Pine app · terminal UI · phone · browser · Telegram
                               │
                               ▼
 wake it                 ┌───────────┐            it uses
 events ───────────────► │           │ ◄───────── MCP servers
   folders · mail · chat │           │ ◄───────── skills
   web pages · webhooks  │   agent   │ ◄───────── extensions
   MQTT · cameras · etc  │           │
 schedules ────────────► │           │
   repeating · once      └─────┬─────┘
                               │  delegate ──► other agents
                               │  subagent ──► copies of itself, in parallel
                               │  boards   ──► shared tasks and notes
                               ▼
                 answers · messages · actions
```

## What is in it

| | |
| --- | --- |
| Event sources | Folders, web pages and APIs, feeds, calendars, mail, Telegram, Slack, Matrix, Discord, Zulip, webhooks, streams, MQTT, Modbus, ONVIF cameras, FTP, SMTP, syslog, serial ports, commands, devices joining your network, and the computer itself (sleep, lock, power, disks). Each type is a single `.ts` file with a schema, and the main agent can write new ones ([source-types.md](docs/references/source-types.md)) |
| Setup by asking | The main agent creates agents and adds sources, schedules, MCP servers, skills, extensions, and model servers via tool calls. Each call validates its input and writes a single entry, asking you first before opening anything new or reaching beyond the conversation. You don't need to edit config files by hand. Setups can apply to one conversation, one agent, or all agents ([setup.md](docs/references/setup.md)) |
| Teams | Agents can delegate work to one another, run sub-agents in parallel, or share a task board so no two repeat the same work. `/swarm` lets a lead agent coordinate a board until the result passes review, and `/goal` keeps an agent working until a judge confirms the goal is met ([boards.md](docs/references/boards.md)) |
| Coding | A folder or git worktree per conversation, diffs, an editor, a terminal, background commands, plan mode, and `/undo`, which rolls back your last message along with the files it changed ([coding.md](docs/references/coding.md)) |
| Models | Any provider pi supports, your own local model servers, or another vendor's agent CLI (Antigravity, Gemini CLI, Claude Code, Codex, OpenCode) signed in with your existing plan over the Agent Client Protocol ([acp.md](docs/references/acp.md)) |
| Web and apps | Web search, pine's built-in browser, or your own Chrome, Brave, or Edge via pine's extension. Agents can also operate desktop apps on macOS, Windows, and Linux with X11 ([mcp.md](docs/references/mcp.md), [computer.md](docs/references/computer.md)) |
| A manual agents search | Agents look up how pine works with a `manual` tool (BM25 over the docs), keeping the docs out of their context. The Pine app shows the same manual in its Manual tab |
| Your own additions | MCP servers, skills, pi extensions, views (scripts that draw all of pine in the app's panel), VS Code color themes, and an HTTP control API for scripts ([api.md](docs/references/api.md)) |

## Where you talk to it

| | |
| --- | --- |
| [The Pine app](docs/references/desktop.md) | Conversations in tabs and windows, with an editor, a terminal, the agent's browser, and a live view of every agent at work beside them. Includes settings for agents, models, MCP servers, skills, extensions, and events, plus dictation. Auto-updates on macOS |
| [The terminal UI](docs/references/tui.md) | `pine`: tabs, mouse support, a code pane, dictation, and inline pictures and video in Kitty-protocol terminals like Ghostty (with fallbacks for others). `pine .` opens a conversation in the current folder |
| [The phone app](docs/references/mobile.md) | Android, iPhone, and iPad. Connects to pine on another machine over SSH or paired with the Pine app via QR code, without running a daemon on your phone. On iPhone or iPad, install [Pine Remote from the App Store](https://apps.apple.com/app/id6841558109), or join TestFlight via the [latest release's page](https://github.com/pmndre/pine/releases/latest) to get new releases right away. Each release includes the Android APK; sideloadable IPAs are built by hand for now. Collects nothing ([privacy policy](docs/privacy.md)) |
| [The web client](docs/references/web.md) | The same interface in any browser, nothing to install, at <https://pine-main.drcmda.workers.dev>. Connects over SSH to your pine or pairs with the Pine app by QR code |
| Telegram | A bot you pair with pine relays your messages, agent replies, and approval requests |
| Another machine | `pine --ssh <host>` in a terminal, or Settings > Environments in the app, connects to pine running on a remote server |

`pine start` runs just the daemon so agents keep reacting without an open window, and the Pine app
can leave it running after you quit. `pine check` validates your setup and prints security notes,
while `pine update` fetches newer versions. See [commands.md](docs/references/commands.md) for
every command.

## Safety

Any agent that reads web pages or email is reading text written by strangers. pine separates
instructions from untrusted data by origin: your own messages get the agent's full toolset,
everything else is treated as data, and once a conversation has read outside content, sending
anything out requires your approval first. No model sits in the loop to judge tool calls.

Each agent runs in one of five modes:

| Mode | Sandbox | Asks you |
| --- | --- | --- |
| `auto` (the main agent's default) | None: your whole account | Before critical actions (`sudo`, a force push) |
| `safe` (the default for other agents) | The agent's own folders | Before a call reaches further |
| `manual` | As `safe` | Before every action that changes or sends something |
| `bypass` | None | Never |
| `plan` | As the mode before | Never: whatever does more than look is refused |

Sandboxing relies on the OS directly: `sandbox-exec` on macOS and bubblewrap on Linux. Windows
doesn't have an equivalent sandbox, so the Pine app runs pine inside WSL to use the Linux sandbox,
while native Windows pine runs in `auto` or `bypass`. Inside Docker, the container itself is the
boundary unless you launch it with the privileges a sandbox needs
([operations.md](docs/references/operations.md), "In a container"). See
[security.md](docs/references/security.md) for all security layers and what isn't solved.

## Documentation

The manual's index is [docs/SKILL.md](docs/SKILL.md).

| Part | Chapters |
| --- | --- |
| Start here | [How pine works](docs/references/overview.md), [Install and run](docs/references/operations.md) |
| Where you talk to pine | [The Pine app](docs/references/desktop.md), [Design mode](docs/references/design.md), [Views for the Pine app](docs/references/views.md), [The terminal UI](docs/references/tui.md), [The phone app](docs/references/mobile.md), [The web client](docs/references/web.md) |
| Agents | [Agents](docs/references/agents.md), [Extensions](docs/references/extensions.md), [Teams of agents: boards and swarms](docs/references/boards.md), [Working on code](docs/references/coding.md), [Cleanup and storage](docs/references/cleanup.md), [Agent Client Protocol](docs/references/acp.md), [MCP servers, web search and the browser](docs/references/mcp.md), [Operating apps on the computer](docs/references/computer.md) |
| Reacting to the world | [Event sources and subscriptions](docs/references/sources.md), [Source types](docs/references/source-types.md), [Schedules and routes](docs/references/events.md), [Recipe: a page as an agent's control panel](docs/references/interfaces.md) |
| Setting pine up | [Setup by asking an agent](docs/references/setup.md), [Configuration files](docs/references/configuration.md), [Security and its limits](docs/references/security.md) |
| Reference | [Commands](docs/references/commands.md), [Control API](docs/references/api.md), [Technology](docs/references/stack.md) |
| Working on pine itself | [AGENTS.md](AGENTS.md), [docs/dev](docs/dev/README.md) |

### Privacy

pine will not transfer any information to other networked systems unless specifically requested
by the user or the person installing or operating it. It only talks to the model servers, web
addresses, event sources, and MCP servers you configure.

There's one exception in the Pine desktop app: on launch, it checks GitHub (`api.github.com`) for
pine's latest release and, on macOS, downloads newer builds from there. That request doesn't include
any data about your computer or your pine setup, and you can disable it under Settings > General.
The phone app doesn't collect anything either ([privacy policy](docs/privacy.md)).

## License

[MIT](LICENSE)
