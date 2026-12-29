// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * What each part of the playground's view draws from the model (docs/plan.md D140): one pick per
 * part, a plain function of the snapshot that `watch()` compares by content. A part draws again
 * only when its slice changed, so typing redraws neither the toolbar, the tabs nor the output.
 * No DOM: the picks are tested on their own (`watch.test.ts`).
 */
import { type ControlSnapshot, controlSnapshot, type ViewFacts } from "../core/controls/index.ts";
import type { PlaygroundModel, PlaygroundSnapshot } from "../core/facade.ts";
import type { FixedPart, LanguageInfo } from "../core/model/types.ts";
import type { Token } from "../core/highlight.ts";
import type { Prefix } from "../data/prefix.ts";
import { type StepItem, type Titled, type Trace, TRACE_KIND } from "../protocol/index.ts";

/**
 * What the built-in controls read of a control's snapshot, which is the model's whole: typing changes
 * other keys of it. A test holds the list to what they read.
 */
export const CONTROL_READS = [
  "state",
  "outputs",
  "progress",
  "usesError",
  "language",
  "pinned",
  "steps",
  "capabilities",
  "disable",
  "session",
  "share",
  "canUndoReset",
  "history",
  "editorRung",
  "hints",
  "tests",
  "readOnly",
  "keymap",
  "wrap",
  "examples",
  "output",
  "shown",
  "title",
  "acknowledged",
  "notice",
  "expanded",
] as const satisfies readonly (keyof ControlSnapshot)[];

/**
 * The toolbar: the package's name, the cells it uses, the fallback note, what its built-in controls
 * read, and what the site's say now (`site`), which may read any key.
 */
export const toolbarSlice =
  (pg: PlaygroundModel, facts: () => ViewFacts, site: () => readonly unknown[] = () => []) =>
  (s: PlaygroundSnapshot) => {
    const read = controlSnapshot(pg, facts());
    return {
      name: s.language?.name ?? "",
      examples: s.language?.examples,
      uses: s.uses,
      fallback: s.state.fallback,
      runtime: s.state.runtime,
      controls: CONTROL_READS.map((key) => read[key]),
      site: site(),
    };
  };

/** The code before the reader's that is folded: the setup, and the prelude unless it is shown (D197, D242). */
export const foldedCode = (s: PlaygroundSnapshot): Pick<Prefix, "setup" | "prelude"> => ({
  ...(s.setup ? { setup: s.setup } : {}),
  ...(s.prelude && !s.fixed.prelude ? { prelude: s.prelude } : {}),
});

/** The rungs that draw no CodeMirror: what it draws around the code is the view's there. */
export const drawnByView = (s: PlaygroundSnapshot): boolean =>
  s.editorRung === "none" || s.editorRung === "plain";

/**
 * Whether the code's own box keeps the line that unfolds code, in CodeMirror's place: for the cells before
 * it, or a setup or a prelude. On the other rungs the region `hidden-code` has a line of its own, and none
 * for those cells.
 */
const folds = (s: PlaygroundSnapshot, cells: boolean): boolean =>
  !drawnByView(s) && (cells || Object.keys(foldedCode(s)).length > 0);

/** What the code's part draws before the editor is there. */
export interface CodeSlice {
  readonly code: string;
  readonly tokens: readonly Token[];
  /**
   * Its box keeps room for the line that unfolds the code before it: a cell that builds on others, or a
   * setup or a prelude that will fold (D92, D242). Under a prelude that is shown that room is above the prelude's.
   */
  readonly reserve: boolean;
  /** How many files beside the code the editor that follows will name above it, a line each (D96). */
  readonly files: number;
  /**
   * Long lines wrap, as the editor that follows wraps them: the `none` and `plain` rungs do, and
   * CodeMirror (`basic`, `full`) if the site asks (`wrap`, D170), else it scrolls them; so the box
   * keeps its height when it arrives (D106).
   */
  readonly wrap: boolean;
  /** They stand beside the place of CodeMirror's line numbers, where it follows (D170, D230). */
  readonly numbered: boolean;
  /** That place is none: `disable` names the line numbers. */
  readonly gutterless: boolean;
  /** An editor follows, on every rung but `none`: with a coarse pointer the code has its size. */
  readonly edited: boolean;
  /** Where it scrolls: the name the page gives the editor, and the language's, for its tab stop. */
  readonly label: string | undefined;
  readonly language: string | undefined;
}

/**
 * The code before the editor is there: the code, its colouring (the page's while it holds, else
 * the highlighter's, which loads at the first read, D112), whether the line that unfolds hidden code will
 * stand above it and whether its lines wrap. Nothing once the editor is drawn.
 */
