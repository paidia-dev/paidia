/**
 * Notes answered at build time (docs/plan.md D96, docs/fences.md "Notes"): the step `notes` of
 * `paidia pages` (`pages.ts`, D195). For each `<paidia-playground notes>` of a page it asks the
 * package's own workers what the notes ask, and writes the answers:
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
 * setup, prelude, code and the text after it (and, for a package with an output that keeps a
 * session, the earlier playgrounds of the same `session`, as the editor reads them, D201), composed as the manifest says (`composeChain`), as
 * `precompute.ts` composes them (`page.ts` reads both); each file beside the code is a document of its own in the same
 * directory (`playground:///annotate/<n>/<path>`, the code `main<ext>` there). It is asked `textDocument/hover` for a
 * `^?` note and `textDocument/completion` for a `^|` note (the five labels that start with the word
 * before the caret, by `sortText`), and its diagnostics are awaited (`diagnosticsMs`; while the
 * server says it has ranges left to check, `playground/checking`, up to `timeoutMs`). The build
 * fails, naming the page, the playground and the line of the code, for an error the notes do not
 * expect (only severity 1 counts; `@errors` lists the codes exactly, `@noErrors` allows any), for
 * `@errors` codes the package did not report, for a note with no answer, and for files beside the
 * code with a package whose workers do not name the feature `files`. An element whose notes all have
 * answers stays as it is.
 */
import { hoverText, type PackageClient } from "../conformance/index.ts";
import { composeChain, contextFor } from "../data/chain.ts";
import { escapeAttribute } from "../data/items-html.ts";
import { type Note, readNotes } from "../data/notes.ts";
import {
  type Diagnostic,
  keepsSession,
  PlaygroundError,
  type Range,
  workerFeatures,
} from "../protocol/index.ts";
import { templateJson } from "../static/index.ts";
import { type Hears, hearing, inOrder, PageError, type Packages } from "./packages.ts";
import { asUsed, chainsOf, type ElementParts, playgroundsOf, type Used } from "./page.ts";

/** How many completions a note shows. */
const COMPLETIONS = 5;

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
  // The reader's code, not a part fixed before it (D197), which comes first.
  const code = /(<pre\b(?![^>]*\sdata-part=)[^>]*>\s*<code\b[^>]*>)([\s\S]*?)(<\/code>)/i.exec(
    clean,
  );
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
  { timeoutMs, diagnosticsMs }: AnnotatorLimits,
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
        throw new PageError(
          `the package was still checking the code after ${timeoutMs} ms, so its errors are not known (--timeout gives it longer, @noErrors does without them)`,
        );
    }
  }
}

/** How long an `Annotator` waits, in ms. */
export interface AnnotatorLimits {
  /** For an answer, and for a package that says it is still checking the code. */
  timeoutMs: number;
  /** For the diagnostics of a package that says nothing of them. */
  diagnosticsMs: number;
}

/** Answers notes with the packages' language servers, one document after the other in each. */
export class Annotator {
  readonly #packages: Packages;
  readonly #limits: AnnotatorLimits;
  #opened = 0;

  constructor(packages: Packages, limits: AnnotatorLimits) {
    this.#packages = packages;
    this.#limits = limits;
  }

