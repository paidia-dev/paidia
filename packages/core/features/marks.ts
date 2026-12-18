/**
 * The `marks` feature (docs/plan.md D39, D52, D90, D117): ranges of the code a site marks
 * (`mark`, the "problem" colour) or links to what the reader points at (`link`, the "linked"
 * colour), the range the pointer is over (`hovered`), the page's `markers` (lines and words, `ins`
 * and `del`, labels), the deleted lines of a `diff` fence and the bands. They are drawn by the
 * feature's part of every editor on the `basic` and `full` rungs (`marks.editor.ts`, D138), kept
 * in the snapshot, and announced as `playground-link` events, so a view and the
 * page's own script follow one another.
 *
 * The facade loads it when a playground declares `markers`, `bands` or deleted lines, and at the
 * first read of what is marked, linked or hovered; a call made before it is in is held until it is.
 */
import { type Marker, parseFence } from "../../data/fence.ts";
import type { CodeRange, RangeInput } from "../../data/snapshot.ts";
import type { Item, Range } from "../../protocol/index.ts";
import { layoutOf, resolveRange, toCodeRange, toDocumentRange } from "../code-range.ts";
import type { EditorDecorations } from "../editor.ts";
import { coreFeature } from "../model/core-port.ts";
import type { FeatureHost } from "../model/feature.ts";
import type { Band, MarksKeys, PlaygroundOptions } from "../model/types.ts";
import type { MarksDrawer, MarksSide } from "./marks.editor.ts";

/** What `feature("marks")` gives, and the facade's `mark()` and `link()` call. */
export interface MarksApi {
  /** Marks `ranges` (none clears them); `scroll` brings the first into view. */
  mark(ranges: readonly RangeInput[] | null, options?: { scroll?: boolean }): void;
  /** The ranges the site links to what the reader points at. */
  link(ranges: readonly RangeInput[] | null, options?: { scroll?: boolean }): void;
  /** Reads the playground's `markers`, `bands` and deleted lines again, after `update()` changed them. */
  configure(): void;
}

declare module "../model/feature.ts" {
  interface FeatureApis {
    marks: MarksApi;
  }
}

/** The feature's part of the editor: a chunk of its own, loaded with an editor on the `basic` or `full` rung. */
const PART = { load: () => import("./marks.editor.ts").then((m) => m.marksPart) };

/** How many colours bands cycle through (`--pg-band-1` to `-8`). */
export const BAND_COLOURS = 8;

/** The source ranges an item's parts map to: its own, a code item's mappings, the nodes of a tree or a graph. */
export function sourceRanges(item: Item): Range[] {
  const found: Range[] = [];
  if (item.source) found.push(item.source);
  const data = item.data as Record<string, unknown> | undefined;
  if (item.kind.endsWith("code+json") && Array.isArray(data?.["mappings"]))
    for (const m of data["mappings"] as { to?: Range }[]) if (m.to) found.push(m.to);
  if (item.kind.endsWith("graph+json") && Array.isArray(data?.["nodes"]))
    for (const n of data["nodes"] as { range?: Range }[]) if (n.range) found.push(n.range);
  if (item.kind.endsWith("tree+json")) {
    const walk = (node: { range?: Range; children?: unknown[] } | undefined, depth: number) => {
      if (!node || depth > 64) return;
      if (node.range) found.push(node.range);
      for (const child of node.children ?? []) walk(child as typeof node, depth + 1);
    };
    walk(data as { range?: Range } | undefined, 0);
  }
  return found;
}

const before = (a: Range, b: Range) =>
  a.start.line - b.start.line ||
  a.start.character - b.start.character ||
  a.end.line - b.end.line ||
  a.end.character - b.end.character;

/**
 * The bands of some outputs: each distinct source range in the reader's code, in the order of the
 * code, numbered 1 to 8 and round again. `firstLine` is the line where the code starts in the
 * document an output was made from; a range that begins in a hidden part has no band.
 */