export const codeSlice =
  (
    pg: PlaygroundModel,
    coloured: () => { code: string; tokens: readonly Token[] } | undefined,
    /** The files that the page wrote with its code, before the feature has read them. */
    written: () => number,
  ): ((s: PlaygroundSnapshot) => CodeSlice | undefined) =>
  (s) => {
    if (s.state.editorReady) return undefined;
    const kept = coloured();
    const field = drawnByView(s);
    const wrap = field || s.wrap;
    return {
      code: s.code,
      tokens:
        kept?.code === s.code && !s.disable.includes("syntax-highlighting")
          ? kept.tokens
          : pg.tokens(),
      reserve: !s.fixed.prelude && folds(s, pg.dependsOn.length > 0),
      files: field ? 0 : (s.files?.length ?? written()),
      wrap,
      numbered: !field,
      gutterless: s.disable.includes("line-numbers"),
      edited: s.editorRung !== "none",
      label: wrap ? undefined : pg.label,
      language: wrap ? undefined : s.language?.name,
    };
  };

/**
 * The parts the page fixes beside the code, drawn by the view (D197): the same flags as the code's.
 */
export interface FixedSlice {
  readonly prelude: FixedPart | undefined;
  readonly after: FixedPart | undefined;
  /** The prelude keeps room for the line that unfolds the code before it (`CodeSlice.reserve`). */
  readonly reserve: boolean;
  readonly wrap: boolean;
  readonly numbered: boolean;
  readonly gutterless: boolean;
  readonly edited: boolean;
}

/**
 * The fixed parts as the view draws them: on `none` and `plain` always, and on the CodeMirror rungs
 * until the editor is there, which draws them itself (D197). Nothing without a part shown.
 */
export const fixedSlice =
  (cells: () => boolean) =>
  (s: PlaygroundSnapshot): FixedSlice | undefined => {
    const { prelude, after } = s.fixed;
    if (!prelude && !after) return undefined;
    const field = drawnByView(s);
    if (!field && s.state.editorReady) return undefined;
    const wrap = field || s.wrap;
    return {
      prelude,
      after,
      reserve: folds(s, cells()),
      wrap,
      numbered: !field,
      gutterless: s.disable.includes("line-numbers"),
      edited: s.editorRung !== "none",
    };
  };

/** An output, as the tabs need it. */
type Tabbed = Titled["outputs"][number] & { readonly tests?: true | undefined };

/**
 * What the package declares that a tab may show (D174): its outputs, their parts and its groups;
 * `undefined` until the package is loaded.
 */
export const tabsSlice = (
  s: PlaygroundSnapshot,
): (Pick<LanguageInfo, "groups"> & { outputs: Tabbed[]; tested: boolean }) | undefined =>
  s.language && {
    outputs: s.language.outputs.map(({ id, title, parts, tests }) => ({ id, title, parts, tests })),
    groups: s.language.groups,
    // Without tests the outputs that answer them have nothing to show (D193).
    tested: s.tests !== undefined,
  };

/**
 * The live region, the indicator and the lines below the code: the state, the package, why its
 * cells cannot be joined, how each output ended and the step of each running one.
 */
export const statusSlice = (s: PlaygroundSnapshot) => ({
  language: s.language,
  state: s.state,
  usesError: s.usesError,
  outputs: Object.fromEntries(
    Object.entries(s.outputs).map(([id, o]) => [id, { status: o.status, error: o.error }]),
  ),
  progress: s.progress,
  waiting: s.asking?.line === true,
  checks: s.checks,
  canUndoReset: s.canUndoReset,
});

/** Whether an item has areas, or one in the steps of a run (D268). */
const hasAreas = ({ areas, kind, data }: StepItem): boolean =>
  areas !== undefined ||
  (kind === TRACE_KIND && (data as Trace).steps.some(({ items }) => items.some(hasAreas)));

/**
 * The pane of these outputs: their snapshots and steps, the state (stale, the remote's question),
 * the line a program asks for, what this browser lacks, where the code starts, and the marks the items show.
 * Where the cursor is, only for areas: else each move of it would draw the items again.
 */
export const paneSlice = (outputs: readonly string[]) => (s: PlaygroundSnapshot) => ({
  outputs: outputs.map((id) => s.outputs[id]),
  state: s.state,
  asking: s.asking,
  language: s.language,
  provenance: s.provenance,
  degraded: s.degraded,
  setup: s.setup,
  prelude: s.prelude,
  marked: s.marked,
  linked: s.linked,
  hovered: s.hovered,
  pointed: outputs.some((id) => s.outputs[id]?.items.some(hasAreas)) ? s.pointed : undefined,
  bands: s.bands,
});
