/**
 * The `marks` feature (docs/plan.md D117): ranges of the code a site marks (`mark`, the
 * "problem" colour) or links to what the reader points at (`link`, the "linked" colour), and the
 * range the pointer is over (`hovered`). They are drawn by the editor, kept in the snapshot, and
 * announced as `playground-link` events, so a view and the page's own script follow one another.
 * The facade loads it with every playground: a call made before it is in is held until it is.
 */
import type { CodeRange, Position, RangeInput } from "../../protocol/index.ts";
import { resolveRange, toCodeRange, toDocumentRange } from "../code-range.ts";
import { builtin } from "../model/internals.ts";
import type { MarksKeys } from "../model/types.ts";

/** What `loadFeature("marks")` gives, and the facade's `mark()` and `link()` call. */
export interface MarksApi {
  /** Marks `ranges` (none clears them); `scroll` brings the first into view. */
  mark(ranges: readonly RangeInput[] | null, options?: { scroll?: boolean }): void;
  /** The ranges the site links to what the reader points at. */
  link(ranges: readonly RangeInput[] | null, options?: { scroll?: boolean }): void;
}

declare module "../model/feature.ts" {
  interface FeatureApis {
    marks: MarksApi;
  }
}

export const marks = /* @__PURE__ */ builtin<MarksApi>("marks", (host) => {
  const core = host.core;
  const model = host.model;
  const slice = host.slice<MarksKeys>({ marked: [], linked: [], hovered: undefined });

  const announce = (ranges: readonly CodeRange[], origin: "mark" | "hover") =>
    model.dispatchEvent(
      new CustomEvent("playground-link", {
        detail: { ranges: ranges.length > 0 ? [...ranges] : null, origin },
      }),
    );

  // The editor shows what was marked before it existed, and tells where the pointer is.
  core.engine({
    editor(editor) {
      const { marked } = slice.get();
      if (editor && marked.length > 0)
        editor.mark(marked.map((r) => toDocumentRange(r, core.layout())));
    },
    hover(position: Position | null) {
      slice.set({
        hovered: position
          ? toCodeRange({ start: position, end: position }, core.layout())
          : undefined,
      });
    },
  });

  return {
    mark(ranges, options = {}) {
      const layout = core.layout();
      const marked = (ranges ?? []).map((r) => resolveRange(r, layout));
      core.editor()?.mark(
        marked.map((r) => toDocumentRange(r, layout)),
        options.scroll ?? false,
      );
      slice.set({ marked });
      announce(marked, "mark");
    },
    link(ranges, options = {}) {
      const layout = core.layout();
      const linked = (ranges ?? []).map((r) => resolveRange(r, layout));
      core.editor()?.link(
        linked.map((r) => toDocumentRange(r, layout)),
        options.scroll ?? false,
      );
      slice.set({ linked });
      announce(linked, "hover");
    },
  };
});
