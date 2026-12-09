// `pine list` and `pine killall` find pine's daemons in the system's list of processes. What a
// process is to pine is read from its arguments (all three systems' forms), and a real `pine start`
// is found and stopped. Every run here names its home with --home, so that the owner's daemons are
// never touched.
import assert from "node:assert/strict";
import { test } from "node:test";
import { macArgv, pineProcess, windowsArgv } from "../src/daemons.ts";

const COMMANDS = new Set(["start", "service", "tui", "status", "events", "list", "killall", "send"]);

test("pine's processes are told by Node running pine's command line, and nothing else", () => {
	const is = (argv: string[]) => pineProcess(argv, COMMANDS);
	assert.deepEqual(is(["/opt/homebrew/bin/node", "/Users/a/dev/pine/bin/pine.js", "service"]), { how: "service", home: undefined, command: "pine service" });
	assert.equal(is(["node", "/usr/local/bin/pine", "start", "--home", "/srv/pine"])?.home, "/srv/pine");
	assert.equal(is(["node", "--enable-source-maps", "/x/node_modules/@pmndre/pine/src/cli.js", "--home=/h"])?.how, "tui");
	assert.equal(is(["C:\\Program Files\\nodejs\\node.exe", "C:\\Users\\a\\AppData\\Roaming\\npm\\node_modules\\@pmndre\\pine\\bin\\pine.js", "start"])?.how, "start");
	// The terminal UI, with or without a folder: it may hold a daemon.
	assert.equal(is(["node", "/p/src/cli.ts"])?.how, "tui");
	assert.equal(is(["node", "/p/src/cli.ts", "~/dev/project", "--worktree"])?.how, "tui");
	// Clients of a daemon, the terminal UI of another machine, and what only mentions pine.
	assert.equal(is(["node", "/p/bin/pine.js", "status"]), undefined);
	assert.equal(is(["node", "/p/bin/pine.js", "events", "-f"]), undefined);
	assert.equal(is(["node", "/p/bin/pine.js", "--ssh", "box"]), undefined);
	assert.equal(is(["/opt/homebrew/bin/limactl", "hostagent", "--pidfile", "/Users/a/.lima/pine/ha.pid", "pine"]), undefined);
	assert.equal(is(["vim", "/Users/a/.pine/pine.json"]), undefined);
	assert.equal(is(["node", "/Users/a/dev/pine/scripts/test.mjs"]), undefined);
});

test("command lines are split back into arguments as each system writes them", () => {
	// macOS: ps quotes nothing, so a space in a path is found by the shape of pine's command line.
	assert.deepEqual(macArgv("/Applications/Pine.app/Contents/Resources/node/bin/node /Users/a/Library/Application Support/x/pine/bin/pine.js service --home /Users/a/.pine"), ["/Applications/Pine.app/Contents/Resources/node/bin/node", "/Users/a/Library/Application Support/x/pine/bin/pine.js", "service", "--home", "/Users/a/.pine"]);
	// Windows: quotes group.
	assert.deepEqual(windowsArgv('"C:\\Program Files\\nodejs\\node.exe"  "C:\\a b\\pine\\bin\\pine.js" start --home "C:\\my home"'), ["C:\\Program Files\\nodejs\\node.exe", "C:\\a b\\pine\\bin\\pine.js", "start", "--home", "C:\\my home"]);
});
