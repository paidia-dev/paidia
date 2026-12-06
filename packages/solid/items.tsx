/**
 * One Solid component per item kind (docs/protocol.md §5.3). Text is always
 * text: nothing an item says becomes markup, except highlighted code, whose
 * HTML the host's own highlighter writes from escaped text. Colours are
 * classes, never inline styles.
 */
import {
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  For,
  Loading,
  Match,
  onCleanup,
  onSettled,
  Show,
  Switch,
} from "solid-js";
import { parseAnsi } from "../core/ansi.ts";
import { edgePath, graphSvg, labelPoint, layoutGraph } from "../core/graph.ts";
import { escapeHtml } from "../core/escape.ts";
import { type CatalogEntry, type CatalogView, type Drawing, drawInFrame } from "../kernel/index.ts";
import { offsetIn, rangeHas, rangesOverlap } from "../core/ranges.ts";
import { themeSvgFor } from "../core/svg.ts";
import type { Translator } from "../core/i18n.ts";
import type { Diagnostic, Item, KindData, KnownKind, Range, Tree } from "../protocol/index.ts";
import { useMessages } from "./messages.ts";

/**
 * What an item links to: the playground's document (D39). Hovering or
 * focusing a part of an output with a range marks that range in the editor;
 * a click scrolls it into view.
 */
export interface Linker {
  /** Marks document ranges (none clears them); `scroll` brings the first into view. */
  show(ranges: readonly Range[], scroll?: boolean): void;
  /** The document position under the pointer in the editor, if any. */
  hovered(): { line: number; character: number } | undefined;
  /** Lines of the document before the reader's code: places are shown from the code (D49). */
  lineOffset?(): number;
  /** The ranges an output links to now: a part overlapping one is marked too (D52). */
  linked?(): readonly Range[];
  /** The ranges the page marks: a part overlapping one is marked until they change (D52). */
  marked?(): readonly Range[];
}

/** Whether a part with `range` is linked now (hover, here or in another output) or marked by the page. */
function linkState(linker: Linker | undefined, range: Range) {
  const hovered = linker?.hovered();
  return {
    linked:
      (!!hovered && rangeHas(range, hovered)) ||
      (linker?.linked?.() ?? []).some((r) => rangesOverlap(r, range)),
    marked: (linker?.marked?.() ?? []).some((r) => rangesOverlap(r, range)),
  };
}

/** The classes of an element linked to a range: `pg-linked` while that range is linked, `pg-marked` while it is marked. */
function linkClass(linker: Linker | undefined, range: Range | undefined) {
  if (!linker || !range) return undefined;
  const state = linkState(linker, range);
  return { "pg-linkable": true, "pg-linked": state.linked, "pg-marked": state.marked };
}

/** Handlers that link an element to a range of the document, for spreading onto it. */
function linkHandlers(linker: Linker | undefined, range: Range | undefined) {
  if (!linker || !range) return {};
  const on = () => linker.show([range]);
  const off = () => linker.show([]);
  return {
    tabindex: 0,
    onMouseEnter: on,
    onMouseLeave: off,
    onFocus: on,
    onBlur: off,
    onClick: (event: MouseEvent) => {
      event.stopPropagation();
      linker.show([range], true);
    },
  };
}

/**
 * Splits the text nodes under `root` at the mappings' ranges (offsets in the
 * text `root` shows) and wraps each mapped piece in a `<span class="pg-map">`
 * whose `data-maps` lists the mappings it is in. Only text is split: the
 * highlighter's markup stays as it was.
 */
export function wrapMappings(
  root: Element, ranges: readonly { from: number; to: number }[]): void {
  const cuts = [...new Set(ranges.flatMap((r) => [r.from, r.to]))].sort((a, b) => a - b);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) texts.push(n as Text);
  let offset = 0;
  for (const node of texts) {
    const start = offset;
    offset += node.data.length;
    const pieces: Text[] = [];
    let rest = node;
    let restStart = start;
    for (const cut of cuts.filter((c) => c > start && c < offset)) {
      const tail = rest.splitText(cut - restStart);
      pieces.push(rest);
      rest = tail;
      restStart = cut;
    }
    pieces.push(rest);
    let at = start;
    for (const piece of pieces) {
      const maps = ranges.flatMap((r, i) => (r.from <= at && at < r.to ? [i] : []));
      if (maps.length > 0) {
        const span = document.createElement("span");
        span.className = "pg-map";
        span.dataset["maps"] = maps.join(" ");
        span.tabIndex = 0;
        piece.replaceWith(span);
        span.append(piece);
      }
      at += piece.data.length;
    }
  }
}

