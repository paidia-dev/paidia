// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * What each part of the playground's view draws from the model (docs/plan.md D140): one pick per
 * part, a plain function of the snapshot that `watch()` compares by content. A part draws again
 * only when its slice changed, so typing redraws neither the toolbar, the tabs nor the output.
 * No DOM: the picks are tested on their own (`watch.test.ts`).
 */
import { controlSnapshot, type ViewFacts } from "../core/controls/index.ts";
import type { Playground, PlaygroundSnapshot } from "../core/facade.ts";
import type { Token } from "../core/highlight.ts";

/** The toolbar: the package's name, the cells it uses, the fallback note, and what its controls read. */
export const toolbarSlice =
  (pg: Playground, facts: () => ViewFacts) => (s: PlaygroundSnapshot) => ({
    name: s.language?.name ?? "",
    uses: s.uses,
    fallback: s.state.variant?.fallback,
    controls: controlSnapshot(pg, facts()),
  });

/** What the code's part draws before the editor is there. */
export interface CodeSlice {
  readonly code: string;
  readonly tokens: readonly Token[];
  /** The cell builds on others: its box keeps room for their lines (D92). */
  readonly reserve: boolean;
  /**
   * Long lines wrap, as the editor that follows wraps them: the `none` and `plain` rungs do, and
   * CodeMirror (`basic`, `full`) scrolls them, so the box keeps its height when it arrives (D106).
   */
  readonly wrap: boolean;
  /** Where it scrolls: the name the page gives the editor, and the language's, for its tab stop. */
  readonly label: string | undefined;
  readonly language: string | undefined;
}

/**
 * The code before the editor is there: the code, its colouring (the page's while it holds, else
 * the highlighter's, which loads at the first read, D112), whether the cell builds on others and
 * whether its lines wrap. Nothing once the editor is drawn.
 */
export const codeSlice =
  (
    pg: Playground,
    coloured: () => { code: string; tokens: readonly Token[] } | undefined,
  ): ((s: PlaygroundSnapshot) => CodeSlice | undefined) =>
  (s) => {
    if (s.state.editor !== "none") return undefined;
    const kept = coloured();
    const wrap = s.editorRung === "none" || s.editorRung === "plain";
    return {
      code: s.code,
      tokens: kept !== undefined && kept.code === s.code ? kept.tokens : pg.tokens(),
      reserve: pg.dependsOn.length > 0,
      wrap,
      label: wrap ? undefined : pg.label,
      language: wrap ? undefined : s.language?.name,
    };
  };

/** The outputs the tabs name, in the package's order; `undefined` until the package is loaded. */
export const tabsSlice = (
  s: PlaygroundSnapshot,
): readonly { id: string; title: string }[] | undefined =>
  s.language?.outputs.map((o) => ({ id: o.id, title: o.title }));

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
});

/**
 * One output's pane: its snapshot and step, the state (stale, the remote's question), what this
 * browser lacks, where the code starts, and the marks its items show.
 */
export const paneSlice = (output: string) => (s: PlaygroundSnapshot) => ({
  output: s.outputs[output],
  state: s.state,
  language: s.language,
  provenance: s.provenance,
  degraded: s.degraded,
  setup: s.setup,
  prelude: s.prelude,
  marked: s.marked,
  linked: s.linked,
  hovered: s.hovered,
  bands: s.bands,
});
