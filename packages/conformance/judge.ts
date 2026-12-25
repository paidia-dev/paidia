/**
 * What an answer says of a cell, a template or a solution (docs/plan.md D60, D193): each `judge*`
 * gives why it does not hold, or undefined.
 */
import { applyItems, type Item, tallyOf } from "../protocol/index.ts";
import { reasons } from "../protocol/items-text.ts";
import { type Verdict, verdictsOf } from "./verdicts.ts";

/** What a package answered a run with: the `judge*` functions read it. */
export interface Answer {
  status: string;
  items: Item[];
}

type Diagnostic = { severity?: number; message: string };

/** Error (1) and warning (2) diagnostics: LSP's severities. */
const problemsOf = (items: Item[], worst = 2): string[] =>
  applyItems([], items)
    .filter((i) => i.kind === "application/vnd.playground.diagnostics+json")
    .flatMap((i) => i.data as Diagnostic[])
    .filter((d) => (d.severity ?? 1) <= worst)
    .map((d) => d.message);

const quote = (messages: string[]) =>
  messages
    .slice(0, 3)
    .map((m) => JSON.stringify(m))
    .join("; ");

/** Why a cell's answer is not clean, or undefined. */
export function judgeCell(answer: Answer): string | undefined {
  const problems = problemsOf(answer.items);
  if (answer.status !== "ok")
    return `status ${answer.status}${problems.length ? `: ${quote(problems)}` : ""}`;
  if (problems.length > 0) return `${problems.length} error or warning items: ${quote(problems)}`;
  return undefined;
}

/** Why verdicts say nothing of the code: there are none, or each is of a skipped test (D237). */
function noVerdict(verdicts: Verdict[]): string | undefined {
  if (verdicts.length === 0) return "the tests gave no verdict";
  return tallyOf(verdicts).total === 0 ? "every test was skipped" : undefined;
}

/** Why a template's answer is not "compiles, and every check fails", or undefined. */
export function judgeTemplate(answer: Answer): string | undefined {
  const errors = problemsOf(answer.items, 1);
  if (answer.status !== "ok")
    return `does not compile (status ${answer.status})${errors.length ? `: ${quote(errors)}` : ""}`;
  const verdicts = verdictsOf(answer.items);
  const none = noVerdict(verdicts);
  if (none) return none;
  const passing = verdicts.filter((v) => v.ok).map((v) => v.name);
  if (passing.length > 0) return `passes ${passing.length} checks it must fail: ${quote(passing)}`;
  return undefined;
}

/** Why a gap exercise's template does not run, or undefined: it may warn, and its gaps fail. */
export function judgeGapTemplate(answer: Answer): string | undefined {
  if (answer.status === "ok") return undefined;
  const errors = problemsOf(answer.items, 1);
  return `does not run (status ${answer.status})${errors.length ? `: ${quote(errors)}` : ""}`;
}

/** A bad verdict's test, with why it is bad. */
const named = (verdict: Verdict): string => {
  const why = reasons(verdict).join(": ");
  return why ? `${verdict.name} (${why})` : verdict.name;
};

/** Why a solution's answer is not "every check passes", or undefined. */
export function judgeSolution(answer: Answer): string | undefined {
  const errors = problemsOf(answer.items, 1);
  const verdicts = verdictsOf(answer.items);
  const failing = verdicts.filter((v) => !v.ok && v.skipped === undefined);
  if (failing.length > 0)
    return `fails ${failing.length} of ${tallyOf(verdicts).total} checks: ${quote(failing.map(named))}`;
  if (answer.status !== "ok")
    return `status ${answer.status}${errors.length ? `: ${quote(errors)}` : ""}`;
  return noVerdict(verdicts);
}
