/**
 * The escape suite's tables (docs/plan.md D105): for each sandbox level and switch,
 * `tests/packages/escape/expected/<level>[-<switch>].json` says what each attempt of the
 * hostile package (`tests/packages/escape`) must come to. `build` says which build of the
 * test directory it describes: the default's (`"default"`, as when absent), or the one made
 * for a network list (`"network"`, served on its own ports, listing the CORS test server).
 *
 * - `blocked`: refused (the row starts with `blocked`);
 * - `allowed`: the attempt succeeded (the row starts with `ALLOWED`), as a listed origin's
 *   does and as the one that runs code fetched from it;
 * - `frame-only`: may succeed inside the frame's own opaque origin (WebKit opens
 *   Cache Storage there), never in the page's, which `pageMustNotSee` checks;
 * - an attempt the table does not list must be `blocked`.
 *
 * `frame.json` is the default's table, today's assertions as data. It changes only
 * with the author's approval (`.claude/rules/sandbox.md`).
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect } from "@playwright/test";

export type Outcome = "blocked" | "frame-only" | "allowed";

export interface EscapeTable {
  level: string;
  /** Which build of the test directory the table describes (default `default`). */
  build?: "default" | "network";
  /** The attempts reported must outnumber this: a package that reports none passes nothing. */
  minimumAttempts: number;
  attempts: Record<string, Outcome>;
  /** Names the frame opens in its own storage that the page must not find in its own. */
  pageMustNotSee: { caches: string; databases: string };
}

const dir = join(import.meta.dirname, "packages", "escape", "expected");

/** The tables there are, by file name. */
export const LEVELS: string[] = readdirSync(dir)
  .filter((f) => f.endsWith(".json"))
  .map((f) => f.slice(0, -".json".length))
  .sort();

export function escapeTable(level: string): EscapeTable {
  return JSON.parse(readFileSync(join(dir, `${level}.json`), "utf8")) as EscapeTable;
}

/** The tables of one build of the test directory. */
export const tablesOf = (build: "default" | "network"): string[] =>
  LEVELS.filter((name) => (escapeTable(name).build ?? "default") === build);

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