type Data<K extends KnownKind> = KindData<K>;
/** An item's data, typed by its kind (the host has checked it, `checkItem`). */
const dataOf = <K extends KnownKind>(item: Item, _kind: K) => item.data as KindData<K>;

export function TextItem(props: { text: string }) {
  return <pre class="pg-item pg-item-text" part="item-text">{props.text}</pre>;
}

export function AnsiItem(props: { data: Data<"text/x-ansi"> }) {
  return (
    <pre class={["pg-item", "pg-item-ansi", `pg-${props.data.stream}`]} part="item-ansi">
      <For each={parseAnsi(props.data.text)}>
        {(run) => (run.classes ? <span class={run.classes}>{run.text}</span> : run.text)}
      </For>
    </pre>
  );
}

/**
 * Code, highlighted by its language's grammar, shown as plain text while the
 * grammar loads. Its `mappings` link ranges of this text with ranges of the
 * document, both ways: hovering a mapped piece marks its document range (a
 * click scrolls to it), and the pointer over the document marks the pieces
 * mapped from there.
 */
export function CodeItem(props: {
  data: Data<"application/vnd.playground.code+json">;
  catalog: CatalogView;
  linker?: Linker | undefined;
}) {
  const html = createMemo(async () => {
    const { language, text } = props.data;
    const l = await props.catalog.language(language).catch(() => undefined);
    if (!l) return escapeHtml(text);
    // The highlighter is a chunk of its own, fetched with the first code item (D112).
    const { highlighterOf } = await import("../core/highlight.ts");
    return (await highlighterOf(l)).toHtml(l.grammar, text);
  });
  return (
    <pre class="pg-item pg-item-code" part="item-code">
      <Loading fallback={<code>{props.data.text}</code>}>
        <Highlighted html={html()} data={props.data} linker={props.linker} />
      </Loading>
    </pre>
  );
}

/** Highlighted code, its mapped pieces wrapped and marked. */
function Highlighted(props: {
  html: string;
  data: Data<"application/vnd.playground.code+json">;
  linker?: Linker | undefined;
}) {
  let code!: HTMLElement;
  /** The mappings hovered here, as indices; none when the pointer is elsewhere. */
  const [here, setHere] = createSignal<number[]>([]);
  const mappings = () => props.data.mappings ?? [];
  /** The pieces to mark: hovered here, or linked now (the editor's pointer, a part hovered in any output), and those marked. */
  const marks = createMemo(() => {
    const states = mappings().map((m) => linkState(props.linker, m.to));
    return {
      linked: new Set([...here(), ...states.flatMap((s, i) => (s.linked ? [i] : []))]),
      marked: new Set(states.flatMap((s, i) => (s.marked ? [i] : []))),
    };
  });
  // The text with its mapped pieces wrapped, again whenever it changes.
  const wrapped = createMemo(() => ({
    html: props.html,
    text: props.data.text,
    ranges: props.linker
      ? mappings().map((m) => ({
          from: offsetIn(props.data.text, m.from.start),
          to: offsetIn(props.data.text, m.from.end),
        }))
      : [],
  }));
  let shown: ReturnType<typeof wrapped> | undefined;
  createEffect(
    () => ({ wrapped: wrapped(), marks: marks() }),
    ({ wrapped: now, marks: { linked, marked } }) => {
      if (now !== shown) {
        shown = now;
        code.innerHTML = now.html;
        if (now.ranges.length > 0 && code.textContent === now.text)
          wrapMappings(code, now.ranges);
      }
      for (const span of code.querySelectorAll<HTMLElement>(".pg-map")) {
        const maps = (span.dataset["maps"] ?? "").split(" ").map(Number);
        span.classList.toggle(
          "pg-linked",
          maps.some((i) => linked.has(i)),
        );
        span.classList.toggle(
          "pg-marked",
          maps.some((i) => marked.has(i)),
        );
      }
    },
  );
  const mapsAt = (target: EventTarget | null): number[] => {
    const span = target instanceof Element ? target.closest<HTMLElement>(".pg-map") : null;
    return span ? (span.dataset["maps"] ?? "").split(" ").map(Number) : [];
  };
  const show = (maps: number[], scroll = false) => {
    setHere(maps);
    props.linker?.show(
      maps.flatMap((i) => {
        const m = mappings()[i];
        return m ? [m.to] : [];
      }),
      scroll,
    );
  };
  return (
    // biome-ignore lint/a11y/useKeyWithMouseEvents: focusin, which bubbles from the focused piece, does for the keyboard what mouseover does.
    <code
      ref={code}
      onMouseOver={(e) => {
        const maps = mapsAt(e.target);
        if (maps.join() !== here().join()) show(maps);
      }}
      onMouseLeave={() => show([])}
      onFocusIn={(e) => show(mapsAt(e.target))}
      onFocusOut={() => show([])}
      onClick={(e) => {
        const maps = mapsAt(e.target);
        if (maps.length > 0) show(maps, true);
      }}
      onKeyDown={(e) => {
        const maps = mapsAt(e.target);
        if (e.key === "Enter" && maps.length > 0) show(maps, true);
      }}
    />
  );
}

