/**
 * The `input-live` feature (docs/plan.md D97): a running program asks the reader for a line
 * (`playground/input`, docs/protocol.md §5.2). The table loads it for a package whose workers have
 * a variant that declares the feature `input`, before the first start, so the host names `input`
 * at `initialize`; a page whose package asks nothing downloads none of it, nor the line.
 *
 * The request is served for the run that asks (`host.run.serve`): the peer holds one at a time per
 * run, checks the answer's size, and stops the run's clock while the reader types, for at most the
 * row's hold in all across the run (D145). Here, one line at a time per playground: a second run
 * that asks meanwhile is refused.
 *
 * The request is the snapshot's `asking` (`null` when none): the output, the run, the prompt,
 * whether the line takes the focus (the reader's own press started the run), whether the
 * playground's line is drawn, and whether the run's time limit runs while it waits (its hold is
 * spent). The cancelable event `playground-ask { output, prompt, run }` goes first: a page with an
 * interface of its own cancels it, no line is drawn, and it answers with `answer()`. Stop, a
 * restart, the end of the run and its timeout end the request.
 *
 * The reader's text is data for their own program: it goes to the worker as the answer, and
 * nowhere else; nothing stores or shares it. A run the reader did not press, on the site's remote
 * that they have not agreed to (an autorun's, D123), takes no line of theirs: its request is
 * answered with the end of input at once, with no event and no line, as a program run with nobody
 * at its terminal reads it. Their own Run asks to send, then runs it with the line.
 */
import { MAX_INPUT_TEXT_LENGTH, type InputResult, METHOD, validate } from "../../protocol/index.ts";
import { coreFeature } from "../model/core-port.ts";
import type { FeatureHost } from "../model/feature.ts";
import type { Asking, AskingKeys } from "../model/types.ts";

/** What `feature("input-live")` gives. */
export interface InputLiveApi {
  /**
   * Answers the request a run waits on: `{ text }`, a line without its line feed, or
   * `{ eof: true }`, the end of input. With `run`, only that run's request (`Run.id`). True if one
   * was waiting; false if none was, and nothing is sent. Another shape is a `TypeError`; a text
   * longer than `MAX_INPUT_TEXT_LENGTH` UTF-16 code units (JavaScript's `length`) a `RangeError`.
   */
  answer(answer: InputResult, run?: string): boolean;
}

/** `playground-ask`'s detail: the output and the run that ask, and what the program said. */
export interface AskDetail {
  readonly output: string;
  readonly prompt: string;
  readonly run: string;
}

declare module "../model/feature.ts" {
  interface FeatureApis {
    "input-live": InputLiveApi;
  }
}

declare module "../model/events.ts" {
  interface PlaygroundEvents {
    /**
     * A running program asks the reader for a line (D97). Cancelable: a listener that cancels it
     * draws its own interface, and answers with `feature("input-live").answer()`.
     */
    "playground-ask": AskDetail;
  }
}

/** How many outputs' spent holds are kept: those of a playground's runs that asked lately. */
const KEPT_RUNS = 8;

export const inputLive = coreFeature({
  name: "input-live",
  install: (host: FeatureHost): InputLiveApi => {
    const slice = host.slice<AskingKeys>({ asking: null });
    host.state("asking", () => slice.get().asking !== null);
    /** The request waiting now: one per playground. */
    let pending: { readonly run: string; settle(answer: InputResult): void } | undefined;
    /**
     * How long the requests of each output of a run have held its clock, in ms, by run and output:
     * the peer holds at most the row's `holdMs` in all for each output's produce, so the snapshot
     * can say when a request no longer holds it.
     */
    const held = new Map<string, number>();
    const hold = METHOD.input.limits.holdMs;

    host.run.serve(
      METHOD.input,
      ({ prompt = "" }, { signal, output, run, kind }) =>
        new Promise<InputResult>((resolve, reject) => {
          if (signal.aborted) return reject(signal.reason);
          // The state's `consent`: Run's worker is on the site's remote and the reader has not
          // agreed. A run they did not press is then an autorun's: it takes no line of theirs.
          const remote = host.model.snapshot.state.remote;
          if (kind !== "reader" && remote?.status === "consent" && !remote.check)
            return resolve({ eof: true });
          if (pending) return reject(new Error("another run of this playground is asking"));
          const since = performance.now();
          const key = JSON.stringify([run, output]);
          const spent = held.get(key) ?? 0;
          let timer: ReturnType<typeof setTimeout> | undefined;
          const end = () => {
            clearTimeout(timer);
            signal.removeEventListener("abort", stop);
            held.delete(key);
            held.set(key, Math.min(hold, spent + performance.now() - since));
            for (const old of held.keys()) if (held.size > KEPT_RUNS) held.delete(old);
            if (pending === here) {
              pending = undefined;
              slice.set({ asking: null });
            }
          };
          const stop = () => {
            end();
            reject(signal.reason);
          };
          const here = {
            run,
            settle(answer: InputResult) {
              end();
              resolve(answer);
            },
          };
          signal.addEventListener("abort", stop, { once: true });
          pending = here;
          const line = host.emit("playground-ask", { output, prompt, run }, { cancelable: true });
          // A listener may have answered at once.
          if (pending !== here) return;
          const asking: Asking = {
            output,
            run,
            prompt,
            focus: kind === "reader",
            line,
            timed: spent >= hold,
          };
          slice.set({ asking });
          if (spent < hold)
            timer = setTimeout(() => {
              if (pending === here) slice.set({ asking: { ...asking, timed: true } });
            }, hold - spent);
        }),
    );

    return {
      answer(answer, run) {
        const text =
          typeof answer === "object" && answer !== null && "text" in answer
            ? answer.text
            : undefined;
        if (typeof text === "string" && text.length > MAX_INPUT_TEXT_LENGTH)
          throw new RangeError(
            `answer: a text for the program is longer than ${MAX_INPUT_TEXT_LENGTH} characters`,
          );
        const given = validate(METHOD.input.result, answer);
        if (!given.ok) throw new TypeError("answer: expected { text: string } or { eof: true }");
        if (!pending || (run !== undefined && run !== pending.run)) return false;
        pending.settle("text" in given.value ? { text: given.value.text } : { eof: true });
        return true;
      },
    };
  },
});
