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
 *   the reader sees. "next" after a "next" that still waits follows it, and so does "previous" after a
 *   "previous": three quick presses are three steps. A press does not follow a step that the site asked for, nor
 *   the site's a press. Any other step supersedes those still waiting, which then
 *   move nothing. Any change of the code before the step position moves it back to where the change starts, as a
 *   prover retracts to an edit; `leave()` ends stepping.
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
import {
  readSource,
  type StatesFile,
  snapshotsAt,
  stepIndex,
  validateStates,
} from "../../data/states.ts";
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
import { byOf } from "../given.ts";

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
   * (default the site's call); a foreign document steps only after the reader's own press. "next" while a
   * "next" waits follows it, unless that one moves nothing or the code changes, and so with "previous": a press after
   * a press, and a call of the site's after another. Any other step supersedes those that wait, which then settle without moving anything. Rejects as the request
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

/**
 * The states file at `src`, checked; none when it cannot be had. The request is for the page's own
 * origin alone (`same-origin`: the browser refuses another, and a redirect to one), with the
 * credentials the page's own files come with, as a site behind a login needs. It is read as data:
 * nothing in it is run or drawn but through the item views.
 */
async function statesAt(src: string): Promise<StatesFile | undefined> {
  const response = await fetch(src, { mode: "same-origin" });
  return response.ok ? validateStates(await response.json()) : undefined;
}

/**
 * Whether a refusal to start the engine means that none can answer: no variant runs here, or the
 * engine did not start. A refusal that waits for the reader (`foreign-code`, `remote-consent`) and a
 * step that was superseded are not.
 */
export const noEngineAnswers = (code: string, engine: string): boolean =>
  code === "no-variant" || engine === "failed";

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
    /** The steps that wait for an answer: one, or several the same way, of which each follows the one before it. */
    interface Row {
      readonly to: StepTo;
      /** Whether the site asked for them, and no press. */
      readonly site: boolean;
      readonly stop: AbortController;
      /** Whether the last of them moved the checked text, and the code is still as it was. */
      last: Promise<boolean>;
    }
    let row: Row | undefined;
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

    /**
     * What the file seeded is no run: the outputs that follow the cursor are not live, and the
     * follower leaves them alone. The first step the engine answers after it runs them again.
     */
    let seeded = false;

    /**
     * A page whose proof has published states, and no engine to check an edited text: the goals on
     * show are the published text's, and say so in the words a failed run has. Only where no engine
     * can answer: no variant runs here (the words of "cannot run here"), or the engine did not start.
     * A refusal that waits for the reader (`foreign-code`, `remote-consent`) is no failure.
     */
    const cannotCheck = (error: unknown) => {
      if (!core.published()) return;
      const { code = "engine", message = "" } = (error ?? {}) as {
        code?: string;
        message?: string;
      };
      const language = model.language?.id;
      if (language === undefined) return;
      if (!noEngineAnswers(code, model.snapshot.state.engine)) return;
      for (const o of model.outputs) {
        if (o.follow !== "cursor") continue;
        const shown = model.output(o.id);
        core.seedAt([
          {
            snapshot: 1,
            output: o.id,
            language,
            items: [...shown.items],
            status: "failed",
            error: { code, message },
            ...(shown.documentHash === undefined ? {} : { documentHash: shown.documentHash }),
          },
        ]);
      }
    };

    /** `follows`: what follows the cursor is produced at the new place (by the engine). */
    const show = (offset: number | undefined, follows = true) => {
      const was = at;
      at = offset === undefined ? undefined : Math.min(offset, model.code.length);
      slice.set({ checked: at === undefined ? undefined : codeRangeOf(model.code, 0, at) });
      if (at !== was && follows) followAt(at);
    };

    /**
     * Whether the code is the page's own, as text, and the file belongs to the document composed of
     * it. Whoever wrote the text, and wherever it came from, equal text has the states' proof; a text
     * that only has the same hash has not (the hash says which text a file is of, and decides
     * nothing about a stranger's).
     */
    const ownText = (source: { documentHash: string }): boolean =>
      model.code === core.published()?.code &&
      source.documentHash === host.document.composed().hash;

    /** The states a build published, fetched once; never for text other than the one they are of. */
    let fetched: { src: string; file: Promise<StatesFile | undefined> } | undefined;
    const published = (): Promise<StatesFile | undefined> => {
      const source = readSource(core.published()?.source);
      if (!source || !ownText(source)) return Promise.resolve(undefined);
      if (fetched?.src !== source.src) {
        const file = statesAt(source.src).then(
          (loaded) => (loaded?.documentHash === source.documentHash ? loaded : undefined),
          () => undefined,
        );
        fetched = { src: source.src, file };
        // A file that did not come is asked for again at the next step.
        void file.then((loaded) => {
          if (loaded === undefined && fetched?.file === file) fetched = undefined;
        });
      }
      return (fetched as { file: Promise<StatesFile | undefined> }).file;
    };

    /** A place of the reader's code as a position of the document. */
    const documentPosition = (layout: DocumentLayout, offset: number): Position =>
      toDocumentRange(codeRangeOf(layout.code, offset, offset), layout).start;

    const supersede = () => {
      row?.stop.abort(new DOMException("superseded", "AbortError"));
      row = undefined;
    };
    const leave = () => {
      supersede();
      if (at !== undefined) show(undefined);
    };

    async function step(to: StepTo, options?: { readonly by?: By }): Promise<void> {
      const by = byOf("step", options);
      const site = by === "site";
      // The reader does not wait for what the site asked.
      const follows = typeof to === "string" && row?.to === to && row.site === site;
      const before = follows ? row : undefined;
      if (!before) supersede();
      const stop = before?.stop ?? new AbortController();
      const last = before
        ? before.last.then(
            (moved) => moved && !stop.signal.aborted && take(to, by, stop.signal),
            () => false,
          )
        : take(to, by, stop.signal);
      const mine = before ?? { to, site, stop, last };
      mine.last = last;
      row = mine;
      try {
        await last;
      } finally {
        if (row === mine && mine.last === last) row = undefined;
      }
    }

    /** Takes one step, and says whether another may follow it (`Row.last`). */
    async function take(to: StepTo, by: By, signal: AbortSignal): Promise<boolean> {
      const [was, code] = [at, model.code];
      const moved = () => at !== was && model.code === code;
      // The code is as the build published it: the step is answered from its states, and nothing
      // starts (D199). After an edit the engine answers, as for any text.
      const states = core.published() ? await published() : undefined;
      if (signal.aborted) return false;
      if (states && ownText(states)) {
        const target =
          typeof to === "object" ? offsetAt(model.code, to) : (to as "next" | "previous" | number);
        const i = stepIndex(states, at, target);
        if (i === undefined) return false;
        show(states.steps[i]?.at, false);
        seeded = true;
        // As a step shows them: no result of the whole text, which a Reset would bring back (D229).
        core.seedAt(snapshotsAt(states, i));
        return moved();
      }
      // The engine started, and the worker told the document as the press admits it, so that the
      // step is on the text the worker holds: with no session and no run before it too (D95).
      let goes: boolean;
      try {
        goes = await core.activateFor(METHOD.step.role, by, (by) => step(to, { by }));
      } catch (error) {
        if (!signal.aborted) cannotCheck(error);
        throw error;
      }
      // The press was held back, and the reader is asked for the site's remote: the question's button does this step.
      if (signal.aborted || !goes) return false;
      // The code and layout the step is asked on, taken in the turn the sync takes the text it
      // tells: the answer is a place in that document, and an edit while the sync waits is not
      // the worker's.
      const layout = layoutOf(host);
      const asked = layout.code;
      await core.sync(by);
      if (signal.aborted) return false;
      const place =
        typeof to === "number"
          ? documentPosition(layout, to)
          : typeof to === "object"
            ? documentPosition(layout, offsetAt(layout.code, to))
            : to;
      // The first step begins at the reader's code: behind a hidden setup, a prelude or the cells before it.
      const from = documentPosition(layout, at ?? 0);
      const begun = at !== undefined || from.line > 0 || from.character > 0;
      let answered: Position;
      try {
        ({ position: answered } = await host.engine.call(
          METHOD.step,
          { ...(begun ? { from } : {}), to: place },
          { by, signal },
        ));
      } catch (error) {
        if (signal.aborted) return false;
        throw error;
      }
      if (signal.aborted) return false;
      // A place before the reader's code (setup, prelude, a cell before it) checks none of it, and
      // no text that changed since the step was asked counts as checked.
      const where = toCodeRange({ start: answered, end: answered }, layout);
      show(Math.min(where.part ? 0 : where.to, firstDifference(asked, model.code)));
      if (seeded && at !== undefined) {
        seeded = false;
        for (const o of model.outputs) {
          if (o.follow !== "cursor" || core.ran(o.id)) continue;
          // The press was a step and no Run (D249).
          void model.run(o.id, { range: { from: at, to: at }, by: core.shows(by) }).catch(() => {});
        }
      }
      return moved();
    }

    // What the worker still checks, in the reader's code: hidden text is not the reader's to see.
    // Ranges in a version the worker no longer holds, or not yet told, are of other text: dropped.
    host.engine.on(METHOD.checking, ({ textDocument, ranges }) => {
      if (textDocument.version !== undefined && textDocument.version !== host.document.told())
        return;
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
      row?.stop.abort();
    });
    const api = { step, leave, inspect, viewRange };
    host.editor.part({
      codemirror: { load: () => STEPPER.load().then((m) => m.stepperPart(host, api)) },
      lines: { load: () => LINES.load().then((m) => m.stepperLines(host)) },
    });
    return api;
  },
});
