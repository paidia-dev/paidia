/**
 * The page's side of the renderer frame (docs/plan.md D13): one visible
 * `<iframe sandbox="allow-scripts">` per item the page cannot draw itself.
 * The frame gets the renderer module and the item's data, and may tell the
 * page only its height, an item's action, and the document ranges it links
 * to (D53); all are checked, and links are rate-limited. A frame loads one document: one that
 * loads a second is removed and `onRemoved` says so (D105); the renderer runs in a frame nested
 * in it, whose navigations the frame's policy refuses. The page tells it
 * what is linked and marked now. `drawInFrame` is what a page calls (D111): it finds the
 * frame's document itself and takes the built-in renderer by name.
 */
import { type FrameTexts, listening } from "../frame/messages.ts";
import { expectedPolicy, policyMatches } from "../sandbox/frame/policy.ts";
import { HTML_RENDERER, type Links } from "../frame/render.ts";
import { SETTLE } from "../frame/settle.ts";
import { member } from "../protocol/freeze.ts";
import { range, type Range } from "../protocol/outputs.ts";
import {
  array,
  boolean,
  is,
  literal,
  number,
  object,
  optional,
  string,
  union,
  unknown,
} from "../protocol/schema.ts";
import type { CatalogView } from "./catalog.ts";
import { sink } from "./sink.ts";

const height = object(
  { type: literal("height"), value: number({ minimum: 0, maximum: 4000 }) },
  { strict: true },
);
const action = object(
  { type: literal("action"), id: string({ maxLength: 64 }), args: optional(unknown()) },
  { strict: true },
);
const link = object(
  {
    type: literal("link"),
    ranges: union([array(range, { maxItems: 64 }), literal(null)]),
    scroll: optional(boolean()),
  },
  { strict: true },
);

/** The most `link` messages a frame may send in a second; more are dropped. */
const LINKS_PER_SECOND = 30;

/**
 * The design tokens a renderer gets: the page's `--pg-*` custom properties, resolved by the view
 * that draws the item (it is in the page; the kernel reads no style). Other names, values that
 * are not the reader's own text and what passes 200 characters are not handed on. Frozen: the
 * reader is given the list itself.
 */
const TOKENS: readonly string[] = Object.freeze([
  "--pg-bg",
  "--pg-fg",
  "--pg-muted",
  "--pg-border",
  "--pg-code-bg",
  "--pg-accent",
  "--pg-error",
  "--pg-warning",
  "--pg-ok",
  "--pg-font",
  "--pg-font-mono",
  "--pg-radius",
]);

function tokensOf(read: Tokens | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  try {
    const given: unknown = read?.(TOKENS);
    for (const name of TOKENS) {
      const value = member(given, name);
      if (typeof value === "string" && value !== "") out[name] = value.slice(0, 200);
    }
  } catch {
    // A reader that throws, or a value whose getter does: the renderer gets no tokens.
    return {};
  }
  return out;
}

/**
 * The page's values of the design tokens `names` (`--pg-…`), where the item is shown: asked for
 * when the frame connects, so they are the page's as the renderer draws.
 */
type Tokens = (names: readonly string[]) => Readonly<Record<string, string>>;

/** The built-in renderer of `text/html`, as a module. */
const htmlRenderer = (): Blob => new Blob([HTML_RENDERER], { type: "text/javascript" });

/** A drawn item: tell its frame what is linked and marked now, or remove it. */
export interface Drawing {
  close(): void;
  links(links: Links): void;
}

/**
 * Draws one item in a renderer frame appended to `container`, once the catalogue gives the
 * frame's document (served, or inline, D88). `module` is a package's renderer, or
 * `"built-in"`: the renderer of `text/html`.
 */
export function drawInFrame(options: {
  container: HTMLElement;
  catalog: Pick<CatalogView, "rendererFrameSource">;
  module: Blob | "built-in";
  data: unknown;
  onAction?: (id: string, args?: unknown) => void;
  /** The frame links document ranges (null: none), as a hovered part of an output does (D53). */
  onLink?: (ranges: Range[] | null, scroll: boolean) => void;
  title?: string;
  /** What the frame says itself (D103), in the language of the view that shows it. */
  texts?: FrameTexts;
  /** The page's design tokens for the renderer, from the view that draws the item. */
  tokens?: Tokens;
  /** The page removed the frame: it loaded a second document, or reported another policy. */
  onRemoved?: () => void;
}): Drawing {
  const { catalog, module, ...rest } = options;
  let drawn: Drawing | undefined;
  let closed = false;
  let latest: Links = { linked: [], marked: [] };
  const ready = async () => {
    const frame = await catalog.rendererFrameSource();
    const fill = await documentOf(frame);
    if (closed) return;
    drawn = renderInFrame({
      ...rest,
      fill,
      module: module === "built-in" ? htmlRenderer() : module,
    });
    drawn.links(latest);
  };
  ready().catch((error: unknown) => {
    console.error("an output is not drawn, since its frame has no document:", error);
  });
  return {
    close: () => {
      closed = true;
      drawn?.close();
    },
    links: (links) => {
      latest = { linked: [...links.linked], marked: [...links.marked] };
      drawn?.links(latest);
    },
  };
}

