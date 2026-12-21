/**
 * Notes answered at build time (docs/plan.md D96, docs/fences.md "Notes"): for each
 * `<paidia-playground notes>` in a built site's HTML, asks the package's own workers, under
 * Node.js with `startPackage` (D155; through a remote with `remote`) as `precompute` does (D41),
 * what its notes ask, and writes the answers:
 *
 * - into the element's `<template data-notes>` (a list of `Note`s: `{ kind, range, text | items }`,
 *   ranges in the code, hidden spans included), where the editor reads them, and
 * - into the static view, as a box after the note's line (`<small class="pg-note">`, its text in
 *   `data-text` and drawn by the sheet as generated content, so that the code's own text stays
 *   what it was).
 *
 * The notation itself was read when the page was written (`renderStatic` with `notes`, a fence's
 * flag where the build allows it): the element holds the code without its directive lines, the
 * hidden text in templates, and the notes with no answer.
 *
 * The language server sees what a run sees: the cells the element's `depends-on` names, then its
 * setup, prelude, code and the text after it, composed as the manifest says (`composeChain`), as
 * `precompute` composes them; each file beside the code is a document of its own in the same
 * directory (`playground:///annotate/<n>/<path>`, the code `main<ext>` there). It is asked `textDocument/hover` for a
 * `^?` note and `textDocument/completion` for a `^|` note (the five labels that start with the word
 * before the caret, by `sortText`), and its diagnostics are awaited (`diagnosticsMs`; while the
 * server says it has ranges left to check, `playground/checking`, up to `timeoutMs`). The build
 * fails, naming the page, the playground and the line of the code, for an error the notes do not
 * expect (only severity 1 counts; `@errors` lists the codes exactly, `@noErrors` allows any), for
 * `@errors` codes the package did not report, for a note with no answer, and for files beside the
 * code with a package whose workers do not name the feature `files`. Every page's problems are said
 * before it fails. A run is idempotent: an element whose notes all have answers stays as it is.
 *
 *   paidia annotate <site-dir> <playgrounds-dir>
 */
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { hoverText, type PackageClient } from "../conformance/index.ts";
import { composeChain, dependencyOrder } from "../data/chain.ts";
import { escapeAttribute } from "../data/items-html.ts";
import { type Note, readNotes } from "../data/notes.ts";
import { type Diagnostic, PlaygroundError, type Range, workerFeatures } from "../protocol/index.ts";
import { templateJson } from "../static/index.ts";
import { Packages } from "./packages.ts";
import {
  asUsed,
  type ElementParts,
  partsOf,
  type PrecomputeOptions,
  textOf,
  type Used,
} from "./precompute.ts";

export interface AnnotateOptions extends PrecomputeOptions {
  /**
   * How long to wait for a package's diagnostics once its notes are answered (default 3 s): one that
   * says nothing by then has no error. While it says it has ranges left to check
   * (`playground/checking`), the wait goes on; `timeoutMs` bounds it whole.
   */
  diagnosticsMs?: number;
}

/** How many completions a note shows. */
const COMPLETIONS = 5;

const ELEMENT = /<paidia-playground\b([^>]*)>([\s\S]*?)<\/paidia-playground>/gi;
const NOTES = /<template\s+data-notes\b[^>]*>([\s\S]*?)<\/template>/i;

const attr = (attrs: string, name: string) =>
  new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i")
    .exec(attrs)
    ?.slice(1)
    .find((v) => v !== undefined);

/** Notes as a template's text: JSON with nothing the HTML parser reads as markup. */
const notesTemplate = (notes: readonly Note[]) =>
  `<template data-notes>${templateJson(notes)}</template>`;

/** The word the caret ends (letters, digits, `_`, `$`, `-`), to filter completions by. */
const typedBefore = (line: string, character: number) =>
  /[\w$-]*$/.exec(line.slice(0, character))?.[0] ?? "";

/** A note's text in the static view: a hover's answer, a completion's labels. */
const shown = (n: Note): string | undefined =>
  n.kind === "hover" ? n.text : n.kind === "completion" ? n.items?.join("  ") : undefined;

/**
 * The static code with a box after each answered note's line, the boxes that were there first
 * taken out. A box goes after the line's own wrappers close (`<mark>`, `<ins>`, `<del>`, a hidden
 * line's `<span>`). Its text is in attributes only, escaped: the box is empty, so the code's text
 * is what it was, and no answer reaches the page as markup.
 */