/** A tree; a node with a `range` links to that part of the document. */
export function TreeItem(props: { data: Tree; linker?: Linker | undefined }) {
  return (
    <ul class="pg-item pg-item-tree" part="item-tree">
      <TreeNode node={props.data} linker={props.linker} />
    </ul>
  );
}

function TreeNode(props: { node: Tree; linker?: Linker | undefined }) {
  const linked = () => linkClass(props.linker, props.node.range);
  const handlers = () => linkHandlers(props.linker, props.node.range);
  return (
    <li class={props.node.kind ? `pg-kind-${props.node.kind}` : undefined}>
      <Show
        when={props.node.children?.length}
        fallback={
          <span class={["pg-tree-leaf", linked()]} {...handlers()}>
            {props.node.label}
          </span>
        }
      >
        <details open>
          <summary class={linked()} {...handlers()} tabindex={undefined}>
            {props.node.label}
          </summary>
          <ul>
            <For each={props.node.children}>
              {(child) => <TreeNode node={child} linker={props.linker} />}
            </For>
          </ul>
        </details>
      </Show>
    </li>
  );
}

export function TableItem(props: { data: Data<"application/vnd.playground.table+json"> }) {
  return (
    <table class="pg-item pg-item-table" part="item-table">
      <thead>
        <tr>
          <For each={props.data.columns}>{(c) => <th scope="col">{c}</th>}</For>
        </tr>
      </thead>
      <tbody>
        <For each={props.data.rows}>
          {(row) => (
            <tr>
              <For each={row}>{(cell) => <td>{cell === null ? "" : String(cell)}</td>}</For>
            </tr>
          )}
        </For>
      </tbody>
    </table>
  );
}

const SEVERITY = ["", "error", "warning", "info", "hint"] as const;

/** A place as the reader counts lines: from the code, or "prelude" before it (D49). */
function place(
  at: { line: number; character: number },
  linker: Linker | undefined,
  t: Translator,
): string {
  const line = at.line + 1 - (linker?.lineOffset?.() ?? 0);
  return line > 0 ? `${line}:${at.character + 1}` : t("prelude");
}

/** Diagnostics, each linked to its range of the document. */
export function DiagnosticsItem(props: { data: Diagnostic[]; linker?: Linker | undefined }) {
  const t = useMessages();
  return (
    <ul class="pg-item pg-item-diagnostics" part="item-diagnostics">
      <For each={props.data}>
        {(d) => (
          <li
            class={[`pg-severity-${SEVERITY[d.severity ?? 1]}`, linkClass(props.linker, d.range)]}
            {...linkHandlers(props.linker, d.range)}
          >
            <span class="pg-place">{place(d.range.start, props.linker, t)}</span>{" "}
            <span class="pg-message">{d.message}</span>
          </li>
        )}
      </For>
    </ul>
  );
}

export function VerdictsItem(props: { data: Data<"application/vnd.playground.verdicts+json"> }) {
  const t = useMessages();
  return (
    <ul class="pg-item pg-item-verdicts" part="item-verdicts">
      <For each={props.data}>
        {(v) => (
          <li class={v.ok ? "pg-ok" : "pg-fail"}>
            <span class="pg-verdict" aria-hidden="true">
              {v.ok ? "✓" : "✗"}
            </span>
            <span class="pg-sr">{v.ok ? t("passed") : t("failed")}</span> {v.name}
            <Show when={v.message}>
              <pre class="pg-verdict-message">{v.message}</pre>
            </Show>
          </li>
        )}
      </For>
    </ul>
  );
}

