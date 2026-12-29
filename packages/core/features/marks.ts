/**
 * The `marks` feature (docs/plan.md D39, D52, D90, D117): ranges of the code a site marks
 * (`mark`, the "problem" colour) or links to what the reader points at (`link`, the "linked"
 * colour), the range the pointer is over (`hovered`), the place it or the cursor went to last (`pointed`,
 * D268), the page's `markers` (lines and words, `ins`
 * and `del`, labels), the deleted lines of a `diff` fence, the bands and the problems a run's
 * diagnostics items name (D169). They are drawn by the
 * feature's part of every editor on the `basic` and `full` rungs (`marks.editor.ts`, D138), the page's
 * `markers` and deleted lines also on the static code (`marks.lines.ts`, D188), what is marked and
 * linked there and on `plain` (D261), kept
 * in the snapshot, and announced as `playground-link` events, so a view and the
 * page's own script follow one another.
 *
 * The facade loads it when a playground declares `markers`, `bands` or deleted lines, and at the
 * first read of what is marked, linked or hovered, which a diagnostics item makes when it is shown;
 * a call made before it is in is held until it is.
 */
import { type Marker, parseFence } from "../../data/fence.ts";
import type { CodeRange, OutputSnapshot, RangeInput } from "../../data/snapshot.ts";
import { TREE_LEVELS } from "../../data/tree-levels.ts";
import type { Diagnostic, Item, Position, Range } from "../../protocol/index.ts";
import { layoutOf, resolveRange, toCodeRange, toDocumentRange } from "../code-range.ts";
import type { EditorDecorations } from "../editor.ts";
import { coreFeature } from "../model/core-port.ts";
import type { FeatureHost } from "../model/feature.ts";
import type { Band, MarksKeys, PlaygroundOptions } from "../model/types.ts";
import type { MarksDrawer, MarksSide } from "./marks.editor.ts";
import type { MarksLinesSide, RangesKey, RangesLinesSide } from "./marks.lines.ts";

/** What `feature("marks")` gives. */
export interface MarksApi {
  /**
   * Marks `places` (none clears them) until the next call. The notation of
   * `markers` (`{2-3} "total"`) names lines of the page's own text and words of the code as it is: they
   * are marked where they are after each edit (D261). `snapshot.markedAs` holds it.
   */
  mark(places: MarkPlaces, options?: MarkOptions): void;
  /** The places the site links to what the reader points at, as `mark()` takes them; `snapshot.linkedAs` holds a notation. */
  link(places: MarkPlaces, options?: MarkOptions): void;
}

export interface MarkOptions {
  /**
   * Brings the first place into view: `true` in an editor that is there. `"always"` also on the static code and in the
   * `plain` field, and in the editor that takes their place, unless the reader has scrolled away by then. It
   * is for a press of the reader's: a page that does it as it loads jumps.
   */
  readonly scroll?: boolean | "always";
}

/** Ranges of the code, or the notation of `markers`. */
export type MarkPlaces = string | readonly RangeInput[] | null;

declare module "../model/feature.ts" {
  interface FeatureApis {
    marks: MarksApi;
  }
}

/** The feature's part of the editor: a chunk of its own, loaded with an editor on the `basic` or `full` rung. */
const PART = { load: () => import("./marks.editor.ts").then((m) => m.marksPart) };

/** Its parts on the static code: a chunk of its own, loaded when the page declares marks or deleted lines (D188). */
const LINES = { load: () => import("./marks.lines.ts") };

/** What finds the places of a notation: a chunk of its own, loaded by the first that names places so (D261). */
const PLACES = { load: () => import("./marks.places.ts").then((m) => m.placesOf) };

/** How many colours bands cycle through (`--pg-band-1` to `-8`). */
export const BAND_COLOURS = 8;