  /**
   * The notes of a playground with their answers. Rejects with `NoWorkers` where no workers can
   * say, and with a `PageError` that says which line of the code has what is wrong.
   */
  async answer(
    language: string,
    parts: ElementParts,
    notes: readonly Note[],
    uses: readonly Used[],
    reads: readonly Used[] = [],
  ): Promise<Note[]> {
    const entry = await this.#packages.entry(language);
    return this.#packages.turn(entry.id, async () =>
      this.#ask(await this.#packages.start(entry), parts, uses, notes, reads),
    );
  }

  /** Asks the package's workers, and checks its diagnostics. */
  async #ask(
    pkg: PackageClient,
    parts: ElementParts,
    uses: readonly Used[],
    notes: readonly Note[],
    reads: readonly Used[],
  ): Promise<Note[]> {
    const { timeoutMs } = this.#limits;
    const { manifest } = pkg;
    const features = workerFeatures(pkg.initialized);
    if (parts.files && !features.includes("files"))
      throw new PageError(
        `@filename needs a package whose workers name the feature "files"; the workers of ${manifest.id} name ${features.join(", ") || "none"}`,
      );
    // A cell builds only on cells of its own package (D92): an alias is the package.
    for (const used of uses)
      if (used.language !== manifest.id && !manifest.aliases.includes(used.language))
        throw new PageError(`a ${used.language} cell cannot be used by a ${manifest.id} cell`);
    const dir = `playground:///annotate/${++this.#opened}/`;
    // The earlier cells of the session, before those it builds on, as the editor's document has them.
    const read = manifest.outputs.some(keepsSession)
      ? reads.filter((r) => r.language === manifest.id || manifest.aliases.includes(r.language))
      : [];
    const doc = composeChain(
      [...read.map((u) => ({ ...u.parts, reading: true })), ...uses.map((u) => u.parts), parts],
      manifest,
    );
    const uri = `${dir}main${manifest.extensions[0] ?? ""}`;
    const siblings = (parts.files ?? []).map((f) => ({ uri: `${dir}${f.name}`, text: f.text }));
    for (const file of siblings) pkg.open(file.text, { uri: file.uri });
    pkg.open(doc.text, { uri, context: contextFor(doc, parts.files) });
    const line = (n: number) => `line ${n + 1} of the code`;
    try {
      const lines = parts.code.split("\n");
      const ask = async <T>(method: string, at: { line: number; character: number }) => {
        try {
          return (await pkg.request(
            method,
            {
              textDocument: { uri },
              position: { line: doc.firstLine + at.line, character: at.character },
            },
            { timeoutMs },
          )) as T;
        } catch (error) {
          throw new PageError(
            `${line(at.line)}: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      };
      const answered: Note[] = [];
      for (const n of notes) {
        const at = n.range.start;
        const here = line(at.line);
        if (n.kind === "hover") {
          const h = await ask<{ contents?: unknown; range?: Range } | null>(
            "textDocument/hover",
            at,
          );
          const text = hoverText(h?.contents).trim();
          if (text === "") throw new PageError(`${here}: no hover at column ${at.character + 1}`);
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
            throw new PageError(
              `${here}: no completion after "${typed}" at column ${at.character + 1}`,
            );
          answered.push({ ...n, items });
        } else answered.push(n);
      }
      // The diagnostics: an error the notes do not expect fails the build.
      const expected = notes.find((n) => n.kind === "expect" && n.items)?.items ?? [];
      const any = notes.some((n) => n.kind === "expect" && !n.items);
      if (!any) {
        const published = await diagnosticsOf(pkg, uri, this.#limits);
        const errors = published.filter((d) => (d.severity ?? 1) === 1);
        const codes = errors.map((d) => (d.code === undefined ? "" : String(d.code)));
        const first = errors.find((_, i) => !expected.includes(codes[i] as string));
        if (first)
          throw new PageError(
            `${line((first.range?.start.line ?? doc.firstLine) - doc.firstLine)}: unexpected error${first.code === undefined ? "" : ` ${String(first.code)}`}: ${first.message ?? ""} (@noErrors or @errors allows it)`,
          );
        const missing = expected.filter((c) => !codes.includes(c));
        if (missing.length > 0)
          throw new PageError(
            `@errors names ${missing.join(", ")}, which the package did not report`,
          );
      }
      return answered;
    } finally {
      for (const file of [{ uri }, ...siblings])
        pkg.notify("textDocument/didClose", { textDocument: { uri: file.uri } });
    }
  }
}

/**
 * The page with each `<paidia-playground notes>` answered, through `answer(language, parts, notes,
 * uses)`: an `Annotator`'s, or a test's. `uses` are the cells its `depends-on` names, in
 * dependency order (D92), as `runPage` gives them. An element whose notes all have answers
 * stays as it is, and so does one that cannot be read, whose dependencies cannot be ordered, or for
 * which `answer` rejects: `hears` is told why.
 */
export async function annotatePage(
  html: string,
  answer: Annotator["answer"],
  hears: Partial<Hears> = {},
): Promise<string> {
  const playgrounds = playgroundsOf(html);
  const chainOf = chainsOf(playgrounds);
  // Asked all at once: each package answers in the page's order, and packages side by side.
  const answers = await inOrder(playgrounds, hears, async (playground, own) => {
    const { language, parts, attributes } = playground;
    const found = playground.template("notes");
    if (!attributes.has("notes") || found === undefined) return undefined;
    const notes = readNotes(found.text);
    if (
      !notes.some((x) => (x.kind === "hover" && !x.text) || (x.kind === "completion" && !x.items))
    )
      return undefined;
    const answered = await hearing(playground.name, own, async () => {
      const chain = chainOf(playground);
      if ("failure" in chain) throw new PageError(chain.failure);
      // The earlier playgrounds of its session in its language, once each (D201).
      const session = attributes.get("session");
      const built = new Set(chain.cells);
      const reads: Used[] = [];
      for (const earlier of playgrounds.slice(0, playgrounds.indexOf(playground))) {
        if (
          session === undefined ||
          session === "" ||
          earlier.tree !== playground.tree ||
          earlier.attributes.get("session") !== session ||
          earlier.language === undefined ||
          earlier.unread !== undefined ||
          built.has(earlier)
        )
          continue;
        reads.push(asUsed(earlier.language, earlier.parts));
      }
      return answer(language as string, parts, notes, chain.uses, reads);
    });
    return answered && { found, answered };
  });
  let out = "";
  let at = 0;
  for (const [i, { from, to }] of playgrounds.entries()) {
    const done = answers[i];
    if (!done) continue;
    const { found, answered } = done;
    // JSON with nothing the HTML parser, or `withBoxes`, reads as markup.
    const next = html.slice(from, found.from) + templateJson(answered) + html.slice(found.to, to);
    out += html.slice(at, from) + withBoxes(next, answered);
    at = to;
  }
  return out + html.slice(at);
}