/**
 * An SVG as an image: its scripts never run, and it can reach nothing. Its
 * `var(--pg-…)` and `currentColor` take the page's values where it is shown
 * (core/svg.ts), again when the colour scheme or a theme attribute changes.
 */
export function SvgItem(props: { svg: string }) {
  let img!: HTMLImageElement;
  /** Counts the changes of theme the item has seen. */
  const [theme, setTheme] = createSignal(0);
  const themed = createMemo(() => {
    theme();
    return img?.isConnected ? themeSvgFor(props.svg, img) : props.svg;
  });
  createEffect(themed, (svg) => {
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    img.src = url;
    return () => URL.revokeObjectURL(url);
  });
  onSettled(() => {
    const again = () => setTheme((n) => n + 1);
    const scheme = matchMedia("(prefers-color-scheme: dark)");
    scheme.addEventListener("change", again);
    // A site switches its theme with an attribute on an ancestor: the
    // element, the page's root, or one between.
    const observer = new MutationObserver(again);
    const observe = () => {
      observer.disconnect();
      for (let node: Node | null = img; node; ) {
        if (node instanceof Element)
          observer.observe(node, { attributes: true, attributeFilter: ["class", "data-theme", "style"] });
        node = node.parentNode ?? (node instanceof ShadowRoot ? node.host : null);
      }
    };
    // An item drawn with its pane is not in the page yet when this runs: look again once it is.
    let frame = 0;
    const settle = (tries: number) => {
      observe();
      again();
      if (!img.isConnected && tries > 0) frame = requestAnimationFrame(() => settle(tries - 1));
    };
    settle(60);
    return () => {
      cancelAnimationFrame(frame);
      scheme.removeEventListener("change", again);
      observer.disconnect();
    };
  });
  return <img class="pg-item pg-item-svg" part="item-svg" ref={img} alt="" />;
}

/**
 * A graph, laid out by the host (core/graph.ts) and drawn as SVG with classes.
 * It shrinks to fit down to three quarters of its size; a wider one scrolls in
 * its own box (`pg-graph-wide`), so its labels stay readable on a phone (D34).
 */
