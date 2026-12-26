// Reproducible official complete `shadcn/ui` (`base-nova`) A2UI v1.0 Catalog Pack generator (`shadcn:ui/v1`).
// Usage:
//   node desktop/scripts/pack-shadcn-catalog.mjs [--out <dir>] [--style base-nova] [--cache <dir>]
// Default output: desktop/dist-a2ui/shadcn-ui/
// Produces: catalog.json, catalog.js, catalog.css, tokens.json

import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

const desktopRoot = path.resolve(import.meta.dirname, "..");
const defaultOutDir = path.join(desktopRoot, "dist-a2ui", "shadcn-ui");
const defaultStyle = "base-nova";

const CATALOG_SLUG = "shadcn-ui";
const CATALOG_ID = "shadcn:ui/v1";
const LAYER_PREFIX = `a2ui-catalog-${CATALOG_SLUG}`;

const REGISTRY_BASE_URL = "https://ui.shadcn.com/r/styles";
const EXCLUDED_REGISTRY_DEPS = new Set(["cn", "next-themes", "shiki"]);
const FORBIDDEN_MODULES = ["voice-speech", "n2words", "shiki/wasm"];

const DEDUPE_DESKTOP_PACKAGES = new Set([
	"react",
	"react-dom",
	"cn",
	"clsx",
	"tailwind-merge",
	"class-variance-authority",
	"lucide-react",
	"@base-ui/react",
]);

const CURATED_ICONS = [
	"activity",
	"alert-circle",
	"alert-triangle",
	"arrow-left",
	"arrow-right",
	"arrow-up-right",
	"bell",
	"book-open",
	"bot",
	"calendar",
	"check",
	"check-circle-2",
	"chevron-down",
	"chevron-left",
	"chevron-right",
	"chevron-up",
	"circle",
	"clock",
	"code-2",
	"copy",
	"credit-card",
	"database",
	"download",
	"external-link",
	"eye",
	"file",
	"file-text",
	"filter",
	"folder",
	"git-branch",
	"globe",
	"heart",
	"home",
	"inbox",
	"info",
	"key",
	"layers",
	"link",
	"loader-2",
	"lock",
	"mail",
	"message-square",
	"more-horizontal",
	"palette",
	"play",
	"plus",
	"refresh-cw",
	"search",
	"send",
	"server",
	"settings",
	"shield",
	"sliders",
	"sparkles",
	"star",
	"terminal",
	"trash-2",
	"upload",
	"user",
	"users",
	"wand-2",
	"x",
	"zap",
];

// Common layout/utility candidates agents frequently pass via `className` in A2UI surfaces.
const EXTRA_UTILITY_CANDIDATES = [
	"block",
	"inline",
	"inline-block",
	"flex",
	"inline-flex",
	"flex-col",
	"flex-row",
	"flex-wrap",
	"items-center",
	"items-start",
	"items-end",
	"items-baseline",
	"justify-between",
	"justify-center",
	"justify-end",
	"grid",
	"hidden",
	"flex-1",
	"flex-auto",
	"flex-none",
	"grow",
	"shrink-0",
	"min-w-0",
	"min-h-0",
	"min-h-screen",
	"h-screen",
	"w-full",
	"w-fit",
	"w-auto",
	"w-52",
	"w-56",
	"w-60",
	"w-64",
	"h-full",
	"h-auto",
	"size-3.5",
	"size-4",
	"size-5",
	"size-8",
	"max-w-xs",
	"max-w-sm",
	"max-w-md",
	"max-w-lg",
	"max-w-xl",
	"max-w-2xl",
	"max-w-3xl",
	"max-w-4xl",
	"max-w-5xl",
	"mx-auto",
	"ml-auto",
	"mr-auto",
	"mt-1",
	"mt-2",
	"mt-3",
	"mt-4",
	"mt-6",
	"mb-1",
	"mb-2",
	"mb-3",
	"mb-4",
	"mb-6",
	"pt-4",
	"pb-6",
	"p-1",
	"p-2",
	"p-3",
	"p-4",
	"p-5",
	"p-6",
	"p-8",
	"px-2",
	"px-2.5",
	"px-3",
	"px-3.5",
	"px-4",
	"px-6",
	"py-1",
	"py-1.5",
	"py-2",
	"py-2.5",
	"py-3",
	"py-4",
	"py-6",
	"gap-1",
	"gap-1.5",
	"gap-2",
	"gap-3",
	"gap-4",
	"gap-5",
	"gap-6",
	"gap-8",
	"gap-x-3",
	"gap-y-2",
	"space-y-1",
	"space-y-2",
	"space-y-3",
	"space-y-4",
	"space-y-6",
	"col-span-1",
	"col-span-2",
	"col-span-3",
	"col-span-4",
	"col-span-full",
	"sm:grid-cols-2",
	"md:grid-cols-2",
	"md:grid-cols-3",
	"lg:grid-cols-3",
	"lg:grid-cols-4",
	"text-xs",
	"text-sm",
	"text-base",
	"text-lg",
	"text-xl",
	"text-2xl",
	"text-3xl",
	"font-normal",
	"font-medium",
	"font-semibold",
	"font-bold",
	"font-mono",
	"truncate",
	"tabular-nums",
	"uppercase",
	"tracking-wide",
	"tracking-wider",
	"tracking-tight",
	"leading-none",
	"leading-snug",
	"leading-normal",
	"leading-relaxed",
	"whitespace-nowrap",
	"break-words",
	"border",
	"border-t",
	"border-b",
	"border-l",
	"border-r",
	"border-dashed",
	"border-border",
	"border-sidebar-border",
	"divide-y",
	"divide-border",
	"rounded-md",
	"rounded-lg",
	"rounded-xl",
	"rounded-full",
	"shadow-xs",
	"shadow-sm",
	"shadow-md",
	"bg-background",
	"bg-card",
	"bg-card/80",
	"bg-muted",
	"bg-muted/30",
	"bg-muted/50",
	"bg-secondary",
	"bg-accent",
	"bg-primary",
	"bg-primary/10",
	"bg-primary/15",
	"bg-destructive/10",
	"bg-sidebar",
	"bg-sidebar-accent",
	"text-foreground",
	"text-muted-foreground",
	"text-faint",
	"text-primary",
	"text-destructive",
	"text-sidebar-foreground",
	"text-sidebar-accent-foreground",
	"text-warn",
	"text-info",
	"text-add",
	"opacity-50",
	"opacity-75",
	"overflow-hidden",
	"overflow-auto",
	"relative",
	"sticky",
	"top-0",
	"z-10",
	"aspect-video",
	"aspect-square",
];

function parseArgs(argv) {
	let outDir = defaultOutDir;
	let style = defaultStyle;
	let cacheDir = undefined;

	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i];
		if (arg === "--help" || arg === "-h") {
			console.log(
				"Usage: node desktop/scripts/pack-shadcn-catalog.mjs [--out <dir>] [--style base-nova] [--cache <dir>]",
			);
			console.log(`Default output: ${defaultOutDir}`);
			console.log(`Default style:  ${defaultStyle}`);
			process.exit(0);
		}
		if (arg === "--out") {
			const next = argv[++i];
			if (!next) throw new Error("--out requires a directory path");
			outDir = path.resolve(next);
		} else if (arg.startsWith("--out=")) {
			const val = arg.slice("--out=".length);
			if (!val) throw new Error("--out= requires a directory path");
			outDir = path.resolve(val);
		} else if (arg === "--style") {
			const next = argv[++i];
			if (!next) throw new Error("--style requires a style name");
			style = next.trim();
		} else if (arg.startsWith("--style=")) {
			const val = arg.slice("--style=".length).trim();
			if (!val) throw new Error("--style= requires a style name");
			style = val;
		} else if (arg === "--cache") {
			const next = argv[++i];
			if (!next) throw new Error("--cache requires a directory path");
			cacheDir = path.resolve(next);
		} else if (arg.startsWith("--cache=")) {
			const val = arg.slice("--cache=".length);
			if (!val) throw new Error("--cache= requires a directory path");
			cacheDir = path.resolve(val);
		} else {
			throw new Error(`Unknown argument: ${arg}`);
		}
	}

	return {
		outDir,
		style,
		cacheDir: cacheDir ?? path.join(os.tmpdir(), "pine-shadcn-a2ui-cache", style),
	};
}

function parsePackageName(spec) {
	const trimmed = spec.trim();
	if (trimmed.startsWith("@")) {
		const match = trimmed.match(/^(@[^/]+\/[^@]+)(?:@.*)?$/);
		return match ? match[1] : trimmed;
	}
	const match = trimmed.match(/^([^@]+)(?:@.*)?$/);
	return match ? match[1] : trimmed;
}

function packageRootFromSpecifier(specifier) {
	if (specifier.startsWith("@")) {
		const parts = specifier.split("/");
		return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : specifier;
	}
	return specifier.split("/")[0];
}

async function fetchJsonCached(url, cachePath) {
	if (fs.existsSync(cachePath)) {
		return JSON.parse(fs.readFileSync(cachePath, "utf8"));
	}
	const res = await fetch(url);
	if (!res.ok) {
		throw new Error(`Failed to fetch ${url}: HTTP ${res.status} ${res.statusText}`);
	}
	const text = await res.text();
	fs.mkdirSync(path.dirname(cachePath), { recursive: true });
	fs.writeFileSync(cachePath, text, "utf8");
	return JSON.parse(text);
}

