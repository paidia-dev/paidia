/**
 * The `steps` feature (docs/plan.md D95, D117): a worker that checks the document in steps of its
 * own (a sentence, a tactic) moves the checked text when asked, says what it is still checking,
 * hears which lines the reader sees, and gives the detail of a tag in its items. All of it through
 * the feature's host, as a site's feature would.
 *
 * - **Stepping.** `step("next" | "previous" | place)` asks the worker (`playground/step`) to move
 *   the end of the checked text; `snapshot.checked` is the reader's code before it, never past
 *   the first place the code changed since the step was asked. A step checks the document, so
 *   the kernel admits it as a check: a foreign document steps only after the reader's own press
 *   (`by`, D115). The worker is told the document first (`CorePort.sync`), so it steps the text
 *   the reader sees. A newer step supersedes one still waiting, which then moves nothing. Any change of the code before the step position moves it back to where the change
 *   starts, as a prover retracts to an edit; `leave()` ends stepping.
 * - **Checking.** The worker's `playground/checking` (the host feature `checking`, at most 30 a
 *   second, the newest kept by the kernel) is `snapshot.checking`: the ranges of the reader's code
 *   not checked yet. What lies in hidden text is not the reader's to see; ranges for another
 *   version of the document than the one the worker last heard are dropped; a restarted worker
 *   starts with none.
 * - **The lines in view.** `viewRange(range)` tells the worker the lines the reader sees,
 *   `VIEW_DELAY` ms after the last call, so a scroll that has not come to rest says nothing.
 * - **A tag's detail.** `inspect(output, item, tag)` asks `playground/inspect` (five seconds,
 *   cancellable) and gives the worker's Markdown as text and as HTML made safe, as a hover's: words
 *   only for a foreign package or a foreign document, and text alone where the site's `markup`
 *   switch says so (D122).
 *
 * The table loads it, before the first start (so the host names `checking` at `initialize`), for a
 * package whose workers declare `steps`, `checking` or `inspect`, in a variant or for the remote
 * (`declaredFeatures`); a page
 * whose package declares none downloads none of it. Its parts draw it in the editor
 * (`editor/stepper.ts`) and over the lines of `plain` and `none` (`editor/stepper-lines.ts`); the
 * controls and the item views call its API (D95). While the reader steps, what follows the cursor
 * (the `follow` feature) is produced at the step position instead.
 */
import type { By } from "../../kernel/index.ts";
import type { CodeRange, RangeInput } from "../../data/snapshot.ts";
import { METHOD, type Position, type Range } from "../../protocol/index.ts";
import { offsetAt } from "../../protocol/text.ts";
import {
  codeRangeOf,
  type DocumentLayout,
  layoutOf,
  resolveRange,
  toCodeRange,
  toDocumentRange,
} from "../code-range.ts";
import { toCodeRanges } from "../code-ranges.ts";
import { type CorePort, coreFeature } from "../model/core-port.ts";
import type { FeatureHost } from "../model/feature.ts";
import type { StepsKeys } from "../model/types.ts";
import type { FollowApi } from "./follow.ts";
import { render } from "../queries/markup.ts";

/** The stepper: the editor's part on `basic` and `full`, and the lines' on `plain` and `none`. */
const STEPPER = { load: () => import("../editor/stepper.ts") };
const LINES = { load: () => import("../editor/stepper-lines.ts") };

/** Where a step goes: one on or back, or to a place of the reader's code (an offset, or a position). */
export type StepTo = "next" | "previous" | number | Position;

/** A tag's detail (D95): the worker's words as text and as HTML made safe, and where the tag stands. */
export interface Inspected {
  /** The words as plain text, without code fences. */
  readonly text: string;
  /** The same as HTML, made safe. */
  readonly html: string;
  /** The place in the reader's code the tag stands for ("Go to definition"), if the worker said. */
  readonly definition?: CodeRange;
}

