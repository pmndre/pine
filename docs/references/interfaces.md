# Recipe: a page as an agent's control panel

An agent can serve a local web page (game board, controls, form, dashboard) inside its browser ([mcp.md](mcp.md), [desktop.md](desktop.md)). Clicks arrive as events over a `stream` source ([source-types.md](source-types.md)) from a background server ([coding.md](coding.md)), and the agent updates the page by writing `state.json`.

For fixed reactions that do not need a model turn, attach a `run` route to the `stream` source to update `state.json` directly ([events.md](events.md), "Running a script") and leave the conversation unsubscribed.

## The steps

1. **Write three files** in a workspace subfolder (e.g. `ui/`): `index.html`, `state.json`, and `server.mjs` (below). The server binds `127.0.0.1`, serves `/` (`index.html`) and `/state` (`state.json`), accepts clicks at `POST /event`, and forwards them on `/events` as Server-Sent Events (one JSON line per click).
2. **Request shell network** (only in `safe` or `manual` mode, where binding a port otherwise fails with `listen EPERM`): call `request_access` with `network: true` and a reason. Skip in `auto` and `bypass` modes.
3. **Start the server in the background**: call `bash` with `background: true` and `node ui/server.mjs`. If the page does not respond, read the command's output file.
4. **Subscribe with `add_source`**: `type: "stream"`, `options: { "url": "http://127.0.0.1:4173/events" }`, a `description`, a `note` explaining how to handle clicks, and `throttle: "0s"`. The owner confirms once. Without `throttle: "0s"`, the default 10 s subscription throttle delays back-to-back clicks until the window ends.
5. **Open the page**: call `browser_navigate` to `http://127.0.0.1:4173/`, then `browser_show`. The owner confirms the local address once.
6. **React**: each click arrives as a `message` event with `value` set to the posted JSON (e.g. `{ "cell": 4 }`). Update `state.json` with your file tools; the page polls `/state` every second.

**One port for everything.** Browser local-address approval is scoped to one host and port. Requests to a second local port are blocked by the browser guard (WebSockets fail with `Establishing a tunnel via proxy server failed`). Serve HTML, state, SSE, and any WebSocket from the same port, or open the second port once with `browser_navigate` so the owner can approve it.

## The server

If `node` is not in the shell `PATH` (the Pine desktop app's bundled Node is not exposed to agent shells), write the same server in Python: `/events` returns `content-type: text/event-stream` and writes `data: <one line of JSON>\n\n` per event.

```js
// server.mjs: serves the page, and passes on what the page reports as an event stream.
import fs from "node:fs";
import http from "node:http";

const PORT = 4173;
const file = (name) => fs.readFileSync(new URL(name, import.meta.url));
const listeners = new Set();

http
	.createServer((req, res) => {
		if (req.url === "/events") {
			// pine's stream source listens here.
			res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
			res.write(": connected\n\n");
			listeners.add(res);
			req.on("close", () => listeners.delete(res));
		} else if (req.url === "/event" && req.method === "POST") {
			// The page reports here: one JSON object for each thing that was pressed.
			let body = "";
			req.on("data", (chunk) => (body += chunk));
			req.on("end", () => {
				for (const listener of listeners) listener.write(`data: ${body.replace(/\s+/g, " ")}\n\n`);
				res.writeHead(204).end();
			});
		} else if (req.url === "/state") {
			res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" }).end(file("./state.json"));
		} else {
			res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(file("./index.html"));
		}
	})
	.listen(PORT, "127.0.0.1", () => console.log(`the page is at http://127.0.0.1:${PORT}/`));

// A line now and then, so that a quiet stream is not taken for a dead one.
setInterval(() => {
	for (const listener of listeners) listener.write(": still here\n\n");
}, 30_000);
```

## The page

The page renders `state.json` using `textContent` (never HTML injection, since `state.json` can echo outside content) and posts clicks to `/event`. For a 3×3 board, `state.json` for it is `{ "cells": ["", "", "", "", "", "", "", "", ""], "says": "Your move." }`.

```html
<!doctype html>
<meta charset="utf-8" />
<title>Board</title>
<style>
	body { font: 16px system-ui; margin: 24px; }
	#board { display: grid; grid-template-columns: repeat(3, 72px); gap: 6px; }
	#board button { height: 72px; font-size: 32px; }
</style>
<p id="says"></p>
<div id="board"></div>
<script>
	const board = document.getElementById("board");
	const says = document.getElementById("says");
	let drawn = "";
	// Draw what state.json says. The agent changes the page by writing that file.
	async function draw() {
		const text = await (await fetch("/state")).text();
		if (text === drawn) return;
		drawn = text;
		const state = JSON.parse(text);
		says.textContent = state.says ?? "";
		board.replaceChildren(
			...state.cells.map((mark, i) => {
				const cell = document.createElement("button");
				cell.textContent = mark;
				// Report what was pressed: the server passes it on to pine.
				cell.onclick = () => fetch("/event", { method: "POST", body: JSON.stringify({ cell: i }) });
				return cell;
			}),
		);
	}
	draw();
	setInterval(() => draw().catch(() => {}), 1000);
</script>
```

## Operational notes

| Topic | Behavior |
|---|---|
| `throttle` | Subscriptions default to a 10 s throttle (events during the pause arrive together when it ends). Re-subscribe with `throttle: "0s"` for immediate click handling. |
| `perMinute` | `stream` sources cap reports at 30/min by default; raise `perMinute` up to 600 in source options if needed. |
| Outside content | Events from the page taint the conversation, so outbound actions ask for approval ([security.md](security.md)). Any local process can POST to the port, so events do not prove the owner clicked. |
| Agent clicks | Browser clicks by the agent post to `/event` just like user clicks; update the UI by editing `state.json`, not clicking. |
| `stop_program` | The server shows under Running in the code pane with its port. Stop it there or with `stop_program`. Resetting or removing the conversation stops it; removing a side conversation also deletes its bound source and subscriptions. While stopped, the source reports the outage and reconnects automatically when the server returns. |
| Linux taint rule | On Linux, a tainted conversation cannot start background commands, so start `server.mjs` before receiving the first event. |
| External access | The page works in any local browser on the same machine, and other sources (e.g. `mqtt` sensors) can trigger agent turns that update `state.json`. |