export function withBoxes(inner: string, notes: readonly Note[]): string {
  const clean = inner.replace(/<small class="pg-note[^"]*"[^>]*><\/small>/g, "");
  const code = /(<pre\b[^>]*>\s*<code\b[^>]*>)([\s\S]*?)(<\/code>)/i.exec(clean);
  if (!code) return clean;
  const body = code[2] ?? "";
  const boxes = new Map<number, string>();
  for (const n of notes) {
    const text = shown(n);
    if (!text) continue;
    const one = text.replace(/\s+/g, " ").trim().slice(0, 600);
    boxes.set(
      n.range.start.line,
      `${boxes.get(n.range.start.line) ?? ""}<small class="pg-note pg-note-${n.kind}" role="note" aria-label="${escapeAttribute(one)}" data-text="${escapeAttribute(text)}"></small>`,
    );
  }
  if (boxes.size === 0) return clean;
  // After the n-th line feed (tags hold none), past the closers of the line's wrappers.
  let out = "";
  let line = 0;
  let at = 0;
  for (let i = body.indexOf("\n"); i >= 0; i = body.indexOf("\n", i + 1)) {
    const closers = /^(?:<\/(?:mark|ins|del|span)>)*/.exec(body.slice(i + 1))?.[0] ?? "";
    const box = boxes.get(line);
    if (box) {
      const end = i + 1 + closers.length;
      out += body.slice(at, end) + box;
      at = end;
    }
    line++;
  }
  out += body.slice(at);
  return clean.replace(code[0], () => `${code[1]}${out}${code[3]}`);
}

/** A range in the document as a range in the code, which starts at `firstLine`. */
const inCode = (range: Range, firstLine: number): Range => ({
  start: { line: range.start.line - firstLine, character: range.start.character },
  end: { line: range.end.line - firstLine, character: range.end.character },
});

/**
 * The diagnostics of `uri` as the conformance kit takes them (D162): the first list, or, while the
 * worker says it has ranges left to check, the last one once it has none. A package that publishes
 * nothing within `diagnosticsMs`, and does not say it is still checking, reports no error. One that
 * still checks after `timeoutMs` fails: its list is not that of the whole code.
 */
async function diagnosticsOf(
  pkg: PackageClient,
  uri: string,
  { timeoutMs, diagnosticsMs }: { timeoutMs: number; diagnosticsMs: number },
  where: string,
): Promise<Diagnostic[]> {
  const until = performance.now() + timeoutMs;
  for (;;) {
    const left = Math.max(1, until - performance.now());
    try {
      return await pkg.diagnostics(uri, { timeoutMs: Math.min(diagnosticsMs, left) });
    } catch (error) {
      if (!(error instanceof PlaygroundError && error.code === "timeout")) throw error;
      if (!pkg.unchecked(uri)) return [];
      if (performance.now() >= until)
        throw new Error(
          `${where}: the package was still checking the code after ${timeoutMs} ms, so its errors are not known (--timeout gives it longer, @noErrors does without them)`,
        );
    }
  }
}

/**
 * Answers the notes of one element: asks the package's workers, checks the diagnostics, returns
 * the notes with their answers. Throws an `Error` that says what and where.
 */
