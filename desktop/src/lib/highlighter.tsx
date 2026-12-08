import * as React from "react"
import {
  createHighlighterCore,
  type GrammarState,
  type HighlighterCore,
} from "shiki/core"
import { createJavaScriptRegexEngine } from "shiki/engine/javascript"
import { PINE_CODE_THEME } from "@/lib/code-theme"

// Lazy-loaded languages for the incremental JS-engine highlighter. Each grammar loads once on first use.
const languages = {
  bash: () => import("shiki/langs/shellscript.mjs"),
  c: () => import("shiki/langs/c.mjs"),
  cpp: () => import("shiki/langs/cpp.mjs"),
  csharp: () => import("shiki/langs/csharp.mjs"),
  css: () => import("shiki/langs/css.mjs"),
  diff: () => import("shiki/langs/diff.mjs"),
  dockerfile: () => import("shiki/langs/docker.mjs"),
  go: () => import("shiki/langs/go.mjs"),
  graphql: () => import("shiki/langs/graphql.mjs"),
  html: () => import("shiki/langs/html.mjs"),
  ini: () => import("shiki/langs/ini.mjs"),
  java: () => import("shiki/langs/java.mjs"),
  javascript: () => import("shiki/langs/javascript.mjs"),
  json: () => import("shiki/langs/json.mjs"),
  jsx: () => import("shiki/langs/jsx.mjs"),
  kotlin: () => import("shiki/langs/kotlin.mjs"),
  lua: () => import("shiki/langs/lua.mjs"),
  markdown: () => import("shiki/langs/markdown.mjs"),
  php: () => import("shiki/langs/php.mjs"),
  powershell: () => import("shiki/langs/powershell.mjs"),
  python: () => import("shiki/langs/python.mjs"),
  ruby: () => import("shiki/langs/ruby.mjs"),
  rust: () => import("shiki/langs/rust.mjs"),
  scss: () => import("shiki/langs/scss.mjs"),
  sql: () => import("shiki/langs/sql.mjs"),
  swift: () => import("shiki/langs/swift.mjs"),
  toml: () => import("shiki/langs/toml.mjs"),
  tsx: () => import("shiki/langs/tsx.mjs"),
  typescript: () => import("shiki/langs/typescript.mjs"),
  xml: () => import("shiki/langs/xml.mjs"),
  yaml: () => import("shiki/langs/yaml.mjs"),
  zig: () => import("shiki/langs/zig.mjs"),
}

const aliases: Record<string, keyof typeof languages> = {
  "c++": "cpp",
  "c#": "csharp",
  cc: "cpp",
  cs: "csharp",
  cxx: "cpp",
  docker: "dockerfile",
  golang: "go",
  gql: "graphql",
  h: "c",
  hpp: "cpp",
  htm: "html",
  js: "javascript",
  jsonc: "json",
  kt: "kotlin",
  kts: "kotlin",
  md: "markdown",
  mjs: "javascript",
  cjs: "javascript",
  ps: "powershell",
  ps1: "powershell",
  pwsh: "powershell",
  py: "python",
  rb: "ruby",
  rs: "rust",
  sh: "bash",
  shell: "bash",
  shellscript: "bash",
  svg: "xml",
  ts: "typescript",
  mts: "typescript",
  cts: "typescript",
  yml: "yaml",
  zsh: "bash",
}

export interface LineHighlighter {
  /**
   * Returns one React node per line and the grammar state after the last line.
   * Pass `state` back to incrementally tokenize newly streamed lines in O(1) per line.
   */
  highlight(
    code: string,
    state?: GrammarState
  ): { lines: React.ReactNode[]; state: GrammarState | undefined }
}

let highlighter: Promise<HighlighterCore> | undefined
const loadedHighlighters = new Map<string, LineHighlighter>()
const loadingHighlighters = new Map<string, Promise<LineHighlighter | null>>()