export function GraphItem(props: {
  data: Data<"application/vnd.playground.graph+json">;
  linker?: Linker | undefined;
}) {
  const t = useMessages();
  const layout = createMemo(() => layoutGraph(props.data));
  /** Each graph has its own arrowhead: one id per page would end with the first graph shown. */
  const arrow = `pg-arrow-${createUniqueId()}`;
  const [space, setSpace] = createSignal(Number.POSITIVE_INFINITY);
  const wide = () => layout().width * 0.75 > space();
  /** Saves the graph as one standalone SVG file (core/graph.ts `graphSvg`). */
  const save = (button: HTMLElement) => {
    const url = URL.createObjectURL(new Blob([graphSvg(layout())], { type: "image/svg+xml" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "graph.svg";
    button.after(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <Loading fallback={<p class="pg-item pg-item-graph">{t("layingOutGraph")}</p>}>
      <button
        type="button"
        class="pg-graph-save"
        part="graph-save"
        onClick={(e) => save(e.currentTarget)}
      >
        {t("downloadSvg")}
      </button>
      <div
        class={["pg-item", "pg-graph", { "pg-graph-wide": wide() }]}
        part="item-graph"
        ref={widthOf(setSpace)}
      >
        <svg
          class="pg-item-graph"
          viewBox={`0 0 ${layout().width} ${layout().height}`}
          width={layout().width}
          height={layout().height}
          role="img"
          aria-label={t("graphLabel", { count: layout().nodes.length })}
        >
          <defs>
            <marker
              id={arrow}
              viewBox="0 0 10 10"
              refX="9"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path class="pg-graph-arrow" d="M0,0 L10,5 L0,10 z" />
            </marker>
          </defs>
          <For each={layout().edges}>
            {(e) => (
              <g class="pg-graph-edge">
                <path d={edgePath(e.points)} marker-end={`url(#${arrow})`} />
                <Show when={e.label}>
                  <text x={labelPoint(e.points)?.x} y={labelPoint(e.points)?.y}>
                    {e.label}
                  </text>
                </Show>
              </g>
            )}
          </For>
          <For each={layout().nodes}>
            {(n) => (
              <g
                class={["pg-graph-node", n.kind && `pg-kind-${n.kind}`, linkClass(props.linker, n.range)]}
                {...linkHandlers(props.linker, n.range)}
              >
                <rect
                  x={n.x - n.width / 2}
                  y={n.y - n.height / 2}
                  width={n.width}
                  height={n.height}
                  rx="4"
                />
                <text x={n.x} y={n.y} text-anchor="middle" dominant-baseline="central">
                  {n.label}
                </text>
              </g>
            )}
          </For>
        </svg>
      </div>
    </Loading>
  );
}

/** A ref that reports the element's width as it changes; the observer ends with the component. */
function widthOf(report: (width: number) => void) {
  const observer = new ResizeObserver(([entry]) => {
    if (entry) report(entry.contentRect.width);
  });
  onCleanup(() => observer.disconnect());
  return (element: HTMLElement) => observer.observe(element);
}

/**
 * An item the page cannot draw itself (`text/html`, or a package's own
 * kind), drawn by its renderer in a sandboxed frame (D13).
 */
export function CustomItem(props: {
  item: Item;
  catalog: CatalogView;
  language?: CatalogEntry | undefined;
  onAction?: (action: string, args?: unknown, event?: Event) => void;
  /** The renderer links document ranges, and hears what is linked and marked (D53). */
  linker?: Linker | undefined;
}) {
  const t = useMessages();
  /** The renderer's module, if the page has one for this kind (`text/html`'s is built in). */
  const module = createMemo(async (): Promise<Blob | "built-in" | undefined> => {
    const { kind } = props.item;
    const language = props.language;
    if (kind === "text/html") return "built-in";
    return language ? props.catalog.renderer(language, kind) : undefined;
  });
  let container!: HTMLDivElement;
  return (
    <div class="pg-item pg-item-custom" part="item-custom" ref={container}>
      <Loading>
        <Show
          when={module()}
          fallback={
            <p class="pg-item-unknown">
              {t("needsRenderer", { kind: props.item.kind })}
            </p>
          }
        >
          {(blob) => (
            <RendererFrame
              container={container}
              module={blob()}
              item={props.item}
              catalog={props.catalog}
              linker={props.linker}
              {...(props.onAction ? { onAction: props.onAction } : {})}
            />
          )}
        </Show>
      </Loading>
    </div>
  );
}

/**
 * A renderer's frame in `container`, for one module: a new module draws a
 * new frame, and the component going closes it. A frame still being made
 * when its module changes is never drawn.
 */
function RendererFrame(props: {
  container: HTMLElement;
  module: Blob | "built-in";
  item: Item;
  catalog: CatalogView;
  onAction?: (action: string, args?: unknown, event?: Event) => void;
  linker?: Linker | undefined;
}) {
  const t = useMessages();
  /** The frame drawn now. */
  let frame: Drawing | undefined;
  /** What is linked and marked now, for the renderer (D53). */
  let links: { linked: Range[]; marked: Range[] } = { linked: [], marked: [] };
  createEffect(
    () => ({
      linked: [...(props.linker?.linked?.() ?? [])],
      marked: [...(props.linker?.marked?.() ?? [])],
    }),
    (now) => {
      links = { linked: [...now.linked], marked: [...now.marked] };
      frame?.links(links);
    },
  );
  createEffect(
    () => ({
      module: props.module,
      container: props.container,
      catalog: props.catalog,
      data: props.item.data,
      onAction: props.onAction,
      linker: props.linker,
      // The frame's own words are in the view's language; a switch draws it again.
      texts: { couldNotDraw: t("couldNotDraw"), lang: t.lang, dir: t.dir },
    }),
    ({ module, container, catalog, data, onAction, linker, texts }) => {
      // The kernel opens the frame once the catalogue gives its document (D88, D111).
      const mine = drawInFrame({
        container,
        catalog,
        module,
        data,
        texts,
        ...(onAction ? { onAction } : {}),
        onLink: (ranges, scroll) => linker?.show(ranges ?? [], scroll),
      });
      frame = mine;
      mine.links(links);
      return () => {
        mine.close();
        if (frame === mine) frame = undefined;
      };
    },
  );
  return null;
}

/**
 * Any item, by its kind; `onAction` for the buttons it offers (without it
 * they are off). With `linker`, its `source` and its parts' ranges link to
 * the document.
 */
export function ItemView(props: {
  item: Item;
  catalog: CatalogView;
  /** The language that produced it, whose renderers draw its own kinds. */
  language?: CatalogEntry | undefined;
  onAction?: (action: string, args?: unknown, event?: Event) => void;
  linker?: Linker | undefined;
}) {
  const i = () => props.item;
  // The editor shows a part's ranges while one is hovered or focused, else
  // the item's source while the pointer or focus is on the item. One effect
  // decides, whatever order the events of the item and its part come in.
  const [part, setPart] = createSignal<readonly Range[]>([]);
  const [inside, setInside] = createSignal(false);
  const linker = createMemo((): Linker | undefined => {
    const outer = props.linker;
    if (!outer) return undefined;
    return {
      show: (ranges, scroll) => {
        setPart(ranges);
        if (scroll) outer.show(ranges, true);
      },
      hovered: () => outer.hovered(),
      ...(outer.lineOffset ? { lineOffset: () => outer.lineOffset?.() ?? 0 } : {}),
      ...(outer.linked ? { linked: () => outer.linked?.() ?? [] } : {}),
      ...(outer.marked ? { marked: () => outer.marked?.() ?? [] } : {}),
    };
  });
  const shown = createMemo(
    (): readonly Range[] => {
      const source = i().source;
      return part().length > 0 ? part() : inside() && source ? [source] : [];
    },
    { equals: (a, b) => JSON.stringify(a) === JSON.stringify(b) },
  );
  createEffect(
    () => JSON.stringify(shown()),
    (ranges) => props.linker?.show(JSON.parse(ranges) as Range[]),
    { defer: true },
  );
  const source = (on: boolean) => setInside(on);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the handlers only mark the document; focus within does the same for the keyboard.
    <div
      part="item"
      class={[
        "pg-item-frame",
        {
          "pg-linked": !!i().source && !!props.linker && linkState(props.linker, i().source as Range).linked,
          "pg-marked": !!i().source && !!props.linker && linkState(props.linker, i().source as Range).marked,
        },
      ]}
      onMouseEnter={() => source(true)}
      onMouseLeave={() => source(false)}
      onFocusIn={() => source(true)}
      onFocusOut={() => source(false)}
    >
      <Switch
        fallback={
          <CustomItem
            item={i()}
            catalog={props.catalog}
            language={props.language}
            linker={linker()}
            {...(props.onAction ? { onAction: props.onAction } : {})}
          />
        }
      >
        <Match when={i().kind === "text/plain"}>
          <TextItem text={String(i().data)} />
        </Match>
        <Match when={i().kind === "text/x-ansi"}>
          <AnsiItem data={dataOf(i(), "text/x-ansi")} />
        </Match>
        <Match when={i().kind === "application/vnd.playground.code+json"}>
          <CodeItem
            data={dataOf(i(), "application/vnd.playground.code+json")}
            catalog={props.catalog}
            linker={linker()}
          />
        </Match>
        <Match when={i().kind === "application/vnd.playground.tree+json"}>
          <TreeItem data={dataOf(i(), "application/vnd.playground.tree+json")} linker={linker()} />
        </Match>
        <Match when={i().kind === "application/vnd.playground.table+json"}>
          <TableItem data={dataOf(i(), "application/vnd.playground.table+json")} />
        </Match>
        <Match when={i().kind === "application/vnd.playground.diagnostics+json"}>
          <DiagnosticsItem
            data={dataOf(i(), "application/vnd.playground.diagnostics+json")}
            linker={linker()}
          />
        </Match>
        <Match when={i().kind === "application/vnd.playground.verdicts+json"}>
          <VerdictsItem data={dataOf(i(), "application/vnd.playground.verdicts+json")} />
        </Match>
        <Match when={i().kind === "application/vnd.playground.graph+json"}>
          <GraphItem
            data={dataOf(i(), "application/vnd.playground.graph+json")}
            linker={linker()}
          />
        </Match>
        <Match when={i().kind === "image/svg+xml"}>
          <SvgItem svg={String(i().data)} />
        </Match>
      </Switch>
      <Show when={i().actions?.length}>
        <div class="pg-actions" part="actions">
          <For each={i().actions}>
            {(a) => (
              <button
                type="button"
                class="pg-action"
                part="action"
                data-pg-act="run"
                disabled={!props.onAction}
                onClick={(e) => props.onAction?.(a.id, a.args, e)}
              >
                {a.title}
              </button>
            )}
          </For>
        </div>
      </Show>
    </div>
  );
}
