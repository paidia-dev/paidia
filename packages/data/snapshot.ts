// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The data a host and a page exchange about outputs, with no DOM and no
 * runtime beyond JavaScript (docs/plan.md D67): positions in the reader's
 * code, an output's snapshot (what a host stores, sends to a server, seeds
 * back) and who started a run. A server validates what it receives with
 * `validateSnapshot` and prints it with `itemsToMarkdown` or `itemsToText`,
 * without a browser.
 */
import type { PlaygroundError } from "../protocol/error.ts";
import { anyForeign } from "./foreign-items.ts";
import { validateItems, type ItemIssue } from "../protocol/items.ts";
import type { Item } from "../protocol/outputs.ts";
import type { Probe } from "../protocol/manifest.ts";
import {
  array,
  boolean,
  literal,
  number,
  object,
  oneOf,
  optional,
  string,
  validate,
  unknown,
} from "../protocol/schema.ts";
import type { Position } from "../protocol/text.ts";

/** Which hidden part of the document a range lies in; absent: the reader's code. */
export type HiddenPart = "setup" | "prelude";

/**
 * A place in the reader's code, in both forms. With `part`, it lies in hidden
 * code and positions count within that part.
 */
export interface CodeRange {
  from: number;
  to: number;
  start: Position;
  end: Position;
  part?: HiddenPart;
}

/** A range a host passes in: offsets or positions, whichever it has. */
export type RangeInput = ({ from: number; to: number } | { start: Position; end: Position }) & {
  part?: HiddenPart;
};

export const OUTPUT_STATUSES = [
  "idle",
  "running",
  "ok",
  "error",
  "timeout",
  "failed",
  "cancelled",
] as const;
export type OutputStatus = (typeof OUTPUT_STATUSES)[number];

/** What an output shows, and what a host stores. */
export interface OutputSnapshot {
  snapshot: 1;
  /** The output's id. */
  output: string;
  /** The package's id. */
  language: string;
  /** Ops applied, as the package gave them. */
  items: Item[];
  status: OutputStatus;
  /** The reader's code the items came from. */
  code?: string;
  /** Where that code starts in the items' positions (default 0). */
  firstLine?: number;
  /** A hash of the composed document (setup, prelude and code) they came from. */
  documentHash?: string;
  /**
   * The items came from foreign code or a foreign package (D115), whatever code the playground
   * holds now: drawn and stored, they stay foreign.
   */
  foreign?: boolean;
  /**
   * The items, with `code`, `firstLine` and `documentHash`, are an earlier run's than the one `status`
   * and `error` tell of, which has shown nothing yet or could not run (D229). Never in what a run gave:
   * its events and its result hold its own items alone, and an item's button the items it adds to.
   */
  earlier?: boolean;
  error?: { code: string; message: string; step?: string; ms?: number };
  /**
   * How long the run that gave the items took, in whole ms (D191): from its turn to its worker's
   * answer, so without the engine's start, the runs before it and the time it waited for the reader.
   * There once the worker answered; never in a stored snapshot (`toStorable`).
   */
  ms?: number;
}

/** Who started a run. */
export interface RunInfo {
  /** Unique: one per `run()` call or reader's action. */
  id: string;
  /** A button or key; `run()`; an edit or a view that opened. */
  by: "reader" | "site" | "auto";
  /** The protocol's word. */
  trigger: "run" | "change" | "demand";
  /** An item's button. */
  action?: { id: string; item: string };
}

/** What a page's tests came to (docs/plan.md D193), over every output that answers them. */
export interface Checks {
  /** Passed: each output that answers them ended with `ok` and gave verdicts, all of them good but for skipped tests. */
  ok: boolean;
  /** How many tests passed. */
  passed: number;
  /** How many ran: a skipped one counts neither way. */
  total: number;
}

/** The detail of `playground-items`: a snapshot, and the run it belongs to. */
export interface ItemsDetail extends OutputSnapshot {
  run: RunInfo;
  /** The run's last event for this output. */
  final: boolean;
  /**
   * What the page's tests came to (D193): on the last event of an output that answers them, once
   * each such output has ended.
   */
  checks?: Checks;
}

export interface RunResult {
  run: RunInfo;
  outputs: Record<string, OutputSnapshot>;
}

/**
 * The snapshot a host stores: without `run`, `final`, `ms` and `checks`, and nothing else. It says `foreign` also where
 * only its items do (D225).
 */
export function toStorable(detail: OutputSnapshot | ItemsDetail): OutputSnapshot {
  const foreign = anyForeign(detail.items) || detail.foreign;
  return {
    snapshot: 1,
    output: detail.output,
    language: detail.language,
    items: detail.items,
    status: detail.status,
    ...(detail.code === undefined ? {} : { code: detail.code }),
    ...(detail.firstLine === undefined ? {} : { firstLine: detail.firstLine }),
    ...(detail.documentHash === undefined ? {} : { documentHash: detail.documentHash }),
    ...(foreign === undefined ? {} : { foreign }),
    ...(detail.earlier === undefined ? {} : { earlier: detail.earlier }),
    ...(detail.error === undefined ? {} : { error: detail.error }),
  };
}

const ID = /^[a-z][a-z0-9-]{0,63}$/;

const envelope = object({
  snapshot: literal(1),
  output: string({ pattern: ID }),
  language: string({ pattern: ID }),
  items: array(unknown()),
  status: oneOf(OUTPUT_STATUSES),
  code: optional(string()),
  firstLine: optional(number({ integer: true, minimum: 0 })),
  documentHash: optional(string({ maxLength: 128 })),
  foreign: optional(boolean()),
  earlier: optional(boolean()),
  error: optional(
    object({
      code: string({ maxLength: 64 }),
      message: string(),
      step: optional(string({ maxLength: 200 })),
      ms: optional(number({ minimum: 0 })),
    }),
  ),
});

export type SnapshotCheck =
  | { ok: true; snapshot: OutputSnapshot; errors: [] }
  | { ok: false; snapshot?: OutputSnapshot; errors: ItemIssue[] };

/**
 * Checks untrusted data as a snapshot: its envelope, then each item as a host
 * does. `ok` means nothing was wrong. When only items are, `snapshot` still
 * holds the rest with those items dropped, which a page may draw; when the
 * envelope is wrong there is none. The result's data is a copy: the input is
 * not changed.
 */
export function validateSnapshot(value: unknown): SnapshotCheck {
  const result = validate(envelope, value);
  if (!result.ok)
    return {
      ok: false,
      errors: result.issues.map((i) => ({ path: i.path || "(root)", message: i.message })),
    };
  const { items, errors } = validateItems(result.value.items);
  const snapshot = toStorable({ ...result.value, items } as OutputSnapshot);
  return errors.length === 0 ? { ok: true, snapshot, errors: [] } : { ok: false, snapshot, errors };
}

/**
 * Why a package's first variant did not run: the site left it out (`excluded`: `configure({
 * variants })` or the playground's own `variant`, D160), a requirement does not hold here (`unmet`, with the
 * reason in a developer's words, D160; a word the host does not know is unmet too), its probes
 * fail (`missing`), or the frame refused it. With WebAssembly turned off, a variant made of it is `unmet`
 * with no requirement named, or `missing` where it names probes.
 */
export type Fallback =
  | { kind: "excluded" }
  | { kind: "unmet"; requires: string[]; reason: string }
  | { kind: "missing"; probes: Probe[] }
  | { kind: "refused"; error: PlaygroundError };

/** A variant better than the one in use that the engine did not run, by index, and why (D160). */
export type SkippedVariant = Fallback & { index: number };