function getHighlighter() {
  highlighter ??= createHighlighterCore({
    themes: [PINE_CODE_THEME],
    langs: [],
    engine: createJavaScriptRegexEngine({ forgiving: true }),
  })

  return highlighter
}

function getLanguage(language: string) {
  const name = language.toLowerCase()

  if (name === "ansi") {
    return name
  }

  if (name in languages) {
    return name as keyof typeof languages
  }

  return aliases[name] ?? null
}

/** Whether `language` is supported by the fast incremental JS-engine highlighter. */
export function hasFastHighlighter(language: string): boolean {
  return getLanguage(language) !== null
}

/** Synchronous O(1) lookup for an already-loaded language highlighter (avoids 1-frame plain-text flashes). */
export function getLoadedHighlighter(language: string): LineHighlighter | null {
  const lang = getLanguage(language)
  if (!lang) return null
  return loadedHighlighters.get(lang) ?? null
}

function tokenStyle(
  token: { color?: string; bgColor?: string; fontStyle?: number },
  ansi: boolean
): React.CSSProperties | undefined {
  const style: React.CSSProperties = {}
  // Leave uncolored ANSI text inheriting the CodeBlock's own text color (so destructive error blocks stay red).
  if (token.color && (!ansi || (token.color !== PINE_CODE_THEME.fg && token.color !== "var(--term-fg)"))) {
    style.color = token.color
  }
  if (token.bgColor && token.bgColor !== "transparent") {
    style.backgroundColor = token.bgColor
  }
  const bits = token.fontStyle ?? 0
  if (bits & 1) style.fontStyle = "italic"
  if (bits & 2) style.fontWeight = 600
  const decor = [bits & 4 ? "underline" : "", bits & 8 ? "line-through" : ""].filter(Boolean).join(" ")
  if (decor) style.textDecoration = decor
  return Object.keys(style).length ? style : undefined
}

function makeLineHighlighter(shiki: HighlighterCore, lang: "ansi" | keyof typeof languages): LineHighlighter {
  const isAnsi = lang === "ansi"
  return {
    highlight(code: string, state?: GrammarState) {
      const tokenize = (text: string) =>
        shiki.codeToTokens(text, {
          lang,
          theme: PINE_CODE_THEME.name,
          grammarState: state,
        }).tokens

      // ANSI has no grammar state, so each line is tokenized on its own and
      // gets the same colors whether it arrives in one piece or streams.
      const tokens = isAnsi ? code.split("\n").flatMap((line) => tokenize(line)) : tokenize(code)

      return {
        lines: tokens.map((line) =>
          line.map((token, index) => {
            const style = tokenStyle(token, isAnsi)
            return style ? (
              <span key={index} style={style}>
                {token.content}
              </span>
            ) : (
              token.content
            )
          })
        ),
        state: shiki.getLastGrammarState(tokens),
      }
    },
  }
}

// Loads a language and returns an incremental highlighter for it, or null if not in the fast table.
export function loadHighlighter(language: string): Promise<LineHighlighter | null> {
  const lang = getLanguage(language)
  if (!lang) return Promise.resolve(null)

  const cached = loadedHighlighters.get(lang)
  if (cached) return Promise.resolve(cached)

  const inflight = loadingHighlighters.get(lang)
  if (inflight) return inflight

  const promise = (async () => {
    const shiki = await getHighlighter()
    if (lang !== "ansi" && !shiki.getLoadedLanguages().includes(lang)) {
      await shiki.loadLanguage(languages[lang])
    }
    const inst = makeLineHighlighter(shiki, lang)
    loadedHighlighters.set(lang, inst)
    loadingHighlighters.delete(lang)
    return inst
  })()

  loadingHighlighters.set(lang, promise)
  return promise
}

// Returns one React node per line, or null for a language that is not listed.
export async function highlightCode(code: string, language: string) {
  const inst = await loadHighlighter(language)
  return inst ? inst.highlight(code).lines : null
}
