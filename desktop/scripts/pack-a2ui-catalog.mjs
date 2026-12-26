// Reproducible A2UI v1.0 Catalog Pack generator for Pine's real shadcn UI components (`pine:ui/v1`).
// Usage:
//   node desktop/scripts/pack-a2ui-catalog.mjs [--out <dir>]
// Default output: desktop/dist-a2ui/pine-ui/
// Produces: catalog.json, catalog.js, catalog.css, tokens.json

import { build } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

const desktopRoot = path.resolve(import.meta.dirname, "..");
const defaultOutDir = path.join(desktopRoot, "dist-a2ui", "pine-ui");

const CATALOG_SLUG = "pine-ui";
const CATALOG_ID = "pine:ui/v1";
const CATALOG_TITLE = "Pine UI (shadcn)";
const LAYER_PREFIX = `a2ui-catalog-${CATALOG_SLUG}`;

const FORBIDDEN_MODULES = ["voice-speech", "n2words"];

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
	"w-full",
	"w-fit",
	"w-auto",
	"h-full",
	"h-auto",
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
	"p-1",
	"p-2",
	"p-3",
	"p-4",
	"p-5",
	"p-6",
	"p-8",
	"px-2",
	"px-3",
	"px-4",
	"px-6",
	"py-1",
	"py-2",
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
	"shadow-xs",
	"shadow-sm",
	"shadow-md",
	"bg-background",
	"bg-card",
	"bg-muted",
	"bg-muted/30",
	"bg-muted/50",
	"bg-secondary",
	"bg-primary",
	"bg-primary/10",
	"bg-destructive/10",
	"text-foreground",
	"text-muted-foreground",
	"text-primary",
	"text-destructive",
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
	"bg-sidebar",
	"text-sidebar-foreground",
	"bg-sidebar-accent",
	"text-sidebar-accent-foreground",
	"border-sidebar-border",
	"bg-card/80",
	"bg-accent",
	"bg-primary/15",
	"text-faint",
	"w-52",
	"w-56",
	"w-60",
	"h-screen",
	"flex-col",
	"flex-row",
	"flex-wrap",
	"items-center",
	"items-start",
	"items-baseline",
	"justify-between",
	"justify-end",
	"divide-y",
	"divide-border",
	"rounded-md",
	"rounded-lg",
	"rounded-xl",
	"rounded-full",
	"font-medium",
	"font-semibold",
	"font-mono",
	"truncate",
	"size-3.5",
	"size-4",
	"size-5",
	"size-8",
	"px-2.5",
	"py-1.5",
	"px-3.5",
	"py-2.5",
	"gap-x-3",
	"gap-y-2",
	"pb-6",
	"pt-4",
];

function parseArgs(argv) {
	let outDir = defaultOutDir;
	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i];
		if (arg === "--help" || arg === "-h") {
			console.log("Usage: node desktop/scripts/pack-a2ui-catalog.mjs [--out <dir>]");
			console.log(`Default output: ${defaultOutDir}`);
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
		} else {
			throw new Error(`Unknown argument: ${arg}`);
		}
	}
	return { outDir };
}

/** Resolves `@/*` imports inside `desktop/src/components/ui/*.tsx` to `desktop/src/*`. */
function createDesktopAliasPlugin() {
	const srcRoot = path.join(desktopRoot, "src");
	const extensions = [".tsx", ".ts", ".jsx", ".js", ".mjs"];
	return {
		name: "pine-desktop-alias",
		setup(pluginBuild) {
			pluginBuild.onResolve({ filter: /^@\// }, (args) => {
				const rel = args.path.slice(2);
				const base = path.join(srcRoot, rel);
				if (fs.existsSync(base) && fs.statSync(base).isFile()) {
					return { path: base };
				}
				for (const ext of extensions) {
					const candidate = base + ext;
					if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
						return { path: candidate };
					}
				}
				for (const ext of extensions) {
					const candidate = path.join(base, `index${ext}`);
					if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
						return { path: candidate };
					}
				}
				return { path: base };
			});
		},
	};
}