/** The source ranges an item's parts map to: its own, a picture's areas, a code item's mappings, the nodes of a tree or a graph, a table's rows. Those of a tree that are drawn (`TREE_LEVELS`). */
export function sourceRanges(item: Item): Range[] {
  const found: Range[] = [];
  if (item.source) found.push(item.source);
  for (const area of item.areas ?? []) found.push(...area.ranges);
  const data = item.data as Record<string, unknown> | undefined;
  if (item.kind.endsWith("code+json") && Array.isArray(data?.["mappings"]))
    for (const m of data["mappings"] as { to?: Range }[]) if (m.to) found.push(m.to);
  if (item.kind.endsWith("graph+json") && Array.isArray(data?.["nodes"]))
    for (const n of data["nodes"] as { range?: Range }[]) if (n.range) found.push(n.range);
  if (item.kind.endsWith("table+json") && Array.isArray(data?.["ranges"]))
    for (const r of data["ranges"] as (Range | null)[]) if (r) found.push(r);
  if (item.kind.endsWith("tree+json")) {
    const walk = (node: { range?: Range; children?: unknown[] } | undefined, depth: number) => {
      if (!node || depth >= TREE_LEVELS) return;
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

/** The diagnostics each item of an output holds, in the document's positions as the run saw it. */
const diagnosticsOf = (items: readonly Item[]): (readonly Diagnostic[])[] =>
  items
    .filter(({ kind }) => kind === "application/vnd.playground.diagnostics+json")
    .map(({ data }) => data as readonly Diagnostic[]);

export const marks = coreFeature({
  name: "marks",
  install: (host: FeatureHost): MarksApi => {
    const model = host.model;
    const slice = host.slice<MarksKeys>({
      marked: [],
      markedAs: undefined,
      linked: [],
      linkedAs: undefined,
      hovered: undefined,
      pointed: undefined,
      bands: [],
    });
    /** The editors mounted now that draw the marks (`marks.editor.ts`). */
    const drawers = new Set<MarksDrawer>();
    const layout = () => layoutOf(host);
    const placeIn = (position: Position | null) =>
      position ? toCodeRange({ start: position, end: position }, layout()) : undefined;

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

    /**
     * The problems a result names, at their places in the document now (D169): none for a result of
     * other code than the reader's now, whose places would be guesses. The editor moves them
     * through the edits that follow.
     */
    const problemsOf = ({ code, items, firstLine }: OutputSnapshot): Diagnostic[] => {
      const found = diagnosticsOf(items).flat();
      if (found.length === 0 || (code !== undefined && code !== model.code)) return [];
      const at = layout();
      return found.map((d) => ({
        ...d,
        range: toDocumentRange(toCodeRange(d.range, at, firstLine), at),
      }));
    };
    /** Whether the problems of the output `id` may be foreign: the code is now, or the run that gave them was (D115). */
    const foreign = (id: string) => () =>
      model.foreign || model.snapshot.outputs[id]?.foreign === true;
    /** The diagnostics each output held when it was judged last, and whether they were of the code. */
    const judged = new Map<string, { data: readonly (readonly Diagnostic[])[]; fit: boolean }>();
    const judge = (now: Readonly<Record<string, OutputSnapshot>>, code: string) => {
      for (const [id, output] of Object.entries(now)) {
        const data = diagnosticsOf(output.items);
        const fit = output.code === undefined || output.code === code;
        const had = judged.get(id) ?? { data: [], fit: true };
        judged.set(id, { data, fit });
        // What the program printed since changes nothing here: an open tooltip or list stays. Once
        // the code is again the run's, an edit may have taken problems away: they are given again.
        const same = data.length === had.data.length && data.every((d, i) => d === had.data[i]);
        if (same && (had.fit || !fit)) continue;
        const found = problemsOf(output);
        for (const drawer of drawers) drawer.problems(id, found, foreign(id));
      }
    };

    // Bands and problems follow the outputs: read again when a result changes, drawn when the
    // set of ranges does. Problems follow the code too.
    let outputs: unknown;
    let code: string | undefined;
    const follow = () => {
      const now = model.snapshot.outputs;
      const text = model.code;
      if (now !== outputs || text !== code) judge(now, text);
      code = text;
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
          scroll: arrived(),
        };
      },
      mounted: (drawer) => {
        drawers.add(drawer);
        for (const [id, output] of Object.entries(model.snapshot.outputs)) {
          const found = problemsOf(output);
          if (found.length > 0) drawer.problems(id, found, foreign(id));
        }
        return () => void drawers.delete(drawer);
      },
      hover: (position) => slice.set({ hovered: placeIn(position) }),
      point: (position) => slice.set({ pointed: placeIn(position) }),
    };
    host.editor.part({ codemirror: { load: () => PART.load().then((make) => make(side)) } });
    follow();

    /** What the page declares of the code itself, for the static code. */
    const declared: MarksLinesSide["declared"] = () => {
      const options = host.options();
      return { markers: markersOf(options), removed: options.removed ?? [] };
    };
    /** Each static code that draws them now. */
    const statics = new Set<() => void>();
    let onLines = false;
    /** Draws on the static code from the first time the page declares something of it. */
    const drawLines = () => {
      const { markers, removed } = declared();
      if (!onLines && markers.length + removed.length > 0) {
        onLines = true;
        const mounted = (redraw: () => void) => {
          statics.add(redraw);
          return () => void statics.delete(redraw);
        };
        const lines = { load: () => LINES.load().then((m) => m.marksLines({ declared, mounted })) };
        host.editor.part({ lines });
      }
      for (const redraw of statics) redraw();
    };
    drawLines();
    host.onOptions((changed) => {
      if (!changed.has("markers") && !changed.has("bands") && !changed.has("removed")) return;
      outputs = undefined;
      follow();
      draw("all");
      drawLines();
    });

    /** The static code and the `plain` fields that draw what is marked and linked. */
    const fields = new Set<(scroll: boolean) => void>();
    let onFields = false;
    /** The code whose places the ranges are: an editor moves its marks through an edit, a field has none then. */
    const placed = { marked: "", linked: "" };
    /** What the reader asked to see (`scroll: "always"`), until an editor shows it or they scroll away. */
    let goal: RangesKey | undefined;
    const arrived = () => {
      const now = goal;
      goal = undefined;
      return now;
    };
    const rangesSide: RangesLinesSide = {
      ranges: () => {
        const own = (key: RangesKey) =>
          placed[key] === model.code ? slice.get()[key].filter((r) => r.part === undefined) : [];
        return { marked: own("marked"), linked: own("linked") };
      },
      goal: () => goal,
      left: () => void arrived(),
      mounted: (draw) => {
        fields.add(draw);
        return () => void fields.delete(draw);
      },
    };

    /** Resolves ranges in the code, draws them in each editor, and keeps them in the snapshot. */
    const show = (
      key: RangesKey,
      ranges: readonly RangeInput[] | null,
      scroll: MarkOptions["scroll"] = false,
    ): CodeRange[] => {
      const at = layout();
      const resolved = (ranges ?? []).map((r) => resolveRange(r, at));
      const shown = resolved.map((r) => toDocumentRange(r, at));
      for (const drawer of drawers)
        if (key === "marked") drawer.mark(shown, scroll !== false);
        else drawer.link(shown, scroll !== false);
      placed[key] = model.code;
      slice.set(key === "marked" ? { marked: resolved } : { linked: resolved });
      const waits = scroll === "always" && resolved.length > 0 && drawers.size === 0;
      if (waits) goal = key;
      else if (goal === key) goal = undefined;
      for (const draw of fields) draw(waits);
      if (!onFields && resolved.length > 0) {
        onFields = true;
        const load = () => LINES.load().then((m) => m.rangesLines(rangesSide));
        host.editor.part({ lines: { still: true, load } });
      }
      return resolved;
    };

    /** How often places of each kind were named: a call that still loads what finds them is over with the next. */
    const calls = { marked: 0, linked: 0 };
    const name = (key: RangesKey, as: string | undefined) =>
      slice.set(key === "marked" ? { markedAs: as } : { linkedAs: as });
    /** Shows `places`, those of a notation once the chunk that reads it is in, and calls `then` with their ranges. */
    const place = (
      key: RangesKey,
      places: MarkPlaces,
      scroll?: MarkOptions["scroll"],
      then?: (ranges: readonly CodeRange[]) => void,
    ): void => {
      if (typeof places !== "string") {
        // It throws at a range that the code has not: then all is as it was.
        const shown = show(key, places, scroll);
        calls[key]++;
        name(key, undefined);
        then?.(shown);
        return;
      }
      const call = ++calls[key];
      name(key, places);
      void PLACES.load().then(
        (placesOf) => {
          if (call !== calls[key]) return;
          const ranges = placesOf(places, model.snapshot.original, model.code);
          const shown = show(key, ranges, scroll);
          then?.(shown);
        },
        (error: unknown) => console.error("a part of the code is not marked:", error),
      );
    };
    // An editor moves ranges through an edit; what a notation names is found again, on every rung.
    host.document.onCode(() => {
      const { markedAs, linkedAs } = slice.get();
      if (markedAs !== undefined) place("marked", markedAs);
      if (linkedAs !== undefined) place("linked", linkedAs);
    });

    return {
      mark: (places, { scroll } = {}) =>
        place("marked", places, scroll, (ranges) => announce(ranges, "mark")),
      link: (places, { scroll } = {}) =>
        place("linked", places, scroll, (ranges) => announce(ranges, "hover")),
    };
  },
});
