# Optional Dreamer agent

Dreamer maintains Pine's existing USER.md directly. Every agent receives this file in its prompt. The example uses the existing private MEMORY.md only for processing checkpoints.

Review the five schedules before installing. The example grants access to all current and future agents’ conversations, including main. To limit access, replace `["*"]` with specific agent IDs in `readConversations`. Scheduled runs can send past conversations to Dreamer's configured model and incur costs. With `unattendedApproval` set to `ask`, a scheduled run that needs approval waits for your answer. Approve one USER.md edit or select Always for further profile edits in this conversation. Pine asks again if outside content enters a previously clean conversation. Changes to private memory after outside content require separate approval. A refusal or timeout leaves the update unapplied.

From the checkout, with Pine stopped, install into a new agent directory in the default home.

```sh
mkdir -m 700 "$HOME/.pine/agents/dreamer" &&
cp -R examples/dreamer/agent.json examples/dreamer/workspace "$HOME/.pine/agents/dreamer/"
```

Use Permissions → Can read conversations from to adjust access. Reset the conversation to clear remembered approvals.
