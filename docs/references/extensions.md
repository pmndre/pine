# Extensions

An extension is a pi extension or pi package (plugin/add-on) that runs inside the pine daemon to register tools, alter prompts, or hook model/tool events.

**Security warning:** extensions are not sandboxed. They run in-process with the owner's rights in every session of the agents they target and can read everything pine reads. Prefer a skill, MCP server, or event source when sandboxed isolation suffices ([setup.md](setup.md)).

## Sources and installation

Install through **Settings > Extensions** in the Pine app, the control API, or by asking the main agent. Pine resolves and pins the source first, shows the exact version and description, and installs only after confirmation.

| Source | Format / example | Pinning and limits |
|---|---|---|
| `npm` | `npm:pi-tools`, `npm:pi-tools@1.2.3` | Resolved via `npm view` and pinned to exact `npm:name@version`. Runs with `--ignore-scripts` by default; pass `scripts: true` to allow install scripts. |
| `git` | `git:github.com/owner/repo[@ref]` or `https://...` | Without `@ref`, pinned via `git ls-remote HEAD` to the 40-char commit SHA. Accepts `@branch`, `@tag`, or `@commit`. |
| `local` | `/path/to/ext.ts` (`.ts`, `.js`, `.mjs`) or folder | Copied into `local/` as-is (max 5000 files, 50 MB; `.git/` skipped; symlinks refused). Via `add_extension`, the path must stay inside the main agent's workspace; Settings/API accept any local path. |

Installs serialize one at a time. Each extension targets all agents (`scope: "global"`) or one agent (`agent: "<id>"`) and takes effect on each conversation's next message.

### What packages load

- **Extensions and skills**: loaded from `package.json`'s `"pi"` manifest (or default pi package layout). If `package.json` has no `"pi"` key, pine reads `.claude-plugin/plugin.json`'s `skills` field (string or array of folders or `.md` files). Every resolved skill path and symlink target must remain inside the package and store directories.
- **Extension skills**: read-only for target agents; listed in Settings > Skills, `pine skills`, and the `skills` tool. They cannot be deleted with `remove_skill` (remove the extension instead).
- **Unused assets**: pi prompt templates and terminal themes are ignored and reported as unused.
- **Metadata**: read from `package.json`, then `.claude-plugin/plugin.json`, or the leading comment of a single file.

## Tools and security rules

Only the **main agent** has extension tools (`pine_extensions` family for mutations; `extensions` in `pine_list`). Mutation tools (`add_extension`, `update_extension`, `remove_extension`) are omitted for sub-agents and untrusted runs, have action class `setup`, require owner confirmation in **every** mode (including `auto`/`bypass`), and are **refused in any tainted conversation** (clear taint with `/untaint` / "Trust thread", use a fresh conversation, or use Settings > Extensions).

| Tool | Parameters | Behaviour |
|---|---|---|
| `extensions` | — | Lists all extensions (managed and manual), their scope, source, version, loaded files/skills, unused items, and any missing-file problems. |
| `add_extension` | `source`, `agent?`, `scripts?` | Resolves, pins, confirms, and installs an npm, git, or workspace-local extension for all agents or `agent`. `scripts: true` enables npm install scripts. |
| `update_extension` | `source`, `agent?` | Updates an npm package to latest or a commit-pinned git repo to `HEAD` after confirming old -> new version. Refuses local copies (remove and re-add) and tag/branch-pinned git sources. Never runs npm install scripts. |
| `remove_extension` | `source`, `agent?` | Uninstalls a managed extension after confirmation and refreshes sessions. Refuses manually placed extensions. |

## CLI and Control API

| Command / endpoint | Parameters / body | Behaviour |
|---|---|---|
| `pine extensions` | — | Lists all installed and manual extensions in the terminal. |
| `pine check` | — | Reports managed extension sources and verifies configured `extensions` paths exist. |
| `GET /extensions` | — | Lists all extensions (managed and manual). |
| `GET /extensions/pi` | — | Lists extensions found in `~/.pi/agent` (packages and `extensions/`) not yet in pine. |
| `POST /extensions/propose` | `{ source }` | Resolves and pins a source without installing. |
| `POST /extensions` | `{ source, agent?, scripts? }` | Installs an extension and refreshes target sessions. |
| `POST /extensions/update` | `{ source, agent?, check?, scripts? }` | Checks (`check: true`) or installs an update (supports optional `scripts: true`). |
| `POST /extensions/remove` | `{ source, agent? }` | Removes a managed extension and refreshes target sessions. |

## Storage and manual extensions

Agents cannot write to pine's package stores. Removing an agent removes its `packages/` directory.

| Location | Scope | Managed by pine |
|---|---|---|
| `<home>/packages/` | All agents (`settings.json`, `npm/`, `git/`, `local/`) | Yes |
| `<home>/agents/<id>/packages/` | One agent | Yes |
| `<home>/agents/<id>/extensions/` | One agent (loose files/folders) | No (listed, left untouched) |
| `extensions` in `pine.json` / `agent.json` | Global or one agent ([configuration.md](configuration.md)) | No (listed, left untouched) |

Pine never auto-loads from pi's own folder (`~/.pi/agent`). **Settings > Extensions > In pi** (backed by `GET /extensions/pi`) lets you copy packages or files from `~/.pi/agent` into pine at their installed versions.

## Writing an extension

Export a default function accepting pi's extension API (reference: `node_modules/@earendil-works/pi-coding-agent/docs/extensions.md`). TUI-only pi hooks (commands, shortcuts, renderers) do nothing in pine. Any tool an extension registers passes pine's normal approval gate.

```ts
export default function (pi) {
	pi.on("before_agent_start", async (event) => ({
		systemPrompt: `${event.systemPrompt}\n\nCite the paragraph for every legal claim.`,
	}));
}
```