/** What `feature("steps")` gives. */
export interface StepsApi {
  /**
   * Moves the checked text and resolves once the worker answered. `by` is the press that asks
   * (default the site's call); a foreign document steps only after the reader's own press. A newer
   * step supersedes this one, which then settles without moving anything. Rejects as the request
   * does: a worker that does not name `steps`, a refusal of the kernel's admission, a timeout.
   */
  step(to: StepTo, options?: { readonly by?: By }): Promise<void>;
  /** Ends stepping: nothing is shown as checked, and a step still waiting moves nothing. */
  leave(): void;
  /**
   * The detail of tag `tag` of item `item` of output `output`; null when the worker has nothing to
   * say. Rejects with an `AbortError` on `signal` and with `timeout` after five seconds.
   */
  inspect(
    output: string,
    item: string,
    tag: string,
    options?: { readonly signal?: AbortSignal },
  ): Promise<Inspected | null>;
  /** The lines of the reader's code in view, told to the worker once calls rest for `VIEW_DELAY` ms. */
  viewRange(range: RangeInput): void;
}

declare module "../model/feature.ts" {
  interface FeatureApis {
    steps: StepsApi;
  }
}

/** How long the view rests before the worker is told the lines in it, in ms. */
export const VIEW_DELAY = 200;

/** Whether position `a` comes after `b`. */
const after = (a: Position, b: Position) =>
  a.line > b.line || (a.line === b.line && a.character > b.character);

/** Where the reader's code ends, as a position of the document. */
const codeEnd = (layout: DocumentLayout): Position =>
  toDocumentRange(codeRangeOf(layout.code, layout.code.length, layout.code.length), layout).end;

/** The first offset where two texts differ; the shorter one's length if one starts the other. */
function firstDifference(a: string, b: string): number {
  const end = Math.min(a.length, b.length);
  let i = 0;
  while (i < end && a.charCodeAt(i) === b.charCodeAt(i)) i++;
  return i;
}

