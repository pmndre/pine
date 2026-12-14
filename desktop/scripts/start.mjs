// npm start (npm run desktop at the top of the checkout): the app, built by scripts/build.mjs just
// before, started as Pine (scripts/dev-electron.mjs). It ends when the app ends, with the app's code.
// With `--clone [dir]`, clones that pine home (default ~/.pine) into a temp directory with its own
// daemon port and Electron data dir, then cleans up on exit.
import { spawn } from "node:child_process";
import path from "node:path";
import { parseCloneArgs, prepareClonedHome } from "./clone-home.mjs";
import { devElectron } from "./dev-electron.mjs";

const root = path.resolve(import.meta.dirname, "..");
const { cloneFrom, rest } = parseCloneArgs(process.argv.slice(2));
const cloned = cloneFrom ? prepareClonedHome(cloneFrom) : undefined;
if (cloned) console.log(`pine: cloned ${cloned.source} into ${cloned.home} (sources, schedules and routes disabled; removed on exit)`);

const child = spawn(devElectron(), [root, ...rest], {
	stdio: "inherit",
	env: cloned ? { ...process.env, ...cloned.env } : process.env,
});
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
child.on("error", (err) => {
	cloned?.cleanup();
	console.error(err);
	process.exit(1);
});
child.on("close", (code, signal) => {
	cloned?.cleanup();
	process.exit(code ?? (signal ? 1 : 0));
});
