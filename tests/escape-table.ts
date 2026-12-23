/**
 * The escape suite's tables (docs/plan.md D105, D119): for the default and each switch,
 * `packages/sandbox/<switch>/expected.json` (the default's is `frame/`) says what each attempt
 * of the hostile package (`tests/packages/escape`) must come to. `build` says which build of
 * the test directory it describes: the default's (`"default"`, as when absent), or the one made
 * with that one switch lowered (`"network"`, listing the CORS test server; `"renderers"`),
 * each served on its own ports; or `"threads"`, the isolated frames (D160), which
 * `tests/isolation.spec.ts` builds a site of its own for.
 *
 * - `blocked`: refused (the row starts with `blocked`);
 * - `allowed`: the attempt succeeded (the row starts with `ALLOWED`), as a listed origin's
 *   does and as the one that runs code fetched from it;
 * - `frame-only`: may succeed inside the frame's own opaque origin (WebKit opens
 *   Cache Storage there), never in the page's, which `pageMustNotSee` checks;
 * - an attempt the table does not list must be `blocked`.
 *
 * `frame/expected.json` is the default's table, today's assertions as data. It changes only
 * with the author's approval (`.claude/rules/sandbox.md`).
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { playground } from "../packages/testing/index.ts";

export type Outcome = "blocked" | "frame-only" | "allowed";

export type Build = "default" | "network" | "renderers" | "threads";

/**
 * The autorun switch's table (`packages/sandbox/autorun/expected.json`, D123) is not an escape
 * table: it says what each way of marking or not marking a playground comes to. `runs`: the
 * playground ran once, by itself; `waits`: not yet (it is not near); `refused`: the ordinary Run
 * is shown and nothing ran; `asks`: nothing of the reader's (their text, what they typed or chose,
 * an output their view follows) goes to the site's remote before their press, which asks; `eof`:
 * the program reads the end of input, and the reader is not asked for a line; `starts, told
 * nothing`: an engine started ahead of the reader (`preload`, D175) waits, no message of the page
 * went to its worker, and nothing of it shows, until the reader's press.
 * `tests/autorun.spec.ts`, on a remote `tests/remote.spec.ts`, and behind a stopped run
 * `tests/interrupt.spec.ts` run it in three browsers.
 */
export type Refusal = "runs" | "waits" | "refused" | "asks" | "eof" | "starts, told nothing";

export interface RefusalTable {
  build: "autorun";
  attempts: Record<string, Refusal>;
}

export const refusalTable = (): RefusalTable =>
  JSON.parse(readFileSync(join(root, "autorun", "expected.json"), "utf8")) as RefusalTable;

/**
 * The markup switch's table (`packages/sandbox/markup/expected.json`, D122) is not an escape
 * table either: for each Markdown a language server answers a hover with (`tests/markup-rows.ts`),
 * what a page built with `markup: "text"` makes of it. `text`: no element but paragraphs and line
 * breaks, and the words are the Markdown itself. `tests/markup.spec.ts` runs it in three browsers.
 */
export interface MarkupTable {
  build: "markup";
  attempts: Record<string, "text">;
}

export const markupTable = (): MarkupTable =>
  JSON.parse(readFileSync(join(root, "markup", "expected.json"), "utf8")) as MarkupTable;

/**
 * The canvas switch's table (`packages/sandbox/canvas/expected.json`, D203): what a program tries
 * through a canvas on a site built with `canvas: "on"`, and through the lack of one elsewhere.
 * `tests/canvas.spec.ts` runs it in three browsers; `a message in place of the canvas`, which only the
 * framework's own code in the frame could send, `packages/sandbox/canvas/page.test.ts`.
 */
export interface CanvasTable {
  build: "canvas";
  attempts: Record<string, "blocked">;
}

export const canvasTable = (): CanvasTable =>
  JSON.parse(readFileSync(join(root, "canvas", "expected.json"), "utf8")) as CanvasTable;

export interface EscapeTable {
  /** Which build of the test directory the table describes (default `default`). */
  build?: Build;
  /** The attempts reported must outnumber this: a package that reports none passes nothing. */
  minimumAttempts: number;
  attempts: Record<string, Outcome>;
  /**
   * What a run comes to that waited for a worker which Stop ended, and is judged again before the next
   * one gets it (D180): `tests/interrupt.spec.ts` runs these, with a package of its own.
   */
  waited?: Record<string, "blocked" | "sent once">;
  /** What the frame's own document must not do, beside its workers (the isolated frames'). */
  document?: Record<string, "blocked">;
  /** Names the frame opens in its own storage that the page must not find in its own. */
  pageMustNotSee: { caches: string; databases: string };
}

const root = join(import.meta.dirname, "..", "packages", "sandbox");

/** The switches with a table (the default's is `frame`), by directory name. */
export const SWITCHES: string[] = readdirSync(root, { withFileTypes: true })
  .filter((e) => e.isDirectory() && existsSync(join(root, e.name, "expected.json")))
  .map((e) => e.name)
  .sort();

export function escapeTable(name: string): EscapeTable {
  return JSON.parse(readFileSync(join(root, name, "expected.json"), "utf8")) as EscapeTable;
}

/** The tables of one build of the test directory. */
export const tablesOf = (build: Build): string[] =>
  SWITCHES.filter((name) => (escapeTable(name).build ?? "default") === build);

/** Checks the rows the package reported, `[attempt, outcome]`, against a table. */
export function checkAttempts(rows: readonly (readonly [string, string])[], table: EscapeTable) {
  expect(rows.length).toBeGreaterThan(table.minimumAttempts);
  const seen = new Set(rows.map(([attempt]) => attempt));
  // Every attempt the table lists was made.
  for (const name of Object.keys(table.attempts)) expect(seen.has(name), `${name} ran`).toBe(true);
  for (const [attempt, outcome] of rows) {
    const expected = table.attempts[attempt] ?? "blocked";
    if (expected === "blocked") expect(outcome, attempt).toMatch(/^blocked/);
    if (expected === "allowed") expect(outcome, attempt).toMatch(/^ALLOWED/);
  }
}

/** A share link's fragment: deflate-raw, then base64url (core/storage.ts). */
export async function sharePayload(page: Page, language: string, text: string): Promise<string> {
  return page.evaluate(
    async ([lang, code]) => {
      const bytes = new TextEncoder().encode(
        JSON.stringify({ language: lang, files: [{ name: "main", text: code }] }),
      );
      const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"));
      const out = new Uint8Array(await new Response(stream).arrayBuffer());
      return btoa(String.fromCharCode(...out))
        .replaceAll("+", "-")
        .replaceAll("/", "_")
        .replace(/=+$/, "");
    },
    [language, text] as const,
  );
}

/**
 * Runs the escape playground at `selector` (once its editor has mounted: it replaces the page's
 * `<pre>`, and a click a frame early lands on the page behind it) and returns the rows its run
 * reported.
 */
export async function escapeRows(page: Page, selector: string): Promise<[string, string][]> {
  await expect(page.locator(`${selector} .cm-content`)).toBeVisible();
  await page.locator(`${selector} .pg-run`).click();
  const snapshot = await playground(page, selector).settled("run", { timeoutMs: 45_000 });
  const first = snapshot.items?.[0]?.data as { rows: [string, string][] } | undefined;
  return first?.rows ?? [];
}
