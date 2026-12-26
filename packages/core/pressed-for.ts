/**
 * A press for one program alone (docs/plan.md D230). The press of a still picture's Run comes before there
 * is a model, and what it runs goes to a worker seconds later: a stored edit, a share link or a write
 * of the page may put another program there meanwhile, which the reader has not seen. So the press carries a
 * condition, and a run by it asks before each thing it runs (`questionOf`): as it begins, before each
 * cell that runs first, and with the kernel's judging of the run itself, the last time in the turn it is sent
 * (the call's `guard`). A cell that runs first is a run of its own, by the site: it is handed the same question
 * and asks it in the same places, so what is written into the cell while it waits for its editor is not sent
 * either. It only holds back those runs: what the kernel admits is the same, and nobody who reads the
 * playground's state is refused.
 */
import { PlaygroundError } from "../protocol/index.ts";

/** What a model sends with a run beside the code, as one text to compare. */
export interface Beside {
  /** As the model was made: what the page says, and nothing typed. */
  first(): string;
  now(): string;
}

const beside = new WeakMap<object, Beside>();

/** Records what `model` sends beside its code. */
export function trackBeside(model: object, its: Beside): void {
  beside.set(model, its);
}

/** What `model` sends beside its code. */
export const besideOf = (model: object): Beside | undefined => beside.get(model);

/** Whether what each press was for still stands. */
const conditions = new WeakMap<object, () => boolean>();

/**
 * Makes `event` a press for the program that `model` has now, while `stands` says so too: what this
 * module cannot see, such as whose code stood on the page.
 */
export function pressFor(model: object, event: Event, stands: () => boolean): void {
  const its = beside.get(model);
  const was = its?.now();
  conditions.set(event, () => its?.now() === was && stands());
}

/** A run that its press was not for. Nobody is told of it: the playground is as if nobody had pressed. */
export class OtherProgram extends PlaygroundError {
  constructor() {
    super(
      "cancelled",
      "the program is another than the one the reader saw when they pressed Run; it runs when they press again",
    );
  }
}

/**
 * The question of a run by `by`, which throws `OtherProgram` once the run is not to be: `handed`, that of the
 * run it runs for, else that of its own press, if the press is for one program alone. None for any other run.
 */
export function questionOf(by: unknown, handed?: () => void): (() => void) | undefined {
  if (handed) return handed;
  const stands = typeof by === "object" && by !== null ? conditions.get(by) : undefined;
  return (
    stands &&
    (() => {
      if (!stands()) throw new OtherProgram();
    })
  );
}