async function bundleCatalogJs(outFile) {
	const entryFile = path.join(desktopRoot, "scripts", "a2ui-pine-entry.tsx");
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
		nodePaths: [path.join(desktopRoot, "node_modules")],
		define: {
			"process.env.NODE_ENV": '"production"',
		},
		plugins: [createDesktopAliasPlugin()],
	});

	// Verify forbidden heavy/host-only modules were not pulled into the bundle.
	const inputs = Object.keys(result.metafile?.inputs ?? {});
	for (const input of inputs) {
		for (const forbidden of FORBIDDEN_MODULES) {
			if (input.includes(forbidden)) {
				throw new Error(`Forbidden module "${forbidden}" was bundled into catalog.js via ${input}`);
			}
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

/* Fallback Pine pmndre palette inside @layer base so unlayered workspace theme.css tokens always override. */
@layer base {
	:root {
		--background: #1b1e28;
		--foreground: #d4e0ec;
		--card: #1e212c;
		--card-foreground: #d4e0ec;
		--popover: #1e212c;
		--popover-foreground: #d4e0ec;
		--primary: #5de4c7;
		--primary-foreground: #171922;
		--secondary: #232633;
		--secondary-foreground: #d4e0ec;
		--muted: #171922;
		--muted-foreground: #9ca2c2;
		--accent: #9ca2c212;
		--accent-foreground: #d4e0ec;
		--destructive: #d0679d;
		--destructive-foreground: #171922;
		--border: #2b2e3c;
		--input: #2b2e3c;
		--ring: #add7ff;
		--radius: 0.625rem;
		--warn: #fffac2;
		--info: #add7ff;
		--faint: #707695;
		--line-soft: #242734;
		--add: #5de4c7;
		--del: #d0679d;
		--merged: #b794f4;
		--chart-1: #5de4c7;
		--chart-2: #add7ff;
		--chart-3: #89ddff;
		--chart-4: #fffac2;
		--chart-5: #d0679d;
		--sidebar: #13151de0;
		--sidebar-foreground: #9ca2c2;
		--sidebar-primary: #5de4c7;
		--sidebar-primary-foreground: #171922;
		--sidebar-accent: #9ca2c21f;
		--sidebar-accent-foreground: #d4e0ec;
		--sidebar-border: #2b2e3c;
		--sidebar-ring: #add7ff;
		color-scheme: dark;
	}

	:root[data-theme="light"],
	:root[data-mode="light"],
	:root.light {
		--background: #f8fafc;
		--foreground: #0f172a;
		--card: #ffffff;
		--card-foreground: #0f172a;
		--popover: #ffffff;
		--popover-foreground: #0f172a;
		--primary: #0f766e;
		--primary-foreground: #f8fafc;
		--secondary: #f1f5f9;
		--secondary-foreground: #0f172a;
		--muted: #f1f5f9;
		--muted-foreground: #64748b;
		--accent: #f1f5f9;
		--accent-foreground: #0f172a;
		--destructive: #e11d48;
		--destructive-foreground: #ffffff;
		--border: #e2e8f0;
		--input: #e2e8f0;
		--ring: #0284c7;
		--warn: #b45309;
		--info: #0284c7;
		--faint: #94a3b8;
		--line-soft: #e2e8f0;
		--add: #0f766e;
		--del: #e11d48;
		--merged: #7c3aed;
		color-scheme: light;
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

async function compileCatalogCss(outFile) {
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
			{ base: path.join(desktopRoot, "scripts"), pattern: "a2ui-pine-entry.tsx", negated: false },
			{ base: path.join(desktopRoot, "src", "components", "ui"), pattern: "*.tsx", negated: false },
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

function buildCatalogManifest() {
	const dynStr = { $ref: "#/$defs/DynamicString" };
	const dynNum = { $ref: "#/$defs/DynamicNumber" };
	const dynBool = { $ref: "#/$defs/DynamicBoolean" };
	const actionRef = { $ref: "#/$defs/ActionRef" };
	const childList = { $ref: "#/$defs/ChildList" };
	const spacing = { $ref: "#/$defs/Spacing" };
	const tone = { $ref: "#/$defs/Tone" };
	const iconName = { $ref: "#/$defs/IconName" };
	const className = { type: "string", description: "Additional Tailwind utility classes." };

	const obj = (description, properties = {}) => ({
		type: "object",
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

	const withChildren = (description, properties = {}) =>
		obj(description, { children: childList, ...properties });

	return {
		$schema: "https://json-schema.org/draft/2020-12/schema",
		$id: "https://pine.pmnd.rs/a2ui/catalogs/pine-ui/v1/catalog.json",
		catalogId: CATALOG_ID,
		protocolVersion: "1.0",
		title: CATALOG_TITLE,
		description:
			"Pine's real shadcn/Base UI component library and layout primitives packaged as a standalone A2UI v1.0 Catalog Pack.",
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
		components: {
			// Layout & typography primitives
			Stack: withChildren("Flexbox container arranging children vertically or horizontally.", {
				direction: { type: "string", enum: ["vertical", "horizontal"], default: "vertical" },
				gap: spacing,
				align: { type: "string", enum: ["start", "center", "end", "stretch", "baseline"] },
				justify: { type: "string", enum: ["start", "center", "end", "between", "around", "evenly"] },
				padding: spacing,
				wrap: dynBool,
				fullWidth: dynBool,
			}),
			Grid: withChildren("CSS Grid container for multi-column layouts.", {
				columns: { oneOf: [{ type: "integer", minimum: 1, maximum: 6 }, { const: "auto" }] },
				gap: spacing,
				align: { type: "string", enum: ["start", "center", "end", "stretch"] },
				padding: spacing,
			}),
			Box: withChildren("Generic surface/spacing container.", {
				padding: spacing,
				surface: { type: "string", enum: ["transparent", "background", "card", "muted", "secondary"] },
				rounded: { type: "string", enum: ["none", "sm", "md", "lg", "xl", "full"] },
				maxWidth: { type: "string", enum: ["sm", "md", "lg", "xl", "2xl", "full"] },
				bordered: dynBool,
				centered: dynBool,
			}),
			Text: withChildren("Body or caption text paragraph (or inline span).", {
				text: dynStr,
				size: { type: "string", enum: ["xs", "sm", "base", "read", "lg"], default: "sm" },
				tone,
				weight: { type: "string", enum: ["normal", "medium", "semibold", "bold"] },
				align: { type: "string", enum: ["left", "center", "right"] },
				truncate: dynBool,
				mono: dynBool,
				inline: dynBool,
			}),
			Heading: withChildren("Section or page heading (h1-h4).", {
				text: dynStr,
				level: { type: "integer", enum: [1, 2, 3, 4], default: 2 },
				tone,
			}),
			Code: obj("Inline monospace code or fenced code block.", {
				code: dynStr,
				text: dynStr,
				block: dynBool,
				language: { type: "string" },
			}),
			Icon: obj("Curated Lucide vector icon.", {
				name: iconName,
				size: { type: "string", enum: ["xs", "sm", "md", "lg"], default: "md" },
				tone,
			}),

			// Card
			Card: withChildren("Elevated card surface. Supports title/description shorthand or composable CardHeader/CardContent/CardFooter.", {
				size: { type: "string", enum: ["default", "sm"], default: "default" },
				title: dynStr,
				description: dynStr,
			}),
			CardHeader: withChildren("Header section of a Card."),
			CardTitle: withChildren("Title text inside CardHeader.", { text: dynStr }),
			CardDescription: withChildren("Muted description text inside CardHeader.", { text: dynStr }),
			CardAction: withChildren("Top-right action slot inside CardHeader."),
			CardContent: withChildren("Main body section of a Card.", { text: dynStr }),
			CardFooter: withChildren("Bottom footer bar of a Card."),

			// Badge & Button
			Badge: withChildren("Compact status or metadata pill.", {
				label: dynStr,
				text: dynStr,
				variant: { type: "string", enum: ["default", "secondary", "destructive", "outline", "ghost", "link"], default: "default" },
				icon: iconName,
			}),
			Button: withChildren("Interactive button firing an A2UI action on click.", {
				label: dynStr,
				text: dynStr,
				variant: { type: "string", enum: ["default", "outline", "secondary", "ghost", "destructive", "link"], default: "default" },
				size: { type: "string", enum: ["default", "xs", "sm", "lg", "icon", "icon-xs", "icon-sm", "icon-lg"], default: "default" },
				icon: iconName,
				iconEnd: iconName,
				disabled: dynBool,
				action: actionRef,
			}),

			// Form inputs & feedback
			Input: obj("Single-line text input.", {
				value: dynStr,
				defaultValue: dynStr,
				placeholder: dynStr,
				type: { type: "string", default: "text" },
				disabled: dynBool,
				readOnly: dynBool,
				invalid: dynBool,
				action: actionRef,
			}),
			Textarea: obj("Multi-line auto-sizing text area.", {
				value: dynStr,
				defaultValue: dynStr,
				placeholder: dynStr,
				rows: dynNum,
				disabled: dynBool,
				readOnly: dynBool,
				invalid: dynBool,
				action: actionRef,
			}),
			Label: withChildren("Form field label.", {
				text: dynStr,
				label: dynStr,
				htmlFor: { type: "string" },
			}),
			Separator: obj("Horizontal or vertical hairline divider.", {
				orientation: { type: "string", enum: ["horizontal", "vertical"], default: "horizontal" },
			}),
			Switch: obj("Boolean toggle switch.", {
				checked: dynBool,
				defaultChecked: dynBool,
				size: { type: "string", enum: ["default", "sm"], default: "default" },
				label: dynStr,
				disabled: dynBool,
				action: actionRef,
			}),
			Slider: obj("Numeric range slider.", {
				value: { oneOf: [dynNum, { type: "array", items: { type: "number" } }] },
				defaultValue: { oneOf: [dynNum, { type: "array", items: { type: "number" } }] },
				min: dynNum,
				max: dynNum,
				step: dynNum,
				disabled: dynBool,
				action: actionRef,
			}),
			Checkbox: obj("Boolean checkbox control.", {
				checked: dynBool,
				defaultChecked: dynBool,
				label: dynStr,
				disabled: dynBool,
				invalid: dynBool,
				action: actionRef,
			}),
			Progress: withChildren("Horizontal progress indicator with optional label and value readout.", {
				value: { oneOf: [dynNum, { type: "null" }] },
				max: dynNum,
				label: dynStr,
				showValue: dynBool,
			}),

			// Alert
			Alert: withChildren("Callout banner for status, guidance, or destructive warnings.", {
				variant: { type: "string", enum: ["default", "destructive"], default: "default" },
				title: dynStr,
				description: dynStr,
				icon: iconName,
			}),
			AlertTitle: withChildren("Heading inside an Alert.", { text: dynStr }),
			AlertDescription: withChildren("Body text inside an Alert.", { text: dynStr }),
			AlertAction: withChildren("Action slot pinned top-right in an Alert."),

			// Tabs
			Tabs: withChildren("Tabbed view switcher. Supports tabs[] shorthand or composable TabsList/TabsTrigger/TabsContent.", {
				value: dynStr,
				defaultValue: dynStr,
				orientation: { type: "string", enum: ["horizontal", "vertical"], default: "horizontal" },
				variant: { type: "string", enum: ["default", "line"], default: "default" },
				tabs: {
					type: "array",
					items: {
						type: "object",
						properties: {
							value: { type: "string" },
							label: { type: "string" },
							icon: iconName,
							disabled: { type: "boolean" },
							contentId: { type: "string" },
							content: { type: "string" },
						},
						required: ["value", "label"],
					},
				},
				action: actionRef,
			}),
			TabsList: withChildren("Container for TabsTrigger buttons.", {
				variant: { type: "string", enum: ["default", "line"], default: "default" },
			}),
			TabsTrigger: withChildren("Individual tab button.", {
				value: dynStr,
				label: dynStr,
				text: dynStr,
				icon: iconName,
				disabled: dynBool,
			}),
			TabsContent: withChildren("Panel shown when its matching tab value is active.", {
				value: dynStr,
				text: dynStr,
			}),

			// ToggleGroup
			ToggleGroup: withChildren("Segmented or grouped toggle buttons.", {
				value: { oneOf: [dynStr, { type: "array", items: { type: "string" } }] },
				defaultValue: { oneOf: [dynStr, { type: "array", items: { type: "string" } }] },
				multiple: dynBool,
				variant: { type: "string", enum: ["default", "outline"], default: "default" },
				size: { type: "string", enum: ["default", "sm", "lg"], default: "default" },
				spacing: dynNum,
				orientation: { type: "string", enum: ["horizontal", "vertical"], default: "horizontal" },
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
									icon: iconName,
									disabled: { type: "boolean" },
								},
								required: ["value"],
							},
						],
					},
				},
				action: actionRef,
			}),
			ToggleGroupItem: withChildren("Option button inside ToggleGroup.", {
				value: dynStr,
				label: dynStr,
				text: dynStr,
				icon: iconName,
				disabled: dynBool,
				ariaLabel: dynStr,
			}),

			// Select
			Select: withChildren("Dropdown selector rendering human-readable option labels.", {
				value: dynStr,
				defaultValue: dynStr,
				placeholder: dynStr,
				size: { type: "string", enum: ["default", "sm"], default: "default" },
				disabled: dynBool,
				triggerClassName: { type: "string" },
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
			}),
			SelectTrigger: withChildren("Trigger button for a composable Select.", {
				size: { type: "string", enum: ["default", "sm"], default: "default" },
				placeholder: dynStr,
			}),
			SelectValue: obj("Displays the selected option's human-readable label.", {
				placeholder: dynStr,
			}),
			SelectContent: withChildren("Popup list container for a composable Select."),
			SelectGroup: withChildren("Logical option group inside SelectContent."),
			SelectLabel: withChildren("Heading label inside SelectGroup.", { text: dynStr }),
			SelectItem: withChildren("Selectable option row.", {
				value: dynStr,
				label: dynStr,
				text: dynStr,
				disabled: dynBool,
			}),
			SelectSeparator: obj("Divider between Select groups."),

			// Item
			ItemGroup: withChildren("Vertical list of Item rows."),
			ItemSeparator: obj("Hairline divider between Item rows."),
			Item: withChildren("Structured list row with media, title/description, and actions.", {
				variant: { type: "string", enum: ["default", "outline", "muted"], default: "default" },
				size: { type: "string", enum: ["default", "sm", "xs"], default: "default" },
				title: dynStr,
				description: dynStr,
				icon: iconName,
				action: actionRef,
			}),
			ItemMedia: withChildren("Leading icon or image slot in an Item.", {
				variant: { type: "string", enum: ["default", "icon", "image"], default: "default" },
				icon: iconName,
			}),
			ItemContent: withChildren("Main text column in an Item."),
			ItemTitle: withChildren("Primary title line in an Item.", { text: dynStr }),
			ItemDescription: withChildren("Muted secondary line in an Item.", { text: dynStr }),
			ItemActions: withChildren("Trailing controls slot in an Item."),
			ItemHeader: withChildren("Full-width top row in an Item."),
			ItemFooter: withChildren("Full-width bottom row in an Item."),

			// Field
			FieldSet: withChildren("Grouped fieldset container."),
			FieldLegend: withChildren("Heading legend for a FieldSet.", {
				text: dynStr,
				variant: { type: "string", enum: ["legend", "label"], default: "legend" },
			}),
			FieldGroup: withChildren("Vertical stack of form Fields."),
			Field: withChildren("Form field wrapper with optional label, description, and error.", {
				orientation: { type: "string", enum: ["vertical", "horizontal", "responsive"], default: "vertical" },
				label: dynStr,
				description: dynStr,
				error: dynStr,
				invalid: dynBool,
				disabled: dynBool,
			}),
			FieldContent: withChildren("Content column inside a horizontal Field."),
			FieldLabel: withChildren("Label element inside a Field.", { text: dynStr, htmlFor: { type: "string" } }),
			FieldTitle: withChildren("Non-label title inside a Field.", { text: dynStr }),
			FieldDescription: withChildren("Helper text inside a Field.", { text: dynStr }),
			FieldError: withChildren("Validation error message inside a Field.", {
				text: dynStr,
				errors: { type: "array", items: { oneOf: [{ type: "string" }, { type: "object" }] } },
			}),
			FieldSeparator: withChildren("Labeled or plain divider inside a FieldGroup.", { text: dynStr }),

			// Avatar
			Avatar: withChildren("Circular user/agent avatar with image, fallback initials, and optional status badge.", {
				src: dynStr,
				alt: dynStr,
				fallback: dynStr,
				size: { type: "string", enum: ["default", "sm", "lg"], default: "default" },
				badge: dynBool,
			}),
			AvatarImage: obj("Image inside a composable Avatar.", { src: dynStr, alt: dynStr }),
			AvatarFallback: withChildren("Fallback initials inside a composable Avatar.", { text: dynStr }),
			AvatarBadge: withChildren("Corner status indicator dot on an Avatar."),
			AvatarGroup: withChildren("Overlapping horizontal stack of Avatars."),
			AvatarGroupCount: withChildren("Overflow count pill inside AvatarGroup.", { text: dynStr }),

			// Table
			Table: withChildren("Data table supporting columns[]/rows[] shorthand or composable TableHeader/TableBody/TableRow/TableCell.", {
				caption: dynStr,
				columns: {
					type: "array",
					items: {
						oneOf: [
							{ type: "string" },
							{
								type: "object",
								properties: {
									key: { type: "string" },
									label: { type: "string" },
									align: { type: "string", enum: ["left", "center", "right"] },
								},
								required: ["key"],
							},
						],
					},
				},
				rows: { type: "array", items: { oneOf: [{ type: "object" }, { type: "array" }] } },
			}),
			TableHeader: withChildren("Header section (thead) of a Table."),
			TableBody: withChildren("Body section (tbody) of a Table."),
			TableFooter: withChildren("Footer section (tfoot) of a Table."),
			TableRow: withChildren("Row (tr) inside a Table.", { selected: dynBool }),
			TableHead: withChildren("Header cell (th) inside TableRow.", {
				text: dynStr,
				align: { type: "string", enum: ["left", "center", "right"] },
			}),
			TableCell: withChildren("Data cell (td) inside TableRow.", {
				text: dynStr,
				align: { type: "string", enum: ["left", "center", "right"] },
			}),
			TableCaption: withChildren("Caption below a Table.", { text: dynStr }),

			// Empty
			Empty: withChildren("Centered empty-state placeholder.", {
				title: dynStr,
				description: dynStr,
				icon: iconName,
			}),
			EmptyHeader: withChildren("Header block of an Empty state."),
			EmptyMedia: withChildren("Icon or media slot of an Empty state.", {
				variant: { type: "string", enum: ["default", "icon"], default: "default" },
				icon: iconName,
			}),
			EmptyTitle: withChildren("Title of an Empty state.", { text: dynStr }),
			EmptyDescription: withChildren("Description of an Empty state.", { text: dynStr }),
			EmptyContent: withChildren("Actions/content slot below EmptyHeader."),

			// Collapsible & ScrollArea
			Collapsible: withChildren("Expandable disclosure section.", {
				open: dynBool,
				defaultOpen: dynBool,
				title: dynStr,
				disabled: dynBool,
				action: actionRef,
			}),
			CollapsibleTrigger: withChildren("Button/trigger toggling Collapsible.", { text: dynStr }),
			CollapsibleContent: withChildren("Collapsible body content.", { text: dynStr }),
			ScrollArea: withChildren("Styled scrollable viewport container.", {
				height: { oneOf: [{ type: "number" }, { type: "string" }] },
				maxHeight: { oneOf: [{ type: "number" }, { type: "string" }] },
			}),
		},
		functions: {},
	};
}

function hexToDtcgColor(hex, description, cssVar) {
	const clean = hex.replace(/^#/, "");
	const r = Number.parseInt(clean.slice(0, 2), 16) / 255;
	const g = Number.parseInt(clean.slice(2, 4), 16) / 255;
	const b = Number.parseInt(clean.slice(4, 6), 16) / 255;
	const alpha = clean.length === 8 ? Number.parseInt(clean.slice(6, 8), 16) / 255 : undefined;
	const round = (n) => Math.round(n * 1e6) / 1e6;
	const value = {
		colorSpace: "srgb",
		components: [round(r), round(g), round(b)],
		...(alpha !== undefined && alpha < 1 ? { alpha: round(alpha) } : {}),
		hex: `#${clean.slice(0, 6).toLowerCase()}`,
	};
	return {
		$type: "color",
		$value: value,
		$description: description,
		$extensions: {
			"com.figma.codeSyntax": {
				WEB: `var(${cssVar})`,
			},
		},
	};
}

function buildStarterTokens() {
	return {
		$description: "Pine UI (pmndre) W3C DTCG 2025.10 starter tokens mapped to shadcn CSS custom properties.",
		color: {
			background: hexToDtcgColor("#1b1e28", "Page and canvas background.", "--background"),
			foreground: hexToDtcgColor("#d4e0ec", "Primary text color.", "--foreground"),
			card: hexToDtcgColor("#1e212c", "Card and panel surface.", "--card"),
			"card-foreground": hexToDtcgColor("#d4e0ec", "Primary text on cards.", "--card-foreground"),
			popover: hexToDtcgColor("#1e212c", "Popover and dropdown surface.", "--popover"),
			"popover-foreground": hexToDtcgColor("#d4e0ec", "Text inside popovers.", "--popover-foreground"),
			primary: hexToDtcgColor("#5de4c7", "Brand accent and primary action fill.", "--primary"),
			"primary-foreground": hexToDtcgColor("#171922", "Text/icons on primary fill.", "--primary-foreground"),
			secondary: hexToDtcgColor("#232633", "Raised secondary surface.", "--secondary"),
			"secondary-foreground": hexToDtcgColor("#d4e0ec", "Text on secondary surface.", "--secondary-foreground"),
			muted: hexToDtcgColor("#171922", "Sunk/muted surface fill.", "--muted"),
			"muted-foreground": hexToDtcgColor("#9ca2c2", "Secondary and helper text.", "--muted-foreground"),
			accent: hexToDtcgColor("#9ca2c212", "Subtle hover/accent tint.", "--accent"),
			"accent-foreground": hexToDtcgColor("#d4e0ec", "Text on hover/accent tint.", "--accent-foreground"),
			destructive: hexToDtcgColor("#d0679d", "Destructive action and error state.", "--destructive"),
			"destructive-foreground": hexToDtcgColor("#171922", "Text on destructive fill.", "--destructive-foreground"),
			border: hexToDtcgColor("#2b2e3c", "Default hairline border.", "--border"),
			input: hexToDtcgColor("#2b2e3c", "Input control border.", "--input"),
			ring: hexToDtcgColor("#add7ff", "Focus ring highlight.", "--ring"),
			warn: hexToDtcgColor("#fffac2", "Warning indicator tone.", "--warn"),
			info: hexToDtcgColor("#add7ff", "Informational accent tone.", "--info"),
			faint: hexToDtcgColor("#707695", "Quietest metadata text.", "--faint"),
			add: hexToDtcgColor("#5de4c7", "Positive/added diff tone.", "--add"),
			del: hexToDtcgColor("#d0679d", "Negative/deleted diff tone.", "--del"),
			merged: hexToDtcgColor("#b794f4", "Merged/accent purple tone.", "--merged"),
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

export async function packPineUiCatalog(outDir = defaultOutDir) {
	fs.mkdirSync(outDir, { recursive: true });

	const jsPath = path.join(outDir, "catalog.js");
	const cssPath = path.join(outDir, "catalog.css");
	const jsonPath = path.join(outDir, "catalog.json");
	const tokensPath = path.join(outDir, "tokens.json");

	const { inputCount } = await bundleCatalogJs(jsPath);
	const { candidateCount } = await compileCatalogCss(cssPath);

	const manifest = buildCatalogManifest();
	fs.writeFileSync(jsonPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

	const tokens = buildStarterTokens();
	fs.writeFileSync(tokensPath, `${JSON.stringify(tokens, null, 2)}\n`, "utf8");

	const files = [jsonPath, jsPath, cssPath, tokensPath].map((p) => ({
		name: path.basename(p),
		path: p,
		bytes: fs.statSync(p).size,
	}));

	return {
		catalogId: CATALOG_ID,
		outDir,
		componentCount: Object.keys(manifest.components).length,
		inputCount,
		candidateCount,
		files,
	};
}

if (import.meta.filename === path.resolve(process.argv[1] ?? "")) {
	const { outDir } = parseArgs(process.argv.slice(2));
	const summary = await packPineUiCatalog(outDir);
	console.log(`Packed ${summary.catalogId} (${summary.componentCount} components) -> ${summary.outDir}`);
	for (const f of summary.files) {
		console.log(`  ${f.name.padEnd(14)} ${(f.bytes / 1024).toFixed(1)} KB (${f.bytes} B)`);
	}
}