export const steps = coreFeature({
  name: "steps",
  install: (host: FeatureHost, core: CorePort): StepsApi => {
    const model = host.model;
    const slice = host.slice<Required<StepsKeys>>({ checked: undefined, checking: [] });
    /** The end of the checked text, an offset in the reader's code; none while nobody steps. */
    let at: number | undefined;
    /** The step that waits for its answer. */
    let asking: AbortController | undefined;
    /** The code as this feature last saw it, to find where an edit starts. */
    let seen = model.code;
    let viewTimer: ReturnType<typeof setTimeout> | undefined;

    /** What follows the cursor stands at the step position while the reader steps (`follow`). */
    let follow: Promise<FollowApi> | undefined;
    const followAt = (offset: number | undefined) => {
      if (!model.outputs.some((o) => o.follow === "cursor")) return;
      follow ??= model.feature("follow");
      follow.then((f) => (offset === undefined ? f.release() : f.hold(offset))).catch(() => {});
    };

    const show = (offset: number | undefined) => {
      const was = at;
      at = offset === undefined ? undefined : Math.min(offset, model.code.length);
      slice.set({ checked: at === undefined ? undefined : codeRangeOf(model.code, 0, at) });
      if (at !== was) followAt(at);
    };

    /** A place of the reader's code as a position of the document. */
    const documentPosition = (layout: DocumentLayout, offset: number): Position =>
      toDocumentRange(codeRangeOf(layout.code, offset, offset), layout).start;

    const leave = () => {
      asking?.abort(new DOMException("superseded", "AbortError"));
      asking = undefined;
      if (at !== undefined) show(undefined);
    };

    async function step(to: StepTo, options: { readonly by?: By } = {}): Promise<void> {
      asking?.abort(new DOMException("superseded", "AbortError"));
      const controller = new AbortController();
      asking = controller;
      const by = options.by ?? "host";
      // The engine started, and the worker told the document as the press admits it, so that the
      // step is on the text the worker holds: with no session and no run before it too (D95).
      await model.activate({ by });
      if (controller.signal.aborted) return;
      // The code and layout the step is asked on, taken in the turn the sync takes the text it
      // tells: the answer is a place in that document, and an edit while the sync waits is not
      // the worker's.
      const layout = layoutOf(host);
      const asked = layout.code;
      await core.sync(by);
      if (controller.signal.aborted) return;
      const place =
        typeof to === "number"
          ? documentPosition(layout, to)
          : typeof to === "object"
            ? documentPosition(layout, offsetAt(layout.code, to))
            : to;
      let answered: Position;
      try {
        ({ position: answered } = await host.engine.call(
          METHOD.step,
          { ...(at === undefined ? {} : { from: documentPosition(layout, at) }), to: place },
          { by, signal: controller.signal },
        ));
      } catch (error) {
        if (controller.signal.aborted) return;
        throw error;
      }
      if (controller.signal.aborted) return;
      asking = undefined;
      // A place before the reader's code (setup, prelude, a cell before it) checks none of it, and
      // no text that changed since the step was asked counts as checked.
      const where = toCodeRange({ start: answered, end: answered }, layout);
      show(Math.min(where.part ? 0 : where.to, firstDifference(asked, model.code)));
    }

    // What the worker still checks, in the reader's code: hidden text is not the reader's to see.
    // Ranges in a version the worker no longer holds, or not yet told, are of other text: dropped.
    host.engine.on(METHOD.checking, ({ textDocument, ranges }) => {
      if (textDocument.version !== undefined && textDocument.version !== core.told()) return;
      const layout = layoutOf(host);
      const end = codeEnd(layout);
      const checking = toCodeRanges(
        ranges.filter((r: Range) => !after(r.start, end)),
        layout,
      ).filter((r) => r.part === undefined);
      slice.set({ checking });
    });
    // A worker that starts again has checked nothing yet, and says so itself.
    host.engine.onReady(() => {
      if (slice.get().checking.length > 0) slice.set({ checking: [] });
    });

    // A change before the step position moves it back to where the change starts.
    host.document.onCode((change) => {
      const before = seen;
      seen = change.code;
      if (at !== undefined) show(Math.min(at, firstDifference(before, change.code)));
    });

    const viewRange = (range: RangeInput) => {
      const doc = toDocumentRange(resolveRange(range, layoutOf(host)), layoutOf(host));
      clearTimeout(viewTimer);
      viewTimer = setTimeout(() => host.engine.tell(METHOD.viewRange, { range: doc }), VIEW_DELAY);
    };

    async function inspect(
      output: string,
      item: string,
      tag: string,
      options: { readonly signal?: AbortSignal } = {},
    ): Promise<Inspected | null> {
      // The layout the question was asked on, which the definition counts in, as a hover's range.
      const layout = layoutOf(host);
      // The item is as foreign as the run that gave it, whatever the document is now.
      const given = model.output(output).foreign === true;
      const answer = await host.engine.call(
        METHOD.inspect,
        { output, item, tag },
        options.signal ? { signal: options.signal } : {},
      );
      if (answer.contents === "") return null;
      // A foreign package's words, or words about foreign code, are text (D115).
      const foreign =
        given ||
        host.document.composed().provenance === "foreign" ||
        model.language?.foreign === true;
      const { text, html } = await render([{ kind: "markdown", value: answer.contents }], foreign);
      if (text === "") return null;
      return {
        text,
        html,
        ...(answer.definition ? { definition: toCodeRange(answer.definition, layout) } : {}),
      };
    }

    host.onDispose(() => {
      clearTimeout(viewTimer);
      asking?.abort();
    });
    const api = { step, leave, inspect, viewRange };
    host.editor.part({
      codemirror: { load: () => STEPPER.load().then((m) => m.stepperPart(host, api)) },
      lines: { load: () => LINES.load().then((m) => m.stepperLines(host)) },
    });
    return api;
  },
});