async function answer(
  pkg: PackageClient,
  dir: string,
  parts: ElementParts,
  uses: readonly Used[],
  notes: readonly Note[],
  limits: { timeoutMs: number; diagnosticsMs: number },
  where: string,
): Promise<Note[]> {
  const { timeoutMs } = limits;
  const { manifest } = pkg;
  const features = workerFeatures(pkg.initialized);
  if (parts.files && !features.includes("files"))
    throw new Error(
      `${where}: @filename needs a package whose workers name the feature "files"; the workers of ${manifest.id} name ${features.join(", ") || "none"}`,
    );
  // A cell builds only on cells of its own package (D92): an alias is the package.
  for (const used of uses)
    if (used.language !== manifest.id && !manifest.aliases.includes(used.language))
      throw new Error(`${where}: a ${used.language} cell cannot be used by a ${manifest.id} cell`);
  const doc = composeChain([...uses.map((u) => asUsed(u.parts)), parts], manifest);
  const uri = `${dir}main${manifest.extensions[0] ?? ""}`;
  const siblings = (parts.files ?? []).map((f) => ({ uri: `${dir}${f.name}`, text: f.text }));
  for (const file of [...siblings, { uri, text: doc.text }]) pkg.open(file.text, { uri: file.uri });
  try {
    const lines = parts.code.split("\n");
    const ask = async <T>(method: string, at: { line: number; character: number }) =>
      (await pkg.request(
        method,
        {
          textDocument: { uri },
          position: { line: doc.firstLine + at.line, character: at.character },
        },
        { timeoutMs },
      )) as T;
    const answered: Note[] = [];
    for (const n of notes) {
      const at = n.range.start;
      const here = `${where}, line ${at.line + 1} of the code`;
      if (n.kind === "hover") {
        const h = await ask<{ contents?: unknown; range?: Range } | null>("textDocument/hover", at);
        const text = hoverText(h?.contents).trim();
        if (text === "") throw new Error(`${here}: no hover at column ${at.character + 1}`);
        // The server's range of the word, if it is on the note's line; else the caret.
        const range = h?.range ? inCode(h.range, doc.firstLine) : n.range;
        answered.push({ ...n, range: range.start.line === at.line ? range : n.range, text });
      } else if (n.kind === "completion") {
        const found = await ask<unknown>("textDocument/completion", at);
        const list = (
          Array.isArray(found) ? found : ((found as { items?: unknown[] } | null)?.items ?? [])
        ) as { label?: unknown; sortText?: unknown }[];
        const typed = typedBefore(lines[at.line] ?? "", at.character);
        const key = (i: { label?: unknown; sortText?: unknown }) =>
          typeof i.sortText === "string" ? i.sortText : String(i.label);
        const items = list
          .filter((i) => typeof i.label === "string" && i.label.startsWith(typed))
          .sort((a, b) => key(a).localeCompare(key(b)))
          .slice(0, COMPLETIONS)
          .map((i) => (i.label as string).slice(0, 256));
        if (items.length === 0)
          throw new Error(`${here}: no completion after "${typed}" at column ${at.character + 1}`);
        answered.push({ ...n, items });
      } else answered.push(n);
    }
    // The diagnostics: an error the notes do not expect fails the build.
    const expected = notes.find((n) => n.kind === "expect" && n.items)?.items ?? [];
    const any = notes.some((n) => n.kind === "expect" && !n.items);
    if (!any) {
      const published = await diagnosticsOf(pkg, uri, limits, where);
      const errors = published.filter((d) => (d.severity ?? 1) === 1);
      const codes = errors.map((d) => (d.code === undefined ? "" : String(d.code)));
      const first = errors.find((_, i) => !expected.includes(codes[i] as string));
      if (first) {
        const line = (first.range?.start.line ?? doc.firstLine) - doc.firstLine;
        throw new Error(
          `${where}, line ${line + 1} of the code: unexpected error${first.code === undefined ? "" : ` ${String(first.code)}`}: ${first.message ?? ""} (@noErrors or @errors allows it)`,
        );
      }
      const missing = expected.filter((c) => !codes.includes(c));
      if (missing.length > 0)
        throw new Error(
          `${where}: @errors names ${missing.join(", ")}, which the package did not report`,
        );
    }
    return answered;
  } finally {
    for (const file of [{ uri }, ...siblings])
      pkg.notify("textDocument/didClose", { textDocument: { uri: file.uri } });
  }
}

/**
 * The page with each `<paidia-playground notes>` answered, through `answerNotes(language, parts,
 * notes, where, uses)`: the notes with their answers, or undefined to leave the element as it is.
 * `where` names the element in a message; `uses` are the cells its `depends-on` names, in
 * dependency order (D92), as `precomputePage` gives them. An element whose notes all have answers
 * stays as it is; one whose dependencies cannot be ordered stays as it is, and `problem` hears why.
 */