/** Gives a renderer frame its document: served at a URL, or inline text (docs/plan.md D88). */
async function documentOf(
  frame: { url: string } | { srcdoc: string },
): Promise<(iframe: HTMLIFrameElement) => void> {
  // The source's own key, never a `url` on `Object.prototype`.
  if (Object.hasOwn(frame, "url")) {
    const { url } = frame as { url: string };
    return (iframe) => {
      iframe.src = url;
    };
  }
  const { setFrameDocument } = await sink.load();
  return (iframe) => setFrameDocument(iframe, (frame as { srcdoc: string }).srcdoc);
}

/** Draws one item in a renderer frame appended to `container`, on the frame document given. */
function renderInFrame(options: {
  container: HTMLElement;
  /** Gives the frame its document (`documentOf`). */
  fill: (iframe: HTMLIFrameElement) => void;
  module: Blob;
  data: unknown;
  onAction?: (id: string, args?: unknown) => void;
  /** The frame links document ranges (null: none), as a hovered part of an output does (D53). */
  onLink?: (ranges: Range[] | null, scroll: boolean) => void;
  title?: string;
  /** What the frame says itself (D103), in the language of the view that shows it. */
  texts?: FrameTexts;
  tokens?: Tokens;
  onRemoved?: () => void;
}): Drawing {
  const iframe = document.createElement("iframe");
  iframe.setAttribute("sandbox", "allow-scripts");
  iframe.setAttribute("title", options.title ?? "Output");
  iframe.className = "pg-render-frame";
  options.fill(iframe);
  // The frame's own document is its one load. The renderer runs one frame deeper and cannot
  // navigate this one, so another load is a navigation nothing of the framework makes: nothing
  // the page's policy lets through is trusted, so the frame goes (D105).
  let loads = 0;
  iframe.addEventListener("load", () => {
    if (++loads < 2) return;
    window.removeEventListener("message", onWindow);
    port?.close();
    iframe.remove();
    options.onRemoved?.();
  });
  let port: MessagePort | undefined;
  let latest: Links = { linked: [], marked: [] };
  let window0 = 0;
  let count = 0;
  const onWindow = (event: MessageEvent) => {
    if (port || event.source !== iframe.contentWindow || !is(listening, event.data)) return;
    // A renderer frame under another policy than its own gets nothing to draw (D105).
    if (!policyMatches("render", event.data.policy)) {
      console.error(
        `the renderer frame reports the policy "${event.data.policy.slice(0, 300)}", expected "${expectedPolicy("render")}" (its script hash apart): nothing is drawn in it`,
      );
      window.removeEventListener("message", onWindow);
      iframe.remove();
      options.onRemoved?.();
      return;
    }
    const channel = new MessageChannel();
    port = channel.port1;
    port.onmessage = (e: MessageEvent) => {
      if (is(height, e.data)) iframe.style.height = `${e.data.value}px`;
      else if (is(action, e.data)) options.onAction?.(e.data.id, e.data.args);
      else if (is(link, e.data)) {
        const now = Date.now();
        if (now - window0 >= 1000) {
          window0 = now;
          count = 0;
        }
        if (++count <= LINKS_PER_SECOND) options.onLink?.(e.data.ranges, e.data.scroll ?? false);
      }
    };
    iframe.contentWindow?.postMessage({ type: "connect", protocol: 1 }, "*", [channel.port2]);
    port.postMessage({
      type: "render",
      // The renderer's module, and after it what keeps the height from following the frame's own.
      module: new Blob([options.module, "\n;", SETTLE], { type: "text/javascript" }),
      data: options.data,
      tokens: tokensOf(options.tokens),
      ...(options.texts ? { texts: options.texts } : {}),
    });
    port.postMessage({ type: "links", ...latest });
  };
  window.addEventListener("message", onWindow);
  options.container.append(iframe);
  return {
    close: () => {
      window.removeEventListener("message", onWindow);
      port?.close();
      iframe.remove();
    },
    links: (links) => {
      latest = { linked: [...links.linked], marked: [...links.marked] };
      port?.postMessage({ type: "links", ...latest });
    },
  };
}
