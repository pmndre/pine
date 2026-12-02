// How Node loads the page's own modules (desktop/src) for a test without a window
// (test/support/page.ts). The page is built by Vite; three things of that build are stood in for:
// - `@/components/ui/toast`, the one component the store imports: a stand-in that keeps what was said;
// - `import.meta.env`, which Vite defines: a build that is neither a dev server nor the preview;
// - a page of its own for every test: a module of desktop/src imported from a page's module is that
//   page's own copy (`?page=<n>`), so two tests never share a store, a bridge or a list of toasts.
import { registerHooks } from "node:module";

const TOAST = new URL("./toast-stub.ts", import.meta.url).href;
const pageOf = (url) => /[?&]page=(\d+)/.exec(url ?? "")?.[1];
const ofThePage = (url) => url.startsWith("file:") && (url.includes("/desktop/src/") || url.startsWith(TOAST));

registerHooks({
	resolve(specifier, context, next) {
		const page = pageOf(context.parentURL);
		const found = specifier === "@/components/ui/toast" ? { url: TOAST, shortCircuit: true } : next(specifier, context);
		if (!page || !ofThePage(found.url) || pageOf(found.url)) return found;
		return { ...found, url: `${found.url}${found.url.includes("?") ? "&" : "?"}page=${page}` };
	},
	load(url, context, next) {
		const got = next(url, context);
		if (!url.includes("/desktop/src/") || got.source == null) return got;
		const text = got.source.toString();
		return text.includes("import.meta.env") ? { ...got, source: text.replaceAll("import.meta.env", '({ DEV: false, PROD: true, MODE: "test" })') } : got;
	},
});
