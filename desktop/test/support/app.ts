// The app a test starts: the build of this run, never desktop/dist of the checkout, which may be
// stale or half-written by another run.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after } from "node:test";
import type { ElectronApplication, Page } from "playwright-core";
import { _electron as electron } from "playwright-core";
import { startMock } from "../../../baseline/tests/mock.mjs";
import { browserPlaces } from "../../../src/browser-build.ts";
import { sandboxMissing } from "../../../src/security.ts";
import { buildApp } from "../../scripts/build.mjs";

let built: Promise<string> | undefined;

/**
 * The folder Electron is started with: the one `npm test` built for this run (scripts/test.mjs
 * names it in PINE_DESKTOP_APP), or, for a file run on its own, one built now into a temp folder
 * that goes when this process ends.
 */
export function builtApp(): Promise<string> {
	built ??= (async () => {
		if (process.env.PINE_DESKTOP_APP) return process.env.PINE_DESKTOP_APP;
		const into = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pine-desktop-app-")));
		process.once("exit", () => fs.rmSync(into, { recursive: true, force: true }));
		return (await buildApp(into)) as string;
	})();
	return built;
}

/**
 * The app of this run, started with this environment, without a screen: its window is drawn and
 * never shown (PINE_DESKTOP_HEADLESS, electron/main.ts), so a run takes neither the owner's screen
 * nor their pointer and keys, and theirs never reach a test. A test that has to measure the real
 * window hands in `PINE_DESKTOP_HEADLESS: ""`; `PINE_DESKTOP_SHOW=1` shows the window of every test, to watch one.
 */
/**
 * How much longer than on a desk to wait, as the root suite's `PATIENCE` (test/support/harness.ts):
 * the Test workflow sets PINE_TEST_PATIENCE=4, since a runner of GitHub's with two processors and
 * several apps side by side is that much slower. Only how long is waited changes, never what for.
 */
export const PATIENCE = Math.max(1, Number(process.env.PINE_TEST_PATIENCE) || 1);
/** A wait of `ms` on a desk, as long as it has to be here. */
export const patient = (ms: number) => ms * PATIENCE;

export async function launchApp(env: Record<string, string | undefined>): Promise<ElectronApplication> {
	// The app's pine looks for the owner's browsers in their account ("Your own browser"): in a test, in an account
	// with none unless the test names one, so that no test finds, asks about or writes into the developer's browsers.
	const all = { ...env, PINE_CHROME_ACCOUNT: env.PINE_CHROME_ACCOUNT ?? path.join(os.tmpdir(), "pine-test-no-browsers"), PINE_DESKTOP_HEADLESS: process.env.PINE_DESKTOP_SHOW ? "" : (env.PINE_DESKTOP_HEADLESS ?? "1") };
	// Electron takes only set variables; a spread of process.env may hold unset ones.
	const set: Record<string, string> = {};
	for (const [name, value] of Object.entries(all)) if (value !== undefined) set[name] = value;
	const app = await electron.launch({ args: [await builtApp()], env: set, timeout: patient(30_000) });
	// What a test waits for without saying how long (Playwright's 30 seconds) waits as long as the rest, but never
	// as long as a test may take (two minutes, package.json): a wait that runs out then says what it waited for,
	// where one that outlasted the test would leave only "test timed out".
	app.context().setDefaultTimeout(Math.min(patient(30_000), 60_000));
	await quiet(app);
	return app;
}

/**
 * What the app would do in the owner's own session is noted instead, in `globalThis.quiet` of the
 * main process: a notification (with its sound), text on the clipboard, an address opened in the
 * browser, a file shown in the Finder, the app set to open at login, and a dialog of the system's,
 * which is answered as if it was cancelled. A test that is about one of them replaces it again.
 */
async function quiet(app: ElectronApplication): Promise<void> {
	await app.evaluate(({ app, clipboard, dialog, Notification, shell }: any) => {
		const noted = ((globalThis as any).quiet = { notified: [] as unknown[], opened: [] as string[], revealed: [] as string[], login: [] as unknown[], dialogs: [] as unknown[], clipboard: "" });
		// A Linux runner under xvfb has no notification server, so Electron says notifications are not
		// supported there and the app would note nothing: what the app would show is what is tested.
		Notification.isSupported = () => true;
		Notification.prototype.show = function (this: any) {
			noted.notified.push({ title: this.title, body: this.body });
		};
		clipboard.writeText = (text: string) => void (noted.clipboard = String(text));
		clipboard.readText = () => noted.clipboard;
		shell.openExternal = async (url: string) => void noted.opened.push(url);
		shell.openPath = async (file: string) => (noted.opened.push(file), "");
		shell.showItemInFolder = (file: string) => void noted.revealed.push(file);
		shell.beep = () => {};
		app.setLoginItemSettings = (settings: unknown) => void noted.login.push(settings);
		const cancelled = (...args: any[]) => {
			const options = args.at(-1) ?? {};
			noted.dialogs.push(options);
			return Promise.resolve({ canceled: true, filePaths: [], filePath: "", response: options.cancelId ?? (options.buttons?.length ?? 1) - 1, checkboxChecked: false });
		};
		dialog.showOpenDialog = cancelled;
		dialog.showSaveDialog = cancelled;
		dialog.showMessageBox = cancelled;
	});
}