export function bandsOf(
  outputs: readonly { items: readonly Item[]; firstLine?: number | undefined }[],
): Band[] {
  const seen = new Map<string, Range>();
  for (const output of outputs)
    for (const item of output.items)
      for (const r of sourceRanges(item)) {
        const first = output.firstLine ?? 0;
        if (r.start.line < first) continue;
        const range: Range = {
          start: { line: r.start.line - first, character: r.start.character },
          end: {
            line: Math.max(r.end.line - first, r.start.line - first),
            character: r.end.character,
          },
        };
        if (range.start.line === range.end.line && range.start.character >= range.end.character)
          continue;
        seen.set(JSON.stringify(range), range);
      }
  return [...seen.values()].sort(before).map((range, i) => ({ n: (i % BAND_COLOURS) + 1, range }));
}

export const marks = coreFeature({
  name: "marks",
  install: (host: FeatureHost): MarksApi => {
    const model = host.model;
    const slice = host.slice<MarksKeys>({ marked: [], linked: [], hovered: undefined, bands: [] });
    /** The editors mounted now that draw the marks (`marks.editor.ts`). */
    const drawers = new Set<MarksDrawer>();
    const layout = () => layoutOf(host);

    const announce = (ranges: readonly CodeRange[], origin: "mark" | "hover") =>
      host.emit("playground-link", { ranges: ranges.length > 0 ? [...ranges] : null, origin });

    // What the page declares: markers (a string is the page's own notation, `/regex/` included).
    const markersOf = (options: Readonly<PlaygroundOptions>): Marker[] =>
      typeof options.markers === "string"
        ? parseFence(options.markers, { regex: true }).markers
        : [...(options.markers ?? [])];
    /** The page's decorations, or only the bands; none when it declares nothing. */
    const decorations = (parts: "all" | "bands"): EditorDecorations | null => {
      const options = host.options();
      const markers = markersOf(options);
      if (markers.length === 0 && options.bands !== true && (options.removed?.length ?? 0) === 0)
        return null;
      const { bands } = slice.get();
      return parts === "bands" ? { bands } : { markers, bands, removed: options.removed ?? [] };
    };
    /** Draws what the page declares, or only the parts named; an editor keeps the rest where the reader's edits moved it. */
    const draw = (parts: "all" | "bands") => {
      const now = decorations(parts);
      for (const drawer of drawers) drawer.decorate(now);
    };

    // Bands follow the outputs: recomputed when a result changes, drawn when the set of ranges does.
    let outputs: unknown;
    const follow = () => {
      const now = model.snapshot.outputs;
      if (now === outputs) return;
      outputs = now;
      const next = host.options().bands ? bandsOf(Object.values(now)) : [];
      const had = slice.get().bands;
      if (JSON.stringify(next) === JSON.stringify(had)) return;
      slice.set({ bands: next });
      draw("bands");
    };
    host.onDispose(model.subscribe(follow));

    // Every editor on the `basic` and `full` rungs draws them, from its first frame.
    const side: MarksSide = {
      initial: () => {
        const at = layout();
        return {
          marked: slice.get().marked.map((r) => toDocumentRange(r, at)),
          linked: slice.get().linked.map((r) => toDocumentRange(r, at)),
          decorations: decorations("all"),
        };
      },
      mounted: (drawer) => {
        drawers.add(drawer);
        return () => void drawers.delete(drawer);
      },
      hover: (position) =>
        slice.set({
          hovered: position ? toCodeRange({ start: position, end: position }, layout()) : undefined,
        }),
    };
    host.editor.part({ codemirror: { load: () => PART.load().then((make) => make(side)) } });
    follow();

    /** Resolves ranges in the code, draws them in each editor, and keeps them in the snapshot. */
    const show = (
      key: "marked" | "linked",
      ranges: readonly RangeInput[] | null,
      scroll: boolean,
    ): CodeRange[] => {
      const at = layout();
      const resolved = (ranges ?? []).map((r) => resolveRange(r, at));
      const shown = resolved.map((r) => toDocumentRange(r, at));
      for (const drawer of drawers)
        if (key === "marked") drawer.mark(shown, scroll);
        else drawer.link(shown, scroll);
      slice.set(key === "marked" ? { marked: resolved } : { linked: resolved });
      return resolved;
    };

    return {
      mark(ranges, options = {}) {
        announce(show("marked", ranges, options.scroll ?? false), "mark");
      },
      link(ranges, options = {}) {
        announce(show("linked", ranges, options.scroll ?? false), "hover");
      },
      configure() {
        outputs = undefined;
        follow();
        draw("all");
      },
    };
  },
});
