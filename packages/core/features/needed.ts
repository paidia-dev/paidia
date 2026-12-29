/**
 * What a run has another playground of the page run first (docs/plan.md D98, D262): a cell that it builds on, or a
 * playground whose output is a file here. One run there serves all who wait for it, and what began it for them ends it
 * with the last of them; one that somebody began there themselves is waited for and left to them.
 */
import type { RunResult } from "../../data/snapshot.ts";
import { until } from "../../data/until.ts";
import type { Model } from "../facade.ts";
import { sourceOf } from "../model/source.ts";

/** A run that was begun for others. */
interface Needed {
  readonly over: Promise<RunResult>;
  readonly end: AbortController;
  /** How many wait for it. */
  waiting: number;
}

/** Those that go on, by playground and outputs. */
const begun = new WeakMap<Model, Map<string, Needed>>();

/**
 * Has `model` run `outputs`, for a run that asks `check` and ends with `signal`, and settles once no run there is to
 * give them any more: what came of it is the playground's to say. Rejects as that run does where it did not begin.
 */
export async function runNeeded(
  model: Model,
  outputs: readonly string[],
  check: () => void,
  signal: AbortSignal,
): Promise<void> {
  const asks = sourceOf(model);
  if (!asks || outputs.length === 0) return;
  const all = begun.get(model) ?? new Map<string, Needed>();
  begun.set(model, all);
  const key = outputs.join();
  const goes = () => outputs.some((id) => asks.runs(id));
  const gone = (run: Needed) => {
    if (all.get(key) === run) all.delete(key);
  };
  for (;;) {
    check();
    // One that goes on and does not count is of an older program, or is ending.
    const isOld = !goes() && outputs.some((id) => model.output(id).status === "running");
    const others = isOld ? undefined : all.get(key);
    if (others || !goes()) {
      const run = others ?? begin();
      let gave: RunResult | undefined;
      run.waiting++;
      try {
        gave = await until(signal, run.over);
      } catch (error) {
        if (!others || signal.aborted) throw error;
      } finally {
        if (--run.waiting === 0) {
          gone(run);
          run.end.abort(signal.reason);
        }
      }
      // The press or the call that began it may not have been let do it, and this one's may be.
      if (others && !outputs.some((id) => gave?.outputs[id])) continue;
    } else {
      // An edit there meanwhile ends nothing: what the run gives is taken, as from one that was begun for this one.
      const goesOn = () => outputs.some((id) => asks.runs(id, true));
      await until(signal, whenNot(model, goesOn));
    }
    // Another may have taken its place.
    if (!goes()) return;
  }

  function begin(): Needed {
    const end = new AbortController();
    const over = (asks as NonNullable<typeof asks>).runFor(outputs, check, { signal: end.signal });
    const run = { over: over.finally(() => gone(run)), end, waiting: 0 };
    all.set(key, run);
    return run;
  }
}

/** Resolves once `holds` does no more, as `model` tells of its changes, and of the end of its runs with its own. */
const whenNot = (model: Model, holds: () => boolean): Promise<void> =>
  new Promise((resolve) => {
    const look = () => {
      if (holds()) return;
      for (const off of offs) off();
      resolve();
    };
    const offs = [model.subscribe(look), model.onEvent(look)];
    look();
  });
