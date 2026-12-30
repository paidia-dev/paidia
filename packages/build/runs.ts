/**
 * What a press of Run is held to in the build (docs/plan.md D195): the step `runs` of `paidia pages`
 * (`pages.ts`). `precompute.ts` runs each playground of a page; here is which of a package's outputs
 * that takes, and what is wrong with what they gave.
 *
 * - The code runs without an error, or, marked `fails`, with one. An error is a run's status, as the
 *   page shows it; a run that does not end is wrong whatever the mark says.
 * - With an expected text, the output that the playground shows first gives that text, as Copy of it
 *   does: its white space at the end is not compared.
 * - An exercise's solution runs too (D172), without an error, and passes its hidden tests: also the
 *   outputs that judge them are asked, which a press of Run may leave out. What the reader starts
 *   from need not pass them. The expected text is then the solution's.
 */
import { judgeSolution } from "../conformance/judge.ts";
import type { Produced } from "../conformance/index.ts";
import { runOutputs } from "../core/runs.ts";
import type { Item, Manifest, OutputDecl, Range, Trigger } from "../protocol/index.ts";
import { itemsToText } from "../protocol/items-text.ts";
import { arrange, namesIn } from "../protocol/parts.ts";

/** What a playground is run for, which says the outputs that are produced. */
export interface Want {
  /** Its outputs are written into the page: those of Run and of a change. */
  write?: boolean;
  /** The names in the playground's `tabs` and in the page's `<paidia-output>`s of it: an output on demand that they name is written too. */
  tabs?: string | undefined;
  /** It is held to what the page says: what a press of Run produces. */
  check?: boolean;
  /** And the outputs that judge its hidden tests. */
  tests?: boolean;
  /**
   * Its proof is checked a step at a time and the outputs that follow the cursor are produced at each
   * (D199, `states.ts`), instead of a run; `fails`: the proof is meant to fail.
   */
  states?: { fails: boolean };
}

/** How one output of a run ended. */
export interface Ended {
  output: string;
  /** A press of Run produces it. */
  run: boolean;
  /** It gives a verdict on each hidden test. */
  judges: boolean;
  /** Undefined for one that did not end: refused, past the limit, its worker gone. `why` says it. */
  status?: Produced["status"];
  why?: string;
  /** What it shows: nothing where it did not end. */
  items: Item[];
  /** The line of the text sent where the code starts. */
  firstLine: number;
}

const VERDICTS = "application/vnd.playground.verdicts+json";

/** An output that a run produces, and by which trigger it is asked for. */
export interface Produces extends Pick<Ended, "run" | "judges"> {
  output: OutputDecl;
  trigger: Trigger;
  /** What it shows goes into the page. */
  written: boolean;
}

/**
 * What of a package's outputs `want` takes, in the package's order. One that answers only on demand
 * and needs a place in the code is not asked: there is no cursor here. One that needs none is written
 * where the page names it.
 */
export function producedFor(
  declared: Pick<Manifest, "outputs" | "groups">,
  want: Want,
): Produces[] {
  const { outputs } = declared;
  const byRun = runOutputs(outputs);
  const named = arrange(declared, want.write ? namesIn(want.tabs ?? "") : []).shown;
  return outputs.flatMap((output): Produces[] => {
    const { triggers, needs, kinds } = output;
    const run = byRun.includes(output);
    const judges = want.tests === true && kinds.includes(VERDICTS);
    // What answers the page's tests is Check's (D193): the build asks it of a solution alone.
    if (output.tests && !judges) return [];
    const asked = named.some((one) => one.output === output.id);
    const written = want.write === true && (asked || !triggers.every((t) => t === "demand"));
    const as = (trigger: Trigger) => [{ output, trigger, run, judges, written }];
    if (triggers.includes("run")) return as("run");
    if (triggers.includes("change") && (want.write || judges)) return as("change");
    if (triggers.includes("demand") && !needs && ((want.check && run) || judges || asked))
      return as("demand");
    return [];
  });
}