/** The real app, running on a home of the test's own with the scripted model server. */
export interface Running {
	app: ElectronApplication;
	/** The app's window. */
	page: Page;
	home: string;
	/** The scripted model server (baseline/tests/mock.mjs). */
	mock: any;
	/** What the page said went wrong: an error thrown in it, or written to its console. */
	errors: string[];
	/** Where the daemon of this home answers, from its log. */
	daemon(): { port: string; token: string };
	/** A call of the control API as the page makes it, through the app's bridge. */
	call(method: "GET" | "POST", url: string, body?: unknown): Promise<any>;
	/** What a menu item does, sent as the menu sends it to the window. */
	menu(command: string): Promise<void>;
	/** Quits the app (as the owner does), without ending the rest: for a test of what quitting does. */
	quit(): Promise<void>;
	/** Ends the app, the model server and the home. */
	close(): Promise<void>;
}

const running = new Set<Running>();
// A failed assertion skips a test's own close(): nothing a test started outlives its file.
after(async () => {
	for (const r of [...running]) await r.close().catch(() => {});
});

const put = (file: string, content: string) => {
	fs.mkdirSync(path.dirname(file), { recursive: true });
	fs.writeFileSync(file, content);
};

/**
 * Starts the app for one test. Every test has an app, a home and a pine of its own: none needs
 * what another left, and one that fails takes no other with it. That costs a few seconds a test,
 * which is why there are few of them (TESTS.md, "The real app").
 *
 * `agents` are the home's agents (the main agent alone without it), each with its agent.json and
 * files of its workspace; `pine` goes into pine.json; `files` are written into the home before the
 * app starts; `env` is added to the app's environment.
 */
export async function startApp(opts: { agents?: Record<string, { agent?: Record<string, unknown>; files?: Record<string, string> }>; pine?: Record<string, unknown>; files?: Record<string, string>; env?: Record<string, string | undefined> } = {}): Promise<Running> {
	// The agents work in `safe` mode, in the sandbox, as an owner's do. On Linux that is bubblewrap, which `pine init` sets up.
	if (process.platform === "linux" && sandboxMissing()) throw new Error(`No sandbox on this computer: ${sandboxMissing()}. The app's tests need one: run "node src/cli.ts init --yes" at the root first.`);
	const mock = await startMock({ strip: /<pine-note>[\s\S]*?<\/pine-note>\s*/g });
	const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pine-app-")));
	put(path.join(home, "models.json"), JSON.stringify({ providers: { mock: { name: "Mock", baseUrl: mock.baseUrl, api: "openai-completions", apiKey: "sk-mock", models: [{ id: "m", name: "Mock", contextWindow: 128000, maxTokens: 4096, input: ["text", "image"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }] } } }));
	// A port of its own (0: the system picks one), so that a pine the developer has running is left alone.
	put(path.join(home, "pine.json"), JSON.stringify({ http: { host: "127.0.0.1", port: 0 }, main: "main", defaults: { model: "mock/m", mode: "safe", introduce: false, thinking: "off" }, security: { askAccess: false }, ...(opts.pine ?? {}) }, null, 2));
	for (const [id, spec] of Object.entries(opts.agents ?? { main: {} })) {
		put(path.join(home, "agents", id, "agent.json"), JSON.stringify(spec.agent ?? {}));
		put(path.join(home, "agents", id, "workspace", "AGENTS.md"), `You are the agent ${id}.\n`);
		for (const [name, content] of Object.entries(spec.files ?? {})) put(path.join(home, "agents", id, "workspace", name), content);
	}
	for (const [name, content] of Object.entries(opts.files ?? {})) put(path.join(home, name), content);
	// The browser of the web tools counts as there, whatever this computer has: Playwright's own variable names a
	// folder that carries its marks. The app's question about a missing one would stand in front of the window.
	const browsers = path.join(home, "browsers");
	for (const place of (await browserPlaces()) ?? []) put(path.join(browsers, path.basename(place), "INSTALLATION_COMPLETE"), "");
	put(path.join(home, "desktop-data", "prefs.json"), JSON.stringify({ updates: false }));

	const app = await launchApp({ ...process.env, PLAYWRIGHT_BROWSERS_PATH: browsers, PINE_HOME: home, PINE_DESKTOP_DATA: path.join(home, "desktop-data"), PINE_SKIP_DOWNLOADS: "1", PINE_DESKTOP_DEV_URL: "", PINE_DESKTOP_RELEASES: "", ...(opts.env ?? {}) });
	const page = await app.firstWindow();
	const errors: string[] = [];
	page.on("pageerror", (e: Error) => errors.push(String(e.stack ?? e.message).slice(0, 600)));
	page.on("console", (m: any) => m.type() === "error" && errors.push(m.text().slice(0, 600)));
	let quit = false;
	const r: Running = {
		app,
		page,
		home,
		mock,
		errors,
		daemon: () => ({ port: [...fs.readFileSync(path.join(home, "data", "pine.log"), "utf8").matchAll(/http listening on 127\.0\.0\.1:(\d+)/g)].at(-1)![1], token: fs.readFileSync(path.join(home, "data", "http-token"), "utf8").trim() }),
		call: (method, url, body) => page.evaluate(([m, u, b]: [string, string, unknown]) => (window as any).pine.call(m, u, b), [method, url, body] as [string, string, unknown]),
		menu: (command) => app.evaluate(({ BrowserWindow }: any, c: string) => BrowserWindow.getAllWindows()[0].webContents.send("pine:menu", c), command),
		quit: async () => {
			quit = true;
			await app.close();
		},
		close: async () => {
			if (!running.delete(r)) return;
			if (!quit) await app.close().catch(() => {});
			await mock.close?.().catch(() => {});
			fs.rmSync(home, { recursive: true, force: true, maxRetries: 3 });
		},
	};
	running.add(r);
	// The app started this pine itself, and the page has its agents: from here a test can act.
	await page.waitForSelector("[data-slot=service-status][data-origin=started]", { timeout: patient(40_000) });
	return r;
}