/** Rewrites registry-internal imports in staged files so they resolve inside `<cache>/src/`. */
function rewriteRegistryImports(source, style, kind) {
	const uiPrefix = kind === "ui" ? "./" : "../ui/";
	const hooksPrefix = kind === "hook" ? "./" : "../hooks/";
	const libPrefix = "../lib/";
	const shimsPrefix = "../shims/";
	const escapedStyle = style.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

	return source
		.replace(new RegExp(`(["'])@/registry/${escapedStyle}/ui/`, "g"), `$1${uiPrefix}`)
		.replace(/(["'])@\/components\/ui\//g, `$1${uiPrefix}`)
		.replace(new RegExp(`(["'])@/registry/${escapedStyle}/hooks/use-highlighted-code(["'])`, "g"), `$1${shimsPrefix}use-highlighted-code$2`)
		.replace(/(["'])@\/hooks\/use-highlighted-code(["'])/g, `$1${shimsPrefix}use-highlighted-code$2`)
		.replace(new RegExp(`(["'])@/registry/${escapedStyle}/hooks/`, "g"), `$1${hooksPrefix}`)
		.replace(/(["'])@\/hooks\//g, `$1${hooksPrefix}`)
		.replace(new RegExp(`(["'])@/registry/${escapedStyle}/lib/`, "g"), `$1${libPrefix}`)
		.replace(/(["'])@\/lib\//g, `$1${libPrefix}`)
		.replace(/(["'])@\/app\/\(create\)\/components\/icon-placeholder(["'])/g, `$1${shimsPrefix}icon-placeholder$2`);
}

/** Extracts exported PascalCase component names from a staged TypeScript/TSX file. */
function extractExportedComponents(source) {
	const exported = new Set();
	for (const m of source.matchAll(/export\s+(?:function|const|class)\s+([A-Z][A-Za-z0-9_]*)/g)) {
		exported.add(m[1]);
	}
	for (const m of source.matchAll(/export\s*\{([^}]+)\}/g)) {
		for (const rawPart of m[1].split(",")) {
			const trimmed = rawPart.trim();
			if (!trimmed || trimmed.startsWith("type ")) continue;
			const asMatch = trimmed.match(/\bas\s+([A-Za-z0-9_]+)/);
			const name = asMatch ? asMatch[1] : trimmed;
			if (/^[A-Z][A-Za-z0-9_]*$/.test(name)) {
				exported.add(name);
			}
		}
	}
	return [...exported].sort();
}

function generateShims(srcDir, lucideIconNames, moduleExports) {
	const libDir = path.join(srcDir, "lib");
	const shimsDir = path.join(srcDir, "shims");
	fs.mkdirSync(libDir, { recursive: true });
	fs.mkdirSync(shimsDir, { recursive: true });

	// 1. `<cache>/src/lib/utils.ts`
	fs.writeFileSync(
		path.join(libDir, "utils.ts"),
		`export { cn } from "cn";\n`,
		"utf8",
	);

	// 2. `<cache>/src/shims/icon-placeholder.tsx` importing ONLY referenced lucide icons (+ Circle fallback)
	const sortedIcons = [...new Set([...lucideIconNames, "Circle"])].sort();
	const iconShim = [
		`import * as React from "react";`,
		`import {`,
		...sortedIcons.map((name) => `\t${name},`),
		`} from "lucide-react";`,
		``,
		`const ICONS: Record<string, React.ComponentType<React.SVGProps<SVGSVGElement>>> = {`,
		...sortedIcons.map((name) => `\t${JSON.stringify(name)}: ${name},`),
		`};`,
		``,
		`export interface IconPlaceholderProps extends React.SVGProps<SVGSVGElement> {`,
		`\tlucide?: string;`,
		`\ttabler?: string;`,
		`\thugeicons?: string;`,
		`\tphosphor?: string;`,
		`\tremixicon?: string;`,
		`}`,
		``,
		`export function IconPlaceholder({`,
		`\tlucide,`,
		`\ttabler: _tabler,`,
		`\thugeicons: _hugeicons,`,
		`\tphosphor: _phosphor,`,
		`\tremixicon: _remixicon,`,
		`\t...props`,
		`}: IconPlaceholderProps) {`,
		`\tconst Comp = (lucide ? ICONS[lucide] : undefined) ?? Circle;`,
		`\treturn <Comp {...props} />;`,
		`}`,
		``,
	].join("\n");
	fs.writeFileSync(path.join(shimsDir, "icon-placeholder.tsx"), iconShim, "utf8");

	// 3. `<cache>/src/shims/next-themes.ts`
	const nextThemesShim = [
		`import * as React from "react";`,
		``,
		`function readDocTheme(): "dark" | "light" {`,
		`\tif (typeof document === "undefined") return "light";`,
		`\tconst root = document.documentElement;`,
		`\tif (`,
		`\t\troot.classList.contains("dark") ||`,
		`\t\troot.getAttribute("data-theme") === "dark" ||`,
		`\t\troot.getAttribute("data-mode") === "dark"`,
		`\t) {`,
		`\t\treturn "dark";`,
		`\t}`,
		`\treturn "light";`,
		`}`,
		``,
		`export function useTheme() {`,
		`\tconst [theme, setTheme] = React.useState<"dark" | "light">(readDocTheme);`,
		`\tReact.useEffect(() => {`,
		`\t\tif (typeof document === "undefined" || typeof MutationObserver === "undefined") return;`,
		`\t\tconst root = document.documentElement;`,
		`\t\tconst sync = () => setTheme(readDocTheme());`,
		`\t\tsync();`,
		`\t\tconst obs = new MutationObserver(sync);`,
		`\t\tobs.observe(root, { attributes: true, attributeFilter: ["class", "data-theme", "data-mode"] });`,
		`\t\treturn () => obs.disconnect();`,
		`\t}, []);`,
		`\treturn { theme, resolvedTheme: theme, systemTheme: theme, setTheme };`,
		`}`,
		``,
		`export function ThemeProvider({ children }: { children?: React.ReactNode }) {`,
		`\treturn React.createElement(React.Fragment, null, children);`,
		`}`,
		``,
	].join("\n");
	fs.writeFileSync(path.join(shimsDir, "next-themes.ts"), nextThemesShim, "utf8");

	// 4. `<cache>/src/shims/use-highlighted-code.ts` (lightweight plain-text line splitter, zero Shiki WASM)
	const highlightedCodeShim = [
		`export interface HighlightedToken {`,
		`\tcontent: string;`,
		`\tcolor?: string;`,
		`}`,
		``,
		`export function useHighlightedCode(code: string, _language?: string) {`,
		`\tconst lines = String(code ?? "").split("\\n").map((line) => [{ content: line }]);`,
		`\treturn { lines, isHighlighting: false };`,
		`}`,
		``,
	].join("\n");
	fs.writeFileSync(path.join(shimsDir, "use-highlighted-code.ts"), highlightedCodeShim, "utf8");

	// 5. `<cache>/src/registry-components.ts` — automatic registry of EVERY exported React component across all 64 UI modules.
	const importLines = [`import type * as React from "react";`];
	const mapLines = [];
	const registered = new Map();

	const sortedModules = [...moduleExports.entries()].sort(([a], [b]) => a.localeCompare(b));
	for (const [modName, { relImport, exports }] of sortedModules) {
		const ident = `mod_${modName.replace(/[^a-zA-Z0-9_]/g, "_")}`;
		importLines.push(`import * as ${ident} from ${JSON.stringify(relImport)};`);
		for (const expName of exports) {
			// Resolve the `sonner` vs `toast` `Toaster` collision cleanly:
			// `Toaster` always points to `sonner`, while Base UI `toast`'s `Toaster` is exposed as `ToastToaster`.
			let key = expName;
			if (expName === "Toaster" && modName === "toast") {
				key = "ToastToaster";
			}
			if (registered.has(key)) continue;
			registered.set(key, modName);
			mapLines.push(`\t${JSON.stringify(key)}: ${ident}.${expName} as React.ComponentType<any>,`);
		}
	}

	const barrelContent = [
		...importLines,
		``,
		`export const OFFICIAL_COMPONENTS: Record<string, React.ComponentType<any>> = {`,
		...mapLines,
		`};`,
		``,
	].join("\n");
	fs.writeFileSync(path.join(srcDir, "registry-components.ts"), barrelContent, "utf8");

	return { registeredComponents: registered };
}

async function fetchAndStageRegistry(style, cacheDir) {
	const regCacheDir = path.join(cacheDir, "registry");
	const srcDir = path.join(cacheDir, "src");
	const uiDir = path.join(srcDir, "ui");
	const hooksDir = path.join(srcDir, "hooks");
	fs.mkdirSync(regCacheDir, { recursive: true });
	fs.mkdirSync(uiDir, { recursive: true });
	fs.mkdirSync(hooksDir, { recursive: true });

	const indexUrl = `${REGISTRY_BASE_URL}/${style}/registry.json`;
	const indexDoc = await fetchJsonCached(indexUrl, path.join(regCacheDir, "registry.json"));
	const allItems = Array.isArray(indexDoc.items) ? indexDoc.items : [];

	const uiItems = allItems.filter(
		(item) => item?.type === "registry:ui" && Array.isArray(item.files) && item.files.length > 0,
	);
	const hookItems = allItems.filter(
		(item) => item?.type === "registry:hook" && item.name === "use-mobile",
	);
	const targetItems = [...uiItems, ...hookItems];

	const fetchedItems = await Promise.all(
		targetItems.map((item) =>
			fetchJsonCached(
				`${REGISTRY_BASE_URL}/${style}/${item.name}.json`,
				path.join(regCacheDir, `${item.name}.json`),
			),
		),
	);

	const registryDeps = new Set();
	const lucideIconNames = new Set();
	const moduleExports = new Map();

	for (const item of fetchedItems) {
		for (const dep of item.dependencies ?? []) {
			const pkgName = parsePackageName(dep);
			if (!EXCLUDED_REGISTRY_DEPS.has(pkgName)) {
				registryDeps.add(dep);
			}
		}

		const isHook = item.type === "registry:hook";
		for (const file of item.files ?? []) {
			const content = String(file.content ?? "");
			const baseName = path.basename(file.path);
			const kind = isHook || file.type === "registry:hook" ? "hook" : "ui";
			const destDir = kind === "hook" ? hooksDir : uiDir;
			const rewritten = rewriteRegistryImports(content, style, kind);
			fs.writeFileSync(path.join(destDir, baseName), rewritten, "utf8");

			for (const m of content.matchAll(/lucide=["']([^"']+)["']/g)) {
				lucideIconNames.add(m[1]);
			}

			if (kind === "ui") {
				const stem = baseName.replace(/\.(tsx|ts|jsx|js)$/, "");
				const exports = extractExportedComponents(rewritten);
				const prev = moduleExports.get(item.name);
				if (prev) {
					prev.exports = [...new Set([...prev.exports, ...exports])].sort();
				} else {
					moduleExports.set(item.name, {
						relImport: `./ui/${stem}`,
						exports,
					});
				}
			}
		}
	}

	const { registeredComponents } = generateShims(srcDir, lucideIconNames, moduleExports);

	return {
		srcDir,
		uiDir,
		uiModuleCount: uiItems.length,
		registryDeps: [...registryDeps].sort(),
		lucideIconCount: lucideIconNames.size,
		moduleExports,
		registeredComponents,
	};
}

function ensureMissingDeps(registryDeps, cacheDir) {
	const depsDir = path.join(cacheDir, "deps");
	const desktopNodeModules = path.join(desktopRoot, "node_modules");
	const cacheNodeModules = path.join(depsDir, "node_modules");

	const missing = [];
	for (const spec of registryDeps) {
		const pkgName = parsePackageName(spec);
		if (EXCLUDED_REGISTRY_DEPS.has(pkgName)) continue;
		const inDesktop = fs.existsSync(path.join(desktopNodeModules, pkgName, "package.json"));
		if (inDesktop) continue;
		const inCache = fs.existsSync(path.join(cacheNodeModules, pkgName, "package.json"));
		if (inCache) continue;
		missing.push(spec);
	}

	if (missing.length > 0) {
		fs.mkdirSync(depsDir, { recursive: true });
		const pkgJsonPath = path.join(depsDir, "package.json");
		if (!fs.existsSync(pkgJsonPath)) {
			fs.writeFileSync(
				pkgJsonPath,
				`${JSON.stringify({ name: "pine-shadcn-a2ui-deps", private: true }, null, 2)}\n`,
				"utf8",
			);
		}
		execFileSync(
			"npm",
			["install", "--no-audit", "--no-fund", "--no-save", "--legacy-peer-deps", ...missing],
			{
				cwd: depsDir,
				stdio: "pipe",
				env: { ...process.env, npm_config_loglevel: "error" },
			},
		);
	}

	return { depsDir, installed: missing };
}

function resolveFileWithExtensions(basePath) {
	const extensions = [".tsx", ".ts", ".jsx", ".js", ".mjs"];
	if (fs.existsSync(basePath) && fs.statSync(basePath).isFile()) {
		return basePath;
	}
	for (const ext of extensions) {
		const candidate = basePath + ext;
		if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
			return candidate;
		}
	}
	for (const ext of extensions) {
		const candidate = path.join(basePath, `index${ext}`);
		if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
			return candidate;
		}
	}
	return basePath;
}

/** Resolves staged shadcn files, shims, and strictly deduplicates shared packages to `desktop/node_modules`. */
function createShadcnResolvePlugin({ style, srcDir }) {
	const stylePrefix = `@/registry/${style}/`;
	return {
		name: "pine-shadcn-resolve",
		setup(pluginBuild) {
			// Virtual staged imports from `a2ui-shadcn-entry.tsx`
			pluginBuild.onResolve({ filter: /^@shadcn-staged\// }, (args) => {
				const rel = args.path.slice("@shadcn-staged/".length);
				return { path: resolveFileWithExtensions(path.join(srcDir, rel)) };
			});

			// Any remaining `@/` registry/component/hook/lib/icon imports
			pluginBuild.onResolve({ filter: /^@\// }, (args) => {
				if (args.path === "@/app/(create)/components/icon-placeholder") {
					return { path: path.join(srcDir, "shims", "icon-placeholder.tsx") };
				}
				if (args.path.endsWith("/use-highlighted-code")) {
					return { path: path.join(srcDir, "shims", "use-highlighted-code.ts") };
				}
				let rel = args.path.slice(2);
				if (args.path.startsWith(stylePrefix)) {
					rel = args.path.slice(stylePrefix.length);
				} else if (rel.startsWith("components/ui/")) {
					rel = `ui/${rel.slice("components/ui/".length)}`;
				}
				return { path: resolveFileWithExtensions(path.join(srcDir, rel)) };
			});

			// Shimmed external modules
			pluginBuild.onResolve({ filter: /^next-themes$/ }, () => ({
				path: path.join(srcDir, "shims", "next-themes.ts"),
			}));
			pluginBuild.onResolve({ filter: /^use-highlighted-code$/ }, () => ({
				path: path.join(srcDir, "shims", "use-highlighted-code.ts"),
			}));

			// Strictly deduplicate React, Base UI, Lucide, cn, clsx, tailwind-merge, cva to `desktop/node_modules`
			pluginBuild.onResolve({ filter: /^[^./]/ }, async (args) => {
				if (args.pluginData?.deduped) return null;
				const rootPkg = packageRootFromSpecifier(args.path);
				if (!DEDUPE_DESKTOP_PACKAGES.has(rootPkg)) return null;
				const resolved = await pluginBuild.resolve(args.path, {
					resolveDir: desktopRoot,
					kind: args.kind,
					pluginData: { deduped: true },
				});
				if (resolved.errors.length > 0) return null;
				return resolved;
			});
		},
	};
}

async function bundleCatalogJs({ outFile, style, srcDir, depsDir }) {
	const entryFile = path.join(desktopRoot, "scripts", "a2ui-shadcn-entry.tsx");
	const cacheNodeModules = path.join(depsDir, "node_modules");
	const nodePaths = [path.join(desktopRoot, "node_modules")];
	if (fs.existsSync(cacheNodeModules)) {
		nodePaths.push(cacheNodeModules);
	}

	const result = await build({
		entryPoints: [entryFile],
		outfile: outFile,
		bundle: true,
		format: "iife",
		platform: "browser",
		target: ["es2022", "chrome120", "safari17"],
		jsx: "automatic",
		minify: true,
		metafile: true,
		logLevel: "warning",
		absWorkingDir: desktopRoot,
		nodePaths,
		define: {
			"process.env.NODE_ENV": '"production"',
		},
		plugins: [createShadcnResolvePlugin({ style, srcDir })],
	});

	const inputs = Object.keys(result.metafile?.inputs ?? {});
	for (const input of inputs) {
		for (const forbidden of FORBIDDEN_MODULES) {
			if (input.includes(forbidden)) {
				throw new Error(`Forbidden module "${forbidden}" was bundled into catalog.js via ${input}`);
			}
		}
		// Ensure zero duplicate React copies from the temp deps cache.
		if (input.includes("pine-shadcn-a2ui-cache") && /node_modules\/react(-dom)?\//.test(input)) {
			throw new Error(`Duplicate React copy detected in bundle: ${input}`);
		}
	}

	return { inputCount: inputs.length };
}

function buildTailwindEntryCss() {
	return `
@import "tailwindcss";
@import "tw-animate-css";
@import "shadcn/tailwind.css";

@custom-variant dark (&:is(.dark *, [data-theme="dark"] *, [data-mode="dark"] *));

@theme static {
	--font-sans: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", "Segoe UI", system-ui, sans-serif;
	--font-mono: ui-monospace, "SF Mono", "JetBrains Mono", Menlo, Consolas, monospace;
}

@theme {
	--text-read: 0.9375rem;
	--text-read--line-height: 1.65;
	--animate-accordion-down: accordion-down 0.2s ease-out;
	--animate-accordion-up: accordion-up 0.2s ease-out;
	--animate-caret-blink: caret-blink 1.25s ease-out infinite;
	@keyframes accordion-down {
		from { height: 0; }
		to { height: var(--accordion-panel-height, auto); }
	}
	@keyframes accordion-up {
		from { height: var(--accordion-panel-height, auto); }
		to { height: 0; }
	}
	@keyframes caret-blink {
		0%, 70%, 100% { opacity: 1; }
		20%, 50% { opacity: 0; }
	}
}

@theme inline {
	--font-heading: var(--font-sans);
	--color-background: var(--background);
	--color-foreground: var(--foreground);
	--color-card: var(--card);
	--color-card-foreground: var(--card-foreground);
	--color-popover: var(--popover);
	--color-popover-foreground: var(--popover-foreground);
	--color-primary: var(--primary);
	--color-primary-foreground: var(--primary-foreground);
	--color-secondary: var(--secondary);
	--color-secondary-foreground: var(--secondary-foreground);
	--color-muted: var(--muted);
	--color-muted-foreground: var(--muted-foreground);
	--color-accent: var(--accent);
	--color-accent-foreground: var(--accent-foreground);
	--color-destructive: var(--destructive);
	--color-destructive-foreground: var(--destructive-foreground);
	--color-border: var(--border);
	--color-input: var(--input);
	--color-ring: var(--ring);
	--color-chart-1: var(--chart-1);
	--color-chart-2: var(--chart-2);
	--color-chart-3: var(--chart-3);
	--color-chart-4: var(--chart-4);
	--color-chart-5: var(--chart-5);
	--color-sidebar: var(--sidebar);
	--color-sidebar-foreground: var(--sidebar-foreground);
	--color-sidebar-primary: var(--sidebar-primary);
	--color-sidebar-primary-foreground: var(--sidebar-primary-foreground);
	--color-sidebar-accent: var(--sidebar-accent);
	--color-sidebar-accent-foreground: var(--sidebar-accent-foreground);
	--color-sidebar-border: var(--sidebar-border);
	--color-sidebar-ring: var(--sidebar-ring);
	--color-warn: var(--warn);
	--color-info: var(--info);
	--color-faint: var(--faint);
	--color-line-soft: var(--line-soft);
	--color-add: var(--add);
	--color-del: var(--del);
	--color-merged: var(--merged);
	--radius-sm: calc(var(--radius) * 0.6);
	--radius-md: calc(var(--radius) * 0.8);
	--radius-lg: var(--radius);
	--radius-xl: calc(var(--radius) * 1.4);
	--radius-2xl: calc(var(--radius) * 1.8);
	--radius-3xl: calc(var(--radius) * 2.2);
	--radius-4xl: calc(var(--radius) * 2.6);
}

/* Neutral shadcn/ui fallback variables ONLY inside @layer base so unlayered workspace theme.css always wins at 0 ms. */
@layer base {
	:root {
		--background: oklch(1 0 0);
		--foreground: oklch(0.145 0 0);
		--card: oklch(1 0 0);
		--card-foreground: oklch(0.145 0 0);
		--popover: oklch(1 0 0);
		--popover-foreground: oklch(0.145 0 0);
		--primary: oklch(0.205 0 0);
		--primary-foreground: oklch(0.985 0 0);
		--secondary: oklch(0.97 0 0);
		--secondary-foreground: oklch(0.205 0 0);
		--muted: oklch(0.97 0 0);
		--muted-foreground: oklch(0.556 0 0);
		--accent: oklch(0.97 0 0);
		--accent-foreground: oklch(0.205 0 0);
		--destructive: oklch(0.577 0.245 27.325);
		--destructive-foreground: oklch(0.985 0 0);
		--border: oklch(0.922 0 0);
		--input: oklch(0.922 0 0);
		--ring: oklch(0.708 0 0);
		--radius: 0.625rem;
		--chart-1: oklch(0.646 0.222 41.116);
		--chart-2: oklch(0.6 0.118 184.704);
		--chart-3: oklch(0.398 0.07 227.392);
		--chart-4: oklch(0.828 0.189 84.429);
		--chart-5: oklch(0.769 0.188 70.08);
		--sidebar: oklch(0.985 0 0);
		--sidebar-foreground: oklch(0.145 0 0);
		--sidebar-primary: oklch(0.205 0 0);
		--sidebar-primary-foreground: oklch(0.985 0 0);
		--sidebar-accent: oklch(0.97 0 0);
		--sidebar-accent-foreground: oklch(0.205 0 0);
		--sidebar-border: oklch(0.922 0 0);
		--sidebar-ring: oklch(0.708 0 0);
		--warn: oklch(0.666 0.179 58.318);
		--info: oklch(0.546 0.245 262.881);
		--faint: oklch(0.65 0 0);
		--line-soft: oklch(0.94 0 0);
		--add: oklch(0.596 0.145 163.225);
		--del: oklch(0.577 0.245 27.325);
		--merged: oklch(0.541 0.281 293.009);
		color-scheme: light;
	}

	:root.dark,
	:root[data-theme="dark"],
	:root[data-mode="dark"] {
		--background: oklch(0.145 0 0);
		--foreground: oklch(0.985 0 0);
		--card: oklch(0.205 0 0);
		--card-foreground: oklch(0.985 0 0);
		--popover: oklch(0.205 0 0);
		--popover-foreground: oklch(0.985 0 0);
		--primary: oklch(0.922 0 0);
		--primary-foreground: oklch(0.205 0 0);
		--secondary: oklch(0.269 0 0);
		--secondary-foreground: oklch(0.985 0 0);
		--muted: oklch(0.269 0 0);
		--muted-foreground: oklch(0.708 0 0);
		--accent: oklch(0.269 0 0);
		--accent-foreground: oklch(0.985 0 0);
		--destructive: oklch(0.704 0.191 22.216);
		--destructive-foreground: oklch(0.985 0 0);
		--border: oklch(1 0 0 / 10%);
		--input: oklch(1 0 0 / 15%);
		--ring: oklch(0.556 0 0);
		--chart-1: oklch(0.488 0.243 264.376);
		--chart-2: oklch(0.696 0.17 162.48);
		--chart-3: oklch(0.769 0.188 70.08);
		--chart-4: oklch(0.627 0.265 303.9);
		--chart-5: oklch(0.645 0.246 16.439);
		--sidebar: oklch(0.205 0 0);
		--sidebar-foreground: oklch(0.985 0 0);
		--sidebar-primary: oklch(0.488 0.243 264.376);
		--sidebar-primary-foreground: oklch(0.985 0 0);
		--sidebar-accent: oklch(0.269 0 0);
		--sidebar-accent-foreground: oklch(0.985 0 0);
		--sidebar-border: oklch(1 0 0 / 10%);
		--sidebar-ring: oklch(0.556 0 0);
		--warn: oklch(0.828 0.189 84.429);
		--info: oklch(0.707 0.165 254.624);
		--faint: oklch(0.556 0 0);
		--line-soft: oklch(1 0 0 / 7%);
		--add: oklch(0.696 0.17 162.48);
		--del: oklch(0.704 0.191 22.216);
		--merged: oklch(0.702 0.183 293.541);
		color-scheme: dark;
	}

	* {
		border-color: var(--border);
		outline-color: color-mix(in oklab, var(--ring) 50%, transparent);
	}

	body {
		background-color: var(--background);
		color: var(--foreground);
		font-family: var(--font-sans);
		margin: 0;
	}
}
`;
}

function scopeTailwindLayers(css) {
	return css
		.replace(/^@layer properties;/gm, `@layer ${LAYER_PREFIX}.properties;`)
		.replace(
			/^@layer theme, base, components, utilities;/gm,
			`@layer ${LAYER_PREFIX}.theme, ${LAYER_PREFIX}.base, ${LAYER_PREFIX}.components, ${LAYER_PREFIX}.utilities;`,
		)
		.replace(
			/^@layer (properties|theme|base|components|utilities) \{/gm,
			`@layer ${LAYER_PREFIX}.$1 {`,
		);
}

async function compileCatalogCss({ outFile, uiDir }) {
	const twNodeUrl = pathToFileURL(
		path.join(desktopRoot, "node_modules", "@tailwindcss", "node", "dist", "index.mjs"),
	).href;
	const { compile, optimize } = await import(twNodeUrl);
	const desktopRequire = createRequire(path.join(desktopRoot, "package.json"));
	const { Scanner } = desktopRequire("@tailwindcss/oxide");

	const compiled = await compile(buildTailwindEntryCss(), {
		base: path.join(desktopRoot, "src"),
		onDependency() {},
	});

	const scanner = new Scanner({
		sources: [
			{ base: path.join(desktopRoot, "scripts"), pattern: "a2ui-shadcn-entry.tsx", negated: false },
			{ base: uiDir, pattern: "*.tsx", negated: false },
		],
	});

	const scanned = scanner.scan();
	const candidates = [...new Set([...scanned, ...EXTRA_UTILITY_CANDIDATES])];
	const rawCss = compiled.build(candidates);
	const scopedCss = scopeTailwindLayers(rawCss);
	const optimized = optimize(scopedCss, { minify: true });

	fs.writeFileSync(outFile, `${optimized.code}\n`, "utf8");
	return { candidateCount: candidates.length };
}

function buildCatalogManifest({ style, registeredComponents, uiModuleCount }) {
	const dynStr = { $ref: "#/$defs/DynamicString" };
	const dynNum = { $ref: "#/$defs/DynamicNumber" };
	const dynBool = { $ref: "#/$defs/DynamicBoolean" };
	const actionRef = { $ref: "#/$defs/ActionRef" };
	const childList = { $ref: "#/$defs/ChildList" };
	const spacing = { $ref: "#/$defs/Spacing" };
	const tone = { $ref: "#/$defs/Tone" };
	const iconName = { $ref: "#/$defs/IconName" };
	const className = { type: "string", description: "Additional Tailwind utility classes." };

	const obj = (description, properties = {}, category) => ({
		type: "object",
		...(category ? { category } : {}),
		description,
		properties: {
			id: { type: "string" },
			component: { type: "string" },
			"@catalogId": { type: "string" },
			...properties,
			className,
		},
		additionalProperties: false,
	});

	const withChildren = (description, properties = {}, category) =>
		obj(description, { children: childList, ...properties }, category);

	const components = {
		// Layout & typography primitives
		Stack: withChildren("Flexbox container arranging children vertically or horizontally.", {
			direction: { type: "string", enum: ["vertical", "horizontal"], default: "vertical" },
			gap: spacing,
			align: { type: "string", enum: ["start", "center", "end", "stretch", "baseline"] },
			justify: { type: "string", enum: ["start", "center", "end", "between", "around", "evenly"] },
			padding: spacing,
			wrap: dynBool,
			fullWidth: dynBool,
		}, "layout"),
		Grid: withChildren("CSS Grid container for multi-column layouts.", {
			columns: { oneOf: [{ type: "integer", minimum: 1, maximum: 6 }, { const: "auto" }] },
			gap: spacing,
			align: { type: "string", enum: ["start", "center", "end", "stretch"] },
			padding: spacing,
		}, "layout"),
		Box: withChildren("Generic surface/spacing container.", {
			padding: spacing,
			surface: { type: "string", enum: ["transparent", "background", "card", "muted", "secondary"] },
			rounded: { type: "string", enum: ["none", "sm", "md", "lg", "xl", "full"] },
			maxWidth: { type: "string", enum: ["sm", "md", "lg", "xl", "2xl", "full"] },
			bordered: dynBool,
			centered: dynBool,
		}, "layout"),
		Text: withChildren("Body or caption text paragraph (or inline span).", {
			text: dynStr,
			size: { type: "string", enum: ["xs", "sm", "base", "read", "lg"], default: "sm" },
			tone,
			weight: { type: "string", enum: ["normal", "medium", "semibold", "bold"] },
			align: { type: "string", enum: ["left", "center", "right"] },
			truncate: dynBool,
			mono: dynBool,
			inline: dynBool,
		}, "typography"),
		Heading: withChildren("Section or page heading (h1-h4).", {
			text: dynStr,
			level: { type: "integer", enum: [1, 2, 3, 4], default: 2 },
			tone,
		}, "typography"),
		Code: obj("Inline monospace code or fenced code block.", {
			code: dynStr,
			text: dynStr,
			block: dynBool,
			language: { type: "string" },
		}, "typography"),
		Icon: obj("Curated Lucide vector icon.", {
			name: iconName,
			size: { type: "string", enum: ["xs", "sm", "md", "lg"], default: "md" },
			tone,
		}, "typography"),

		// Accordion
		Accordion: withChildren("Vertically stacked collapsible sections (Base UI). Accepts string or string[] value and optional items[] shorthand.", {
			value: { oneOf: [dynStr, { type: "array", items: { type: "string" } }] },
			defaultValue: { oneOf: [dynStr, { type: "array", items: { type: "string" } }] },
			multiple: dynBool,
			disabled: dynBool,
			items: {
				type: "array",
				items: {
					type: "object",
					properties: {
						value: { type: "string" },
						trigger: { type: "string" },
						content: { type: "string" },
						contentId: { type: "string" },
						disabled: { type: "boolean" },
					},
					required: ["value", "trigger"],
				},
			},
			action: actionRef,
		}, "accordion"),
		AccordionItem: withChildren("Single collapsible section inside Accordion.", {
			value: dynStr,
			disabled: dynBool,
		}, "accordion"),
		AccordionTrigger: withChildren("Header button toggling an AccordionItem.", { text: dynStr }, "accordion"),
		AccordionContent: withChildren("Animated panel content inside an AccordionItem.", { text: dynStr }, "accordion"),

		// RadioGroup
		RadioGroup: withChildren("Mutually exclusive radio button group supporting explicit RadioGroupItem children or options[] shorthand.", {
			value: dynStr,
			defaultValue: dynStr,
			disabled: dynBool,
			options: {
				type: "array",
				items: {
					oneOf: [
						{ type: "string" },
						{
							type: "object",
							properties: {
								value: { type: "string" },
								label: { type: "string" },
								description: { type: "string" },
								disabled: { type: "boolean" },
							},
							required: ["value", "label"],
						},
					],
				},
			},
			action: actionRef,
		}, "radio-group"),
		RadioGroupItem: obj("Individual radio option inside a RadioGroup.", {
			value: dynStr,
			label: dynStr,
			disabled: dynBool,
		}, "radio-group"),

		// Pagination
		Pagination: withChildren("Page navigation bar supporting composable children or page/totalPages shorthand.", {
			page: dynNum,
			totalPages: dynNum,
			action: actionRef,
		}, "pagination"),
		PaginationContent: withChildren("List container inside Pagination.", {}, "pagination"),
		PaginationItem: withChildren("Item wrapper inside PaginationContent.", {}, "pagination"),
		PaginationLink: withChildren("Page number link button.", {
			text: dynStr,
			href: dynStr,
			isActive: dynBool,
			size: { type: "string", enum: ["icon", "default"], default: "icon" },
			action: actionRef,
		}, "pagination"),
		PaginationPrevious: obj("Previous page link button.", {
			text: dynStr,
			href: dynStr,
			action: actionRef,
		}, "pagination"),
		PaginationNext: obj("Next page link button.", {
			text: dynStr,
			href: dynStr,
			action: actionRef,
		}, "pagination"),
		PaginationEllipsis: obj("Ellipsis indicator for skipped pages.", {}, "pagination"),

		// NativeSelect
		NativeSelect: withChildren("Styled native HTML select supporting children or options[] shorthand.", {
			value: dynStr,
			defaultValue: dynStr,
			placeholder: dynStr,
			size: { type: "string", enum: ["default", "sm"], default: "default" },
			disabled: dynBool,
			invalid: dynBool,
			options: {
				type: "array",
				items: {
					oneOf: [
						{ type: "string" },
						{
							type: "object",
							properties: {
								value: { type: "string" },
								label: { type: "string" },
								disabled: { type: "boolean" },
								group: { type: "string" },
							},
							required: ["value", "label"],
						},
					],
				},
			},
			action: actionRef,
		}, "native-select"),
		NativeSelectOption: withChildren("Option inside NativeSelect.", {
			value: dynStr,
			text: dynStr,
			label: dynStr,
			disabled: dynBool,
		}, "native-select"),
		NativeSelectOptGroup: withChildren("Option group inside NativeSelect.", {
			label: dynStr,
			disabled: dynBool,
		}, "native-select"),

		// AspectRatio
		AspectRatio: withChildren("Maintains a fixed aspect ratio box (e.g. 1.777 or '16/9').", {
			ratio: { oneOf: [dynNum, dynStr], default: 1.777778 },
		}, "aspect-ratio"),

		// Calendar
		Calendar: obj("Interactive date picker calendar powered by react-day-picker. Accepts and emits ISO YYYY-MM-DD dates.", {
			mode: { type: "string", enum: ["single", "multiple", "range"], default: "single" },
			selected: { oneOf: [dynStr, { type: "array", items: { type: "string" } }, { type: "object" }] },
			defaultSelected: { oneOf: [dynStr, { type: "array", items: { type: "string" } }, { type: "object" }] },
			defaultMonth: dynStr,
			showOutsideDays: dynBool,
			numberOfMonths: dynNum,
			captionLayout: { type: "string", enum: ["label", "dropdown", "dropdown-months", "dropdown-years"], default: "label" },
			action: actionRef,
		}, "calendar"),

		// Carousel
		Carousel: withChildren("Swipeable carousel powered by embla-carousel-react.", {
			orientation: { type: "string", enum: ["horizontal", "vertical"], default: "horizontal" },
			loop: dynBool,
			align: { type: "string", enum: ["start", "center", "end"], default: "center" },
			showControls: dynBool,
		}, "carousel"),
		CarouselContent: withChildren("Track container holding CarouselItem slides.", {}, "carousel"),
		CarouselItem: withChildren("Individual slide inside CarouselContent.", {}, "carousel"),
		CarouselPrevious: obj("Previous slide control button.", {
			variant: { type: "string", enum: ["default", "outline", "secondary", "ghost"] },
			size: { type: "string", enum: ["icon", "icon-sm", "icon-xs"] },
		}, "carousel"),
		CarouselNext: obj("Next slide control button.", {
			variant: { type: "string", enum: ["default", "outline", "secondary", "ghost"] },
			size: { type: "string", enum: ["icon", "icon-sm", "icon-xs"] },
		}, "carousel"),

		// Chart
		Chart: withChildren("Declarative Recharts chart wrapped in official ChartContainer + ChartTooltipContent.", {
			chartType: { type: "string", enum: ["bar", "line", "area"], default: "bar" },
			data: { type: "array", items: { type: "object" } },
			xKey: { type: "string", description: "Row key for X axis labels." },
			series: {
				type: "array",
				items: {
					type: "object",
					properties: {
						key: { type: "string" },
						label: { type: "string" },
						color: { type: "string" },
					},
					required: ["key"],
				},
			},
			height: dynNum,
			showGrid: dynBool,
			showTooltip: dynBool,
			showLegend: dynBool,
			showYAxis: dynBool,
			stacked: dynBool,
			curved: dynBool,
			radius: dynNum,
		}, "chart"),
		ChartContainer: withChildren("Official shadcn ChartContainer supporting declarative data/series or custom chart children.", {
			chartType: { type: "string", enum: ["bar", "line", "area"], default: "bar" },
			data: { type: "array", items: { type: "object" } },
			xKey: { type: "string" },
			series: { type: "array", items: { type: "object" } },
			config: { type: "object" },
			height: dynNum,
		}, "chart"),

		// Drawer
		Drawer: withChildren("Swipeable edge drawer powered by Base UI Drawer.", {
			open: dynBool,
			defaultOpen: dynBool,
			modal: dynBool,
			showSwipeHandle: dynBool,
			swipeDirection: { type: "string", enum: ["down", "up", "left", "right"], default: "down" },
			triggerLabel: dynStr,
			title: dynStr,
			description: dynStr,
			action: actionRef,
		}, "drawer"),
		DrawerTrigger: withChildren("Button opening a Drawer.", { text: dynStr }, "drawer"),
		DrawerContent: withChildren("Sliding panel content of a Drawer.", {}, "drawer"),
		DrawerHeader: withChildren("Header section inside DrawerContent.", {}, "drawer"),
		DrawerTitle: withChildren("Heading inside DrawerHeader.", { text: dynStr }, "drawer"),
		DrawerDescription: withChildren("Subtitle inside DrawerHeader.", { text: dynStr }, "drawer"),
		DrawerFooter: withChildren("Footer actions bar inside DrawerContent.", {}, "drawer"),
		DrawerClose: withChildren("Button closing the Drawer.", { text: dynStr }, "drawer"),
		DrawerSwipeHandle: obj("Drag handle indicator inside DrawerContent.", {}, "drawer"),

		// NavigationMenu
		NavigationMenu: withChildren("Horizontal site navigation bar with dropdown panels.", {
			align: { type: "string", enum: ["start", "center", "end"], default: "start" },
			items: {
				type: "array",
				items: {
					type: "object",
					properties: {
						label: { type: "string" },
						href: { type: "string" },
						active: { type: "boolean" },
					},
					required: ["label"],
				},
			},
			action: actionRef,
		}, "navigation-menu"),
		NavigationMenuList: withChildren("List of NavigationMenuItem entries.", {}, "navigation-menu"),
		NavigationMenuItem: withChildren("Item inside NavigationMenuList.", { value: dynStr }, "navigation-menu"),
		NavigationMenuTrigger: withChildren("Trigger opening a NavigationMenuContent panel.", { text: dynStr }, "navigation-menu"),
		NavigationMenuContent: withChildren("Popup content panel inside NavigationMenuItem.", {}, "navigation-menu"),
		NavigationMenuLink: withChildren("Navigational link item.", {
			text: dynStr,
			href: dynStr,
			active: dynBool,
			action: actionRef,
		}, "navigation-menu"),

		// Menubar
		Menubar: withChildren("Desktop application menu bar with dropdown menus.", {}, "menubar"),
		MenubarMenu: withChildren("Single top-level menu inside Menubar.", {}, "menubar"),
		MenubarTrigger: withChildren("Menu bar button opening MenubarContent.", { text: dynStr }, "menubar"),
		MenubarContent: withChildren("Dropdown popup panel inside MenubarMenu.", {}, "menubar"),
		MenubarItem: withChildren("Action row inside MenubarContent.", {
			text: dynStr,
			icon: iconName,
			inset: dynBool,
			variant: { type: "string", enum: ["default", "destructive"], default: "default" },
			disabled: dynBool,
			action: actionRef,
		}, "menubar"),
		MenubarSeparator: obj("Divider line inside MenubarContent.", {}, "menubar"),
		MenubarShortcut: withChildren("Right-aligned keyboard shortcut hint.", { text: dynStr }, "menubar"),
		MenubarLabel: withChildren("Section heading inside MenubarContent.", { text: dynStr, inset: dynBool }, "menubar"),
		MenubarCheckboxItem: withChildren("Checkable menu item inside MenubarContent.", {
			text: dynStr,
			checked: dynBool,
			inset: dynBool,
			disabled: dynBool,
			action: actionRef,
		}, "menubar"),
		MenubarRadioGroup: withChildren("Radio group inside MenubarContent.", { value: dynStr, action: actionRef }, "menubar"),
		MenubarRadioItem: withChildren("Radio option inside MenubarRadioGroup.", {
			value: dynStr,
			text: dynStr,
			inset: dynBool,
			disabled: dynBool,
		}, "menubar"),

		// Toaster & DirectionProvider
		Toaster: obj("Sonner toast notification host synchronized with document dark/light mode.", {
			position: {
				type: "string",
				enum: ["top-left", "top-center", "top-right", "bottom-left", "bottom-center", "bottom-right"],
				default: "bottom-right",
			},
			richColors: dynBool,
			expand: dynBool,
			closeButton: dynBool,
			visibleToasts: dynNum,
		}, "sonner"),
		DirectionProvider: withChildren("Sets LTR/RTL reading direction for Base UI components and descendants.", {
			direction: { type: "string", enum: ["ltr", "rtl"], default: "ltr" },
			dir: { type: "string", enum: ["ltr", "rtl"] },
		}, "direction"),

		// Core shadcn/ui components
		Card: withChildren("Elevated card surface supporting title/description shorthand or composable CardHeader/CardContent/CardFooter.", {
			size: { type: "string", enum: ["default", "sm"], default: "default" },
			title: dynStr,
			description: dynStr,
		}, "card"),
		CardHeader: withChildren("Header section of a Card.", {}, "card"),
		CardTitle: withChildren("Title text inside CardHeader.", { text: dynStr }, "card"),
		CardDescription: withChildren("Muted description text inside CardHeader.", { text: dynStr }, "card"),
		CardAction: withChildren("Top-right action slot inside CardHeader.", {}, "card"),
		CardContent: withChildren("Main body section of a Card.", { text: dynStr }, "card"),
		CardFooter: withChildren("Bottom footer bar of a Card.", {}, "card"),
		Badge: withChildren("Compact status or metadata pill.", {
			label: dynStr,
			text: dynStr,
			variant: { type: "string", enum: ["default", "secondary", "destructive", "outline", "ghost", "link"], default: "default" },
			icon: iconName,
		}, "badge"),
		Button: withChildren("Interactive button firing an A2UI action on click.", {
			label: dynStr,
			text: dynStr,
			variant: { type: "string", enum: ["default", "outline", "secondary", "ghost", "destructive", "link"], default: "default" },
			size: { type: "string", enum: ["default", "xs", "sm", "lg", "icon", "icon-xs", "icon-sm", "icon-lg"], default: "default" },
			icon: iconName,
			iconEnd: iconName,
			disabled: dynBool,
			action: actionRef,
		}, "button"),
		Input: obj("Single-line text input.", {
			value: dynStr,
			defaultValue: dynStr,
			placeholder: dynStr,
			type: { type: "string", default: "text" },
			disabled: dynBool,
			readOnly: dynBool,
			invalid: dynBool,
			action: actionRef,
		}, "input"),
		Textarea: obj("Multi-line auto-sizing text area.", {
			value: dynStr,
			defaultValue: dynStr,
			placeholder: dynStr,
			rows: dynNum,
			disabled: dynBool,
			readOnly: dynBool,
			invalid: dynBool,
			action: actionRef,
		}, "textarea"),
		Label: withChildren("Form field label.", { text: dynStr, label: dynStr, htmlFor: { type: "string" } }, "label"),
		Separator: obj("Horizontal or vertical hairline divider.", {
			orientation: { type: "string", enum: ["horizontal", "vertical"], default: "horizontal" },
		}, "separator"),
		Switch: obj("Boolean toggle switch.", {
			checked: dynBool,
			defaultChecked: dynBool,
			size: { type: "string", enum: ["default", "sm"], default: "default" },
			label: dynStr,
			disabled: dynBool,
			action: actionRef,
		}, "switch"),
		Slider: obj("Numeric range slider.", {
			value: { oneOf: [dynNum, { type: "array", items: { type: "number" } }] },
			defaultValue: { oneOf: [dynNum, { type: "array", items: { type: "number" } }] },
			min: dynNum,
			max: dynNum,
			step: dynNum,
			disabled: dynBool,
			action: actionRef,
		}, "slider"),
		Checkbox: obj("Boolean checkbox control.", {
			checked: dynBool,
			defaultChecked: dynBool,
			label: dynStr,
			disabled: dynBool,
			invalid: dynBool,
			action: actionRef,
		}, "checkbox"),
		Progress: withChildren("Horizontal progress bar with optional label and value.", {
			value: { oneOf: [dynNum, { type: "null" }] },
			max: dynNum,
			label: dynStr,
			showValue: dynBool,
		}, "progress"),
		Alert: withChildren("Callout banner for status or warnings.", {
			variant: { type: "string", enum: ["default", "destructive"], default: "default" },
			title: dynStr,
			description: dynStr,
			icon: iconName,
		}, "alert"),
		AlertTitle: withChildren("Heading inside an Alert.", { text: dynStr }, "alert"),
		AlertDescription: withChildren("Body text inside an Alert.", { text: dynStr }, "alert"),
		AlertAction: withChildren("Action slot pinned top-right in an Alert.", {}, "alert"),
		Tabs: withChildren("Tabbed view switcher supporting tabs[] shorthand or composable TabsList/TabsTrigger/TabsContent.", {
			value: dynStr,
			defaultValue: dynStr,
			orientation: { type: "string", enum: ["horizontal", "vertical"], default: "horizontal" },
			variant: { type: "string", enum: ["default", "line"], default: "default" },
			tabs: { type: "array", items: { type: "object" } },
			action: actionRef,
		}, "tabs"),
		TabsList: withChildren("Container for TabsTrigger buttons.", {
			variant: { type: "string", enum: ["default", "line"], default: "default" },
		}, "tabs"),
		TabsTrigger: withChildren("Individual tab button.", {
			value: dynStr,
			label: dynStr,
			text: dynStr,
			icon: iconName,
			disabled: dynBool,
		}, "tabs"),
		TabsContent: withChildren("Panel shown when its matching tab value is active.", {
			value: dynStr,
			text: dynStr,
		}, "tabs"),
		Toggle: withChildren("Two-state toggle button.", {
			pressed: dynBool,
			defaultPressed: dynBool,
			variant: { type: "string", enum: ["default", "outline"], default: "default" },
			size: { type: "string", enum: ["default", "sm", "lg"], default: "default" },
			text: dynStr,
			icon: iconName,
			disabled: dynBool,
			action: actionRef,
		}, "toggle"),
		ToggleGroup: withChildren("Grouped toggle buttons.", {
			value: { oneOf: [dynStr, { type: "array", items: { type: "string" } }] },
			defaultValue: { oneOf: [dynStr, { type: "array", items: { type: "string" } }] },
			multiple: dynBool,
			variant: { type: "string", enum: ["default", "outline"], default: "default" },
			size: { type: "string", enum: ["default", "sm", "lg"], default: "default" },
			spacing: dynNum,
			orientation: { type: "string", enum: ["horizontal", "vertical"], default: "horizontal" },
			disabled: dynBool,
			options: { type: "array" },
			action: actionRef,
		}, "toggle-group"),
		ToggleGroupItem: withChildren("Option inside ToggleGroup.", {
			value: dynStr,
			label: dynStr,
			text: dynStr,
			icon: iconName,
			disabled: dynBool,
		}, "toggle-group"),
		Select: withChildren("Dropdown selector supporting options[] shorthand or composable children.", {
			value: dynStr,
			defaultValue: dynStr,
			placeholder: dynStr,
			size: { type: "string", enum: ["default", "sm"], default: "default" },
			disabled: dynBool,
			options: { type: "array" },
			action: actionRef,
		}, "select"),
		SelectTrigger: withChildren("Trigger button for Select.", {
			size: { type: "string", enum: ["default", "sm"], default: "default" },
			placeholder: dynStr,
		}, "select"),
		SelectValue: obj("Displays the selected option label.", { placeholder: dynStr }, "select"),
		SelectContent: withChildren("Popup list container for Select.", {}, "select"),
		SelectGroup: withChildren("Option group inside SelectContent.", {}, "select"),
		SelectLabel: withChildren("Heading label inside SelectGroup.", { text: dynStr }, "select"),
		SelectItem: withChildren("Selectable option row.", {
			value: dynStr,
			label: dynStr,
			text: dynStr,
			disabled: dynBool,
		}, "select"),
		SelectSeparator: obj("Divider between Select groups.", {}, "select"),
		Table: withChildren("Data table supporting columns[]/rows[] shorthand or composable TableHeader/TableBody/TableRow/TableCell.", {
			caption: dynStr,
			columns: { type: "array" },
			rows: { type: "array" },
		}, "table"),
		Avatar: withChildren("Circular user/agent avatar with image, fallback initials, and optional badge.", {
			src: dynStr,
			alt: dynStr,
			fallback: dynStr,
			size: { type: "string", enum: ["default", "sm", "lg"], default: "default" },
			badge: dynBool,
		}, "avatar"),
		Empty: withChildren("Centered empty-state placeholder.", {
			title: dynStr,
			description: dynStr,
			icon: iconName,
		}, "empty"),
		Collapsible: withChildren("Expandable disclosure section.", {
			open: dynBool,
			defaultOpen: dynBool,
			title: dynStr,
			disabled: dynBool,
			action: actionRef,
		}, "collapsible"),
		ScrollArea: withChildren("Styled scrollable viewport container.", {
			height: { oneOf: [{ type: "number" }, { type: "string" }] },
			maxHeight: { oneOf: [{ type: "number" }, { type: "string" }] },
			orientation: { type: "string", enum: ["vertical", "horizontal"] },
		}, "scroll-area"),
		InputOTP: withChildren("Segmented one-time passcode input.", {
			maxLength: { type: "integer", default: 6 },
			value: dynStr,
			defaultValue: dynStr,
			disabled: dynBool,
			action: actionRef,
		}, "input-otp"),
		Dialog: withChildren("Modal dialog overlay.", {
			open: dynBool,
			defaultOpen: dynBool,
			triggerLabel: dynStr,
			title: dynStr,
			description: dynStr,
			action: actionRef,
		}, "dialog"),
		AlertDialog: withChildren("Confirmation alert dialog overlay.", {
			open: dynBool,
			defaultOpen: dynBool,
			triggerLabel: dynStr,
			title: dynStr,
			description: dynStr,
			action: actionRef,
		}, "alert-dialog"),
		Sheet: withChildren("Slide-over side sheet overlay.", {
			open: dynBool,
			defaultOpen: dynBool,
			side: { type: "string", enum: ["top", "right", "bottom", "left"], default: "right" },
			triggerLabel: dynStr,
			title: dynStr,
			description: dynStr,
			action: actionRef,
		}, "sheet"),
		Popover: withChildren("Anchored floating popover panel.", {
			open: dynBool,
			defaultOpen: dynBool,
			triggerLabel: dynStr,
			title: dynStr,
			description: dynStr,
			action: actionRef,
		}, "popover"),
		Tooltip: withChildren("Hover/focus tooltip popup.", {
			content: dynStr,
			open: dynBool,
			defaultOpen: dynBool,
		}, "tooltip"),
		ResizablePanelGroup: withChildren("Resizable split-pane layout container.", {
			orientation: { type: "string", enum: ["horizontal", "vertical"], default: "horizontal" },
		}, "resizable"),
		ResizablePanel: withChildren("Individual resizable panel.", {
			defaultSize: { oneOf: [dynNum, dynStr] },
			minSize: { oneOf: [dynNum, dynStr] },
			maxSize: { oneOf: [dynNum, dynStr] },
		}, "resizable"),
		ResizableHandle: obj("Draggable divider between ResizablePanel siblings.", {
			withHandle: dynBool,
		}, "resizable"),
		CodeBlock: withChildren("Styled code block with header and copy button.", {
			code: dynStr,
			title: dynStr,
			language: dynStr,
			variant: { type: "string", enum: ["default", "flat"], default: "default" },
			size: { type: "string", enum: ["default", "sm"], default: "default" },
			lineNumbers: dynBool,
			showCopy: dynBool,
		}, "code-block"),
		Skeleton: obj("Animated loading placeholder block.", {}, "skeleton"),
		Spinner: obj("Animated loading spinner icon.", {}, "spinner"),
		Kbd: withChildren("Keyboard shortcut keycap.", { text: dynStr }, "kbd"),
		KbdGroup: withChildren("Grouped keyboard shortcut keycaps.", {}, "kbd"),
	};

	// Auto-register EVERY remaining exported official React component from all 64 staged modules.
	for (const [compName, modName] of registeredComponents.entries()) {
		if (Object.prototype.hasOwnProperty.call(components, compName)) continue;
		components[compName] = {
			type: "object",
			category: modName,
			description: `Official shadcn/ui (${style}) ${compName} component from "${modName}".`,
			properties: {
				id: { type: "string" },
				component: { type: "string" },
				"@catalogId": { type: "string" },
				children: childList,
				text: dynStr,
				label: dynStr,
				action: actionRef,
				className,
			},
			additionalProperties: true,
		};
	}

	return {
		$schema: "https://json-schema.org/draft/2020-12/schema",
		$id: "https://pine.pmnd.rs/a2ui/catalogs/shadcn-ui/v1/catalog.json",
		catalogId: CATALOG_ID,
		protocolVersion: "1.0",
		title: `shadcn/ui (${style})`,
		description: `Official complete shadcn/ui (${style}) component library (${uiModuleCount} modules, ${Object.keys(components).length} components) packaged as a standalone A2UI v1.0 Catalog Pack.`,
		version: "1.0.0",
		$defs: {
			PointerRef: {
				type: "object",
				description: "RFC 6901 JSON Pointer binding into the surface dataModel.",
				properties: {
					path: { type: "string", pattern: "^(/.*)?$" },
					default: {},
				},
				required: ["path"],
			},
			DynamicString: {
				oneOf: [{ type: "string" }, { $ref: "#/$defs/PointerRef" }],
			},
			DynamicNumber: {
				oneOf: [{ type: "number" }, { $ref: "#/$defs/PointerRef" }],
			},
			DynamicBoolean: {
				oneOf: [{ type: "boolean" }, { $ref: "#/$defs/PointerRef" }],
			},
			ActionRef: {
				oneOf: [
					{ type: "string" },
					{
						type: "object",
						properties: {
							name: { type: "string" },
							context: { type: "object" },
						},
						required: ["name"],
					},
				],
			},
			ChildList: {
				oneOf: [
					{ type: "array", items: { type: "string" } },
					{
						type: "object",
						properties: {
							componentId: { type: "string" },
							path: { type: "string" },
						},
						required: ["componentId", "path"],
					},
				],
			},
			Spacing: {
				type: "string",
				enum: ["none", "xs", "sm", "md", "lg", "xl"],
			},
			Tone: {
				type: "string",
				enum: ["default", "muted", "faint", "primary", "destructive", "warn", "info", "add"],
			},
			IconName: {
				type: "string",
				enum: CURATED_ICONS,
			},
		},
		components,
		functions: {},
	};
}

function hexToDtcgColor(hex, description, cssVar) {
	const clean = hex.replace(/^#/, "");
	const r = Number.parseInt(clean.slice(0, 2), 16) / 255;
	const g = Number.parseInt(clean.slice(2, 4), 16) / 255;
	const b = Number.parseInt(clean.slice(4, 6), 16) / 255;
	const round = (n) => Math.round(n * 1e6) / 1e6;
	return {
		$type: "color",
		$value: {
			colorSpace: "srgb",
			components: [round(r), round(g), round(b)],
			hex: `#${clean.slice(0, 6).toLowerCase()}`,
		},
		$description: description,
		$extensions: {
			"com.figma.codeSyntax": {
				WEB: `var(${cssVar})`,
			},
		},
	};
}

function buildStarterTokens(style) {
	return {
		$description: `shadcn/ui (${style}) neutral W3C DTCG 2025.10 starter tokens mapped to shadcn CSS custom properties.`,
		color: {
			background: hexToDtcgColor("#ffffff", "Page and canvas background.", "--background"),
			foreground: hexToDtcgColor("#0a0a0a", "Primary text color.", "--foreground"),
			card: hexToDtcgColor("#ffffff", "Card surface.", "--card"),
			"card-foreground": hexToDtcgColor("#0a0a0a", "Primary text on cards.", "--card-foreground"),
			popover: hexToDtcgColor("#ffffff", "Popover and dropdown surface.", "--popover"),
			"popover-foreground": hexToDtcgColor("#0a0a0a", "Text inside popovers.", "--popover-foreground"),
			primary: hexToDtcgColor("#171717", "Primary action fill.", "--primary"),
			"primary-foreground": hexToDtcgColor("#fafafa", "Text/icons on primary fill.", "--primary-foreground"),
			secondary: hexToDtcgColor("#f5f5f5", "Secondary surface.", "--secondary"),
			"secondary-foreground": hexToDtcgColor("#171717", "Text on secondary surface.", "--secondary-foreground"),
			muted: hexToDtcgColor("#f5f5f5", "Muted surface fill.", "--muted"),
			"muted-foreground": hexToDtcgColor("#737373", "Secondary and helper text.", "--muted-foreground"),
			accent: hexToDtcgColor("#f5f5f5", "Hover/accent surface.", "--accent"),
			"accent-foreground": hexToDtcgColor("#171717", "Text on hover/accent surface.", "--accent-foreground"),
			destructive: hexToDtcgColor("#e7000b", "Destructive action and error state.", "--destructive"),
			"destructive-foreground": hexToDtcgColor("#fafafa", "Text on destructive fill.", "--destructive-foreground"),
			border: hexToDtcgColor("#e5e5e5", "Default hairline border.", "--border"),
			input: hexToDtcgColor("#e5e5e5", "Input control border.", "--input"),
			ring: hexToDtcgColor("#a1a1a1", "Focus ring highlight.", "--ring"),
			"chart-1": hexToDtcgColor("#e76e50", "Chart series 1.", "--chart-1"),
			"chart-2": hexToDtcgColor("#2a9d90", "Chart series 2.", "--chart-2"),
			"chart-3": hexToDtcgColor("#274754", "Chart series 3.", "--chart-3"),
			"chart-4": hexToDtcgColor("#e8c468", "Chart series 4.", "--chart-4"),
			"chart-5": hexToDtcgColor("#f4a462", "Chart series 5.", "--chart-5"),
		},
		dimension: {
			radius: {
				$type: "dimension",
				$value: { value: 0.625, unit: "rem" },
				$description: "Base corner radius used to derive radius-sm through radius-4xl.",
				$extensions: {
					"com.figma.codeSyntax": {
						WEB: "var(--radius)",
					},
				},
			},
		},
		font: {
			sans: {
				$type: "fontFamily",
				$value: ["-apple-system", "BlinkMacSystemFont", "SF Pro Text", "Inter", "Segoe UI", "system-ui", "sans-serif"],
				$description: "Primary UI sans-serif font stack.",
				$extensions: {
					"com.figma.codeSyntax": {
						WEB: "var(--font-sans)",
					},
				},
			},
			mono: {
				$type: "fontFamily",
				$value: ["ui-monospace", "SF Mono", "JetBrains Mono", "Menlo", "Consolas", "monospace"],
				$description: "Monospace font stack for code and tabular data.",
				$extensions: {
					"com.figma.codeSyntax": {
						WEB: "var(--font-mono)",
					},
				},
			},
		},
	};
}

export async function packShadcnUiCatalog(opts = {}) {
	const style = opts.style ?? defaultStyle;
	const outDir = opts.outDir ? path.resolve(opts.outDir) : defaultOutDir;
	const cacheDir = opts.cacheDir
		? path.resolve(opts.cacheDir)
		: path.join(os.tmpdir(), "pine-shadcn-a2ui-cache", style);

	fs.mkdirSync(outDir, { recursive: true });

	const staged = await fetchAndStageRegistry(style, cacheDir);
	const { depsDir, installed } = ensureMissingDeps(staged.registryDeps, cacheDir);

	const jsPath = path.join(outDir, "catalog.js");
	const cssPath = path.join(outDir, "catalog.css");
	const jsonPath = path.join(outDir, "catalog.json");
	const tokensPath = path.join(outDir, "tokens.json");

	const { inputCount } = await bundleCatalogJs({
		outFile: jsPath,
		style,
		srcDir: staged.srcDir,
		depsDir,
	});
	const { candidateCount } = await compileCatalogCss({
		outFile: cssPath,
		uiDir: staged.uiDir,
	});

	const manifest = buildCatalogManifest({
		style,
		registeredComponents: staged.registeredComponents,
		uiModuleCount: staged.uiModuleCount,
	});
	fs.writeFileSync(jsonPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

	const tokens = buildStarterTokens(style);
	fs.writeFileSync(tokensPath, `${JSON.stringify(tokens, null, 2)}\n`, "utf8");

	const files = [jsonPath, jsPath, cssPath, tokensPath].map((p) => ({
		name: path.basename(p),
		path: p,
		bytes: fs.statSync(p).size,
	}));

	return {
		catalogId: CATALOG_ID,
		style,
		outDir,
		cacheDir,
		uiModuleCount: staged.uiModuleCount,
		officialExportCount: staged.registeredComponents.size,
		componentCount: Object.keys(manifest.components).length,
		lucideIconCount: staged.lucideIconCount,
		installedDeps: installed,
		inputCount,
		candidateCount,
		files,
	};
}

if (import.meta.filename === path.resolve(process.argv[1] ?? "")) {
	const { outDir, style, cacheDir } = parseArgs(process.argv.slice(2));
	const summary = await packShadcnUiCatalog({ outDir, style, cacheDir });
	console.log(
		`Packed ${summary.catalogId} (${summary.uiModuleCount} modules, ${summary.componentCount} components) -> ${summary.outDir}`,
	);
	for (const f of summary.files) {
		console.log(`  ${f.name.padEnd(14)} ${(f.bytes / 1024).toFixed(1)} KB (${f.bytes} B)`);
	}
}