/** Where the code went wrong, for a message: by the first error a run points at, if it does. */
function placeOf({ items, firstLine }: Ended): { line: string; message?: string } {
  const place = (range: Range | undefined) => {
    const line = (range?.start.line ?? -1) - firstLine;
    if (range === undefined) return "";
    return line < 0 ? "before the code: " : `line ${line + 1} of the code: `;
  };
  for (const item of items) {
    if (item.kind !== "application/vnd.playground.diagnostics+json") continue;
    const errors = item.data as { range?: Range; severity?: number; message: string }[];
    const first = errors.find((d) => (d.severity ?? 1) === 1);
    if (first) return { line: place(first.range), message: first.message };
  }
  // What it shows last is what a program says of its end.
  return { line: place(items.at(-1)?.source) };
}

/** Why an output of a run ended with an error: what it says of its place, else the last line it shows. */
export function errorOf(ended: Ended): string {
  const { line, message } = placeOf(ended);
  // Where a program prints its error, the last line says it in most languages.
  const said =
    message?.split("\n")[0] ?? itemsToText(ended.items).trimEnd().split("\n").at(-1) ?? "";
  const text = said.trim();
  const short = text.length > 200 ? `${text.slice(0, 200)}…` : text;
  return `${line}${ended.output} ended with an error${short ? `: ${short}` : ""}`;
}

/** The last lines of what a run that ended with an error shows, below its message, where that names no line. */
export function traceOf(ended: Ended): string | undefined {
  const lines = itemsToText(ended.items).trimEnd().split("\n");
  if (placeOf(ended).line || lines.length < 2) return undefined;
  return lines
    .slice(-10)
    .map((line) => `\n    ${line}`)
    .join("");
}

/** A text's lines, without the white space at the end of each and the empty ones at the end of all. */
function linesOf(text: string): string[] {
  const lines = text.split("\n").map((line) => line.trimEnd());
  while (lines.at(-1) === "") lines.pop();
  return lines;
}

/** What a playground's page says of its run. */
export interface Promised {
  /** It is meant to fail. */
  fails?: boolean;
  /** The text it shows. */
  expected?: string | undefined;
  /** Its attribute `tabs`, whose first output is the one shown first. */
  tabs?: string | undefined;
}

/** What is wrong with the run of a playground, by what a press of Run gave; undefined for nothing. */
export function wrongWith(
  ended: readonly Ended[],
  { fails = false, expected, tabs = "" }: Promised,
): string | undefined {
  const runs = ended.filter((e) => e.run);
  const cut = runs.find((e) => e.why !== undefined);
  if (cut) return cut.why;
  const error = runs.find((e) => e.status === "error");
  if (error && !fails) return errorOf(error) + (traceOf(error) ?? "");
  if (!error && fails) return "it is marked `fails`, and its run ended without an error";
  if (expected === undefined) return undefined;
  // A tab may be a part of an output, `run.pictures` (D174).
  const names = tabs.split(/\s+/).map((name) => name.split(".")[0]);
  const shown = names.map((n) => runs.find((e) => e.output === n)).find(Boolean) ?? runs[0];
  if (!shown) return undefined;
  const got = linesOf(itemsToText(shown.items));
  const meant = linesOf(expected);
  const at = Array.from({ length: Math.max(got.length, meant.length) }, (_, i) => i).find(
    (i) => got[i] !== meant[i],
  );
  if (at === undefined) return undefined;
  const say = (line: string | undefined) =>
    line === undefined ? "missing" : JSON.stringify(line.slice(0, 200));
  return `line ${at + 1} of what ${shown.output} shows is ${say(got[at])}, expected ${say(meant[at])}`;
}

/** What is wrong with the run of an exercise's solution; undefined for nothing. */
export function wrongWithSolution(
  ended: readonly Ended[],
  promised: Pick<Promised, "expected" | "tabs">,
): string | undefined {
  for (const { judges, output, status, why, items } of ended) {
    if (!judges) continue;
    const wrong = why ?? judgeSolution({ status: status ?? "error", items });
    if (wrong !== undefined) return `its solution: ${output}: ${wrong}`;
  }
  const wrong = wrongWith(
    ended.filter((e) => !e.judges),
    promised,
  );
  return wrong && `its solution: ${wrong}`;
}