export async function annotatePage(
  html: string,
  answerNotes: (
    language: string,
    parts: ElementParts,
    notes: readonly Note[],
    where: string,
    uses: readonly Used[],
  ) => Promise<Note[] | undefined>,
  page = "the page",
  problem: (message: string) => void = () => {},
): Promise<string> {
  interface Cell {
    id: string | undefined;
    language: string | undefined;
    deps: string[];
    parts: ElementParts;
  }
  const cells = [...html.matchAll(ELEMENT)].map((match): [RegExpMatchArray, Cell] => {
    const [, attrs = "", inner = ""] = match;
    return [
      match,
      {
        id: attr(attrs, "id"),
        language: attr(attrs, "language"),
        deps: (attr(attrs, "depends-on") ?? "").split(/\s+/).filter(Boolean),
        parts: partsOf(inner),
      },
    ];
  });
  const byId = new Map<string, Cell>();
  for (const [, cell] of cells) if (cell.id !== undefined) byId.set(cell.id, cell);
  let out = "";
  let at = 0;
  let n = 0;
  for (const [match, cell] of cells) {
    const [whole, attrs = "", inner = ""] = match;
    n++;
    const language = cell.language;
    const found = NOTES.exec(inner);
    if (!/\snotes(\s|=|$)/i.test(attrs) || !language || !found) continue;
    const notes = readNotes(textOf(found[1] ?? ""));
    if (
      !notes.some((x) => (x.kind === "hover" && !x.text) || (x.kind === "completion" && !x.items))
    )
      continue;
    const where = `${page}: playground ${cell.id ? `"${cell.id}"` : `#${n}`}`;
    const chain = dependencyOrder<Cell>(cell, (c) => c.deps.map((d) => byId.get(d) ?? d), {
      name: (c) => c.id ?? "this playground",
    });
    if ("failure" in chain) {
      problem(`${where}: ${chain.failure.message}`);
      continue;
    }
    const uses = chain.order
      .slice(0, -1)
      .map((c) => ({ language: c.language ?? language, parts: c.parts }));
    const answered = await answerNotes(language, cell.parts, notes, where, uses);
    if (!answered) continue;
    const start = match.index ?? 0;
    const next = withBoxes(inner, answered).replace(NOTES, () => notesTemplate(answered));
    out += html.slice(at, start) + whole.replace(inner, () => next);
    at = start + whole.length;
  }
  return out + html.slice(at);
}

/**
 * Every `.html` file under `site`, each `<paidia-playground notes>` given its answers. The build
 * fails after every page was read, with each problem on a line of its own; no page with a problem
 * is written.
 */
export async function annotateSite(
  site: string,
  options: AnnotateOptions,
): Promise<{ pages: number; playgrounds: number }> {
  const timeoutMs = options.timeoutMs ?? 60_000;
  const warn = options.warn ?? ((m: string) => console.warn(m));
  const packages = new Packages({ ...options, timeoutMs, features: { checking: true } });
  const problems: string[] = [];
  let pages = 0;
  let playgrounds = 0;
  let opened = 0;
  try {
    const entries = await readdir(site, { recursive: true, withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith(".html")) continue;
      const file = join(entry.parentPath, entry.name);
      const html = await readFile(file, "utf8");
      if (!/<paidia-playground\b[^>]*\snotes/i.test(html)) continue;
      let filled = 0;
      let failed = false;
      const next = await annotatePage(
        html,
        async (language, parts, notes, where, uses) => {
          try {
            const entry = await packages.entry(language);
            if (!entry) {
              warn(`no package for ${language}`);
              return undefined;
            }
            let pkg: PackageClient;
            try {
              pkg = await packages.start(entry);
            } catch (error) {
              warn(`${entry.id}: ${String(error)}`);
              packages.drop(entry.id);
              return undefined;
            }
            const result = await answer(
              pkg,
              `playground:///annotate/${++opened}/`,
              parts,
              uses,
              notes,
              { timeoutMs, diagnosticsMs: options.diagnosticsMs ?? 3000 },
              where,
            );
            filled++;
            return result;
          } catch (error) {
            failed = true;
            problems.push(error instanceof Error ? error.message : String(error));
            return undefined;
          }
        },
        file,
        (message) => {
          failed = true;
          problems.push(message);
        },
      );
      if (filled > 0 && !failed) {
        await writeFile(file, next);
        pages++;
        playgrounds += filled;
      }
    }
  } finally {
    await packages.close();
  }
  if (problems.length > 0) throw new Error(`annotate:\n${problems.join("\n")}`);
  return { pages, playgrounds };
}
