/**
 * The states of a proof, computed at build time (docs/plan.md D199): the step `states` of `paidia
 * pages`. For a playground whose package steps (a worker feature `steps`, D95) the package's workers
 * check the document a step at a time, as the reader's press of Step does, and after each step the
 * outputs that follow the cursor are produced at that place, as the stepper asks them (D95). What
 * they show goes into one file (`data/states.ts`), which the page fetches at the first press.
 *
 * A step that fails, an output that fails, or a limit that passes ends it with a message; so does a
 * proof of more than `MAX_STATE_STEPS` steps. The build fails with it, as a run that fails does,
 * unless the playground is marked `fails`: then the states up to there are kept.
 */
import type { PackageClient, Produced } from "../conformance/index.ts";
import { type ChainDocument, contextFor } from "../data/chain.ts";
import { documentHash, madeOf } from "../data/prefix.ts";
import { validateSnapshot } from "../data/snapshot.ts";
import { MAX_STATE_STEPS, packSteps, type StateOutput, type StatesFile } from "../data/states.ts";
import { positionOf } from "../core/code-range.ts";
import {
  applyItems,
  declaredFeatures,
  type OutputDecl,
  PlaygroundError,
  type Position,
  type ProduceParams,
  validate,
} from "../protocol/index.ts";
import { offsetAt } from "../protocol/text.ts";
import { number, object } from "../protocol/schema.ts";
import type { ElementParts } from "./page.ts";

/** What states a playground gave. */
export interface StatesRun {
  file?: StatesFile;
  /** The package's workers do not check in steps. */
  unsupported?: true;
  /** Why there are none, or why they end early. */
  failed?: string;
  /** A limit passed: the workers are not to be used again. */
  spent?: true;
}

/** What a run sends beside the document it names (`precompute.ts`). */
type Sent = Pick<ProduceParams, "tests">;

/** Whether a package's workers check in steps. */
export const steps = (manifest: PackageClient["manifest"]): boolean =>
  manifest.workers.some((worker) => declaredFeatures(worker).includes("steps"));

/** The outputs the stepper asks at each step: those that follow the cursor, as the model asks them. */
export const followed = (manifest: PackageClient["manifest"]): OutputDecl[] =>
  manifest.outputs.filter((o) => o.follow === "cursor");

/** The trigger the model asks an output with (`ownTrigger`, D84). */
const triggerOf = (o: OutputDecl) =>
  o.triggers.includes("run") ? "run" : o.triggers.includes("demand") ? "demand" : "change";

const answer = object({
  position: object({
    line: number({ integer: true, minimum: 0 }),
    character: number({ integer: true, minimum: 0 }),
  }),
});

let documents = 0;

/** What a message calls an error. */
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * The states of `document`, a playground's composed document in `pkg`, step by step. `fails`: a
 * proof meant to fail keeps the states before it does.
 */
export async function statesOf(
  pkg: PackageClient,
  document: ChainDocument,
  timeoutMs: number,
  { files }: Pick<ElementParts, "files">,
  sent: Sent,
  fails: boolean,
): Promise<StatesRun> {
  const { manifest } = pkg;
  const outputs = followed(manifest);
  const text = document.text;
  const uri = pkg.open(text, {
    uri: `playground:///states/${++documents}${manifest.extensions[0] ?? ""}`,
    context: contextFor(document, files),
  });
  const { firstLine } = document;
  const length = document.codeEnd - document.codeStart;
  const taken: { at: number; outputs: StateOutput[] }[] = [];
  let failed: string | undefined;
  let spent = false;

  /** Produces the followed outputs at `position`; false once one failed. */
  const produceAt = async (at: number, position: Position): Promise<boolean> => {
    const here: StateOutput[] = [];
    for (const output of outputs) {
      let done: Produced;
      try {
        done = await pkg.produce(
          {
            output: output.id,
            textDocument: { uri },
            trigger: triggerOf(output),
            ...(output.needs ? { range: { start: position, end: position } } : {}),
            ...sent,
          },
          { timeoutMs },
        );
      } catch (error) {
        failed = `${output.id} at offset ${at}: ${messageOf(error)}`;
        spent = error instanceof PlaygroundError && error.code === "timeout";
        return false;
      }
      if (done.status === "error") {
        failed = `${output.id} at offset ${at} ended with an error`;
        return false;
      }
      here.push({ output: output.id, status: done.status, items: applyItems([], done.items) });
    }
    taken.push({ at, outputs: here });
    return true;
  };

  let at = 0;
  let place = positionOf(text, document.codeStart);
  // What comes before the code, such as a hidden setup, is no step of the reader's.
  let from = document.codeStart > 0 ? place : undefined;
  let reached = document.codeStart;
  if (await produceAt(0, place)) {
    for (let n = 0; n < MAX_STATE_STEPS + 1; n++) {
      if (n === MAX_STATE_STEPS) {
        failed = `the proof has more than ${MAX_STATE_STEPS} steps`;
        break;
      }
      let moved: Position;
      try {
        const result = await pkg.request(
          "playground/step",
          { textDocument: { uri }, ...(from ? { from } : {}), to: "next" },
          { timeoutMs },
        );
        const read = validate(answer, result);
        if (!read.ok) throw new Error("the answer of playground/step has no position");
        moved = (result as { position: Position }).position;
      } catch (error) {
        failed = `a step: ${messageOf(error)}`;
        spent = error instanceof PlaygroundError && error.code === "timeout";
        break;
      }
      const offset = offsetAt(text, moved);
      // A step that goes nowhere ends the proof; one behind the code is no step of the reader's.
      if (offset <= reached) break;
      reached = offset;
      from = moved;
      const next = Math.min(Math.max(offset - document.codeStart, 0), length);
      if (next > at) {
        at = next;
        place = positionOf(text, document.codeStart + next);
        if (!(await produceAt(at, place))) break;
      }
      if (offset >= document.codeEnd) break;
    }
  }
  if (!spent) pkg.notify("textDocument/didClose", { textDocument: { uri } });
  // What a page would drop when it reads the file is a mistake of the package, said here (D86).
  for (const { at: place, outputs: made } of taken) {
    for (const o of made) {
      const checked = validateSnapshot({ snapshot: 1, language: manifest.id, ...o });
      if (checked.errors.length > 0 && failed === undefined)
        failed = `${o.output} at offset ${place}: ${checked.errors[0]?.message ?? "an item is not valid"}`;
    }
  }
  const keep = failed === undefined || (fails && taken.length > 0);
  return {
    ...(keep && taken.length > 0
      ? {
          file: {
            states: 1,
            language: manifest.id,
            documentHash: documentHash(text, madeOf(files)),
            ...(firstLine > 0 ? { firstLine } : {}),
            steps: packSteps(taken),
          },
        }
      : {}),
    ...(failed !== undefined && !fails ? { failed } : {}),
    ...(spent ? { spent } : {}),
  };
}
