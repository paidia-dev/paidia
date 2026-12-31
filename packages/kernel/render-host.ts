/**
 * The page's side of the renderer frame (docs/plan.md D13): one visible
 * `<iframe sandbox="allow-scripts">` per item the page cannot draw itself.
 * The frame gets the renderer module and the item's data, and may tell the
 * page only its height, an item's action, and the document ranges it links
 * to (D53); all are checked, and links are rate-limited. A frame loads one document: one that
 * loads a second is removed and `onRemoved` says so (D105); the renderer runs in a frame nested
 * in it, whose navigations the frame's policy refuses. One whose document never speaks (a 404, a header that
 * forbids framing it) is removed too, and the console says why (D226). The page tells it
 * what is linked and marked now. `drawInFrame` is what a page calls (D111): it finds the
 * frame's document itself and takes the built-in renderer by name. That one, of `text/html`, is told
 * its page again whenever something of it changes, and says what the page needs to know (D202). Like
 * it, the frame of a program's canvas has a port of its own (`canvas-host.ts`, D203): both are the
 * framework's modules, and a package's gets none.
 */
import { type FrameTexts, listening } from "../frame/messages.ts";
import { expectedPolicy, policyMatches } from "../sandbox/frame/policy.ts";
import {
  HIGHEST,
  HTML_RENDERER,
  MAX_PAGE_TITLE,
  type PageFacts,
  type PageState,
} from "../frame/html-renderer.ts";
import type { Links } from "../frame/render.ts";
import { SETTLE } from "../frame/settle.ts";
import { logOnce } from "../data/log-once.ts";
import { oneLine } from "../data/one-line.ts";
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
import { diagnoseSandbox } from "./diagnosis.ts";
import type { PackageIndex } from "./package-index.ts";
import { type PolicyWatch, watchPolicy } from "./policy.ts";
import { sink } from "./sink.ts";

const height = object(
  { type: literal("height"), value: number({ minimum: 0, maximum: HIGHEST }) },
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
/** What the built-in renderer says of a page it draws, on a port of its own (D202). */
const pageFacts = object(
  { title: string({ maxLength: MAX_PAGE_TITLE }), moves: boolean(), adapts: boolean() },
  { strict: true },
);
/** The reader pressed a link to a part of that page. */
const pageJump = object({ at: number({ minimum: 0, maximum: HIGHEST }) }, { strict: true });

/** How long the frame's document has to say that it listens: from the start, and once it has loaded, in ms. */
const LISTENS_MS = 10_000;
const LOADED_MS = 3_000;

/** The most `link` messages a frame may send in a second; more are dropped. */
const LINKS_PER_SECOND = 30;

const CHANGES_PER_SECOND = 20;
const HOT_SECONDS = 5;

/**
 * What a frame does with the heights its document tells (D202). A document whose height follows its own
 * height (`calc(600px - 100vh)`) changes it with every frame of the page, for good. A frame whose height
 * changed over `CHANGES_PER_SECOND` times a second for `HOT_SECONDS` seconds in a row keeps the larger of
 * what it had and what it is told. A second without many changes, or a gap of two seconds, starts the
 * count again (an accordion that slides open does not add up), and so does a new width of the frame
 * (the reader drags it) or `reset()`, which the page calls when the output is drawn anew.
 * `next` gives the height to set, if any.
 */
export function heightGate(): {
  next(value: number, now: number, width: number): number | undefined;
  reset(): void;
} {
  let since = 0;
  let changes = 0;
  let hot = 0;
  let held = false;
  let high = -1;
  let wide = -1;
  const reset = () => {
    hot = changes = 0;
    held = false;
  };
  return {
    reset,
    next(value, now, width) {
      if (width !== wide) {
        wide = width;
        reset();
      }
      if (value === high) return undefined;
      const gap = now - since;
      if (gap >= 1000) {
        hot = gap < 2000 && changes > CHANGES_PER_SECOND ? hot + 1 : 0;
        since = now;
        changes = 0;
      }
      changes++;
      if (hot >= HOT_SECONDS) held = true;
      if (held && value <= high) return undefined;
      high = value;
      return value;
    },
  };
}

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

/** A drawn item: tell its frame what is linked and marked now, or remove it. */
export interface Drawing {
  close(): void;
  links(links: Links): void;
  /** Asks for the `page` or the `state` again and shows it in place of the one shown; a package's renderer has none. */
  update(): void;
}

/** A module of the framework's own, which has a port to the page. */
export interface OwnRenderer {
  module: "own";
  /** Its source: `render({ port, ...state }, element)`. The page sends the whole state again on the port. */
  source: string;
  /** What it draws now, asked for when the frame connects and at each `update()`. */
  state: (tokens: Readonly<Record<string, string>>) => object;
  /** Something came on the port: it is checked there. */
  said: (data: unknown, iframe: HTMLIFrameElement) => void;
}

/** What draws the item: a package's renderer, the built-in one of `text/html` (D202), or another of ours. */
type Renderer =
  /** `policy`: the manifest's, for a module that compiles WebAssembly (D273). */
  | { module: Blob; data: unknown; policy?: "wasm" | undefined }
  | OwnRenderer
  | {
      module: "built-in";
      /** The page now, asked for when the frame connects and at each `update()`. */
      page: () => Omit<PageState, "tokens">;
      /** What the drawn page says of itself, whenever that changes. */
      onPage?: (facts: PageFacts) => void;
    };

/** What the frame of a package's renderer allows besides, if anything. */
const wasmOf = (renderer: Renderer): "wasm" | undefined =>
  "policy" in renderer ? renderer.policy : undefined;

/** What `drawInFrame` and `renderInFrame` both take. */
interface Common {
  container: HTMLElement;
  renderer: Renderer;
  onAction?: (id: string, args?: unknown) => void;
  /** The frame links document ranges (null: none), as a hovered part of an output does (D53). */
  onLink?: (ranges: Range[] | null, scroll: boolean) => void;
  /** The frame's name; a drawn page's own title goes before it. */
  title?: string;
  /** What the frame says itself (D103), in the language of the view that shows it. */
  texts?: FrameTexts;
  /** The page's design tokens for the renderer, from the view that draws the item. */
  tokens?: Tokens;
  /** Whether the page is light or dark there, and the colour behind the output, for a package's renderer. */
  look?: () => { readonly scheme: "light" | "dark"; readonly ground?: string | undefined };
  /** The page removed the frame: it loaded a second document, reported another policy, or never spoke. */
  onRemoved?: () => void;
}

/**
 * Draws one item in a renderer frame appended to `container`, once the package index gives the
 * frame's document (served, or inline, D88).
 */
export function drawInFrame(
  options: Common & { packages: Pick<PackageIndex, "rendererFrameSource"> },
): Drawing {
  const { packages, ...rest } = options;
  let drawn: Drawing | undefined;
  let closed = false;
  let latest: Links = { linked: [], marked: [] };
  const ready = async () => {
    const frame = await packages.rendererFrameSource(wasmOf(rest.renderer));
    const fill = await documentOf(frame);
    if (closed) return;
    drawn = renderInFrame({ ...rest, ...fill });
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
    update: () => drawn?.update(),
  };
}

/** The built-in renderer of `text/html` as a module with a port. `title`: the frame's name without the page's. */
function htmlRenderer(
  { page, onPage }: Extract<Renderer, { module: "built-in" }>,
  title: string,
): OwnRenderer {
  return {
    module: "own",
    source: HTML_RENDERER,
    state: (tokens): PageState => ({ ...page(), tokens }),
    said: (data, iframe) => {
      if (is(pageJump, data)) {
        // Not past the frame: the document says where it is, and it is not the page's to follow.
        iframe.style.scrollMarginTop = `${-Math.min(data.at, iframe.clientHeight)}px`;
        iframe.scrollIntoView();
        iframe.style.scrollMarginTop = "";
      }
      if (!is(pageFacts, data)) return;
      iframe.setAttribute("title", oneLine(data.title) || title);
      onPage?.(data);
    },
  };
}

/** A renderer frame's document: how a frame gets it, and its address if it has one. */
interface FrameDocument {
  fill: (iframe: HTMLIFrameElement) => void;
  url?: string;
}

/** Gives a renderer frame its document: served at a URL, or inline text (docs/plan.md D88). */
async function documentOf(frame: { url: string } | { srcdoc: string }): Promise<FrameDocument> {
  // The source's own key, never a `url` on `Object.prototype`.
  if (Object.hasOwn(frame, "url")) {
    const { url } = frame as { url: string };
    return {
      url,
      fill: (iframe) => {
        iframe.src = url;
      },
    };
  }
  const { setFrameDocument } = await sink.load();
  return { fill: (iframe) => setFrameDocument(iframe, (frame as { srcdoc: string }).srcdoc) };
}

/** Draws one item in a renderer frame appended to `container`, on the frame document given. */
function renderInFrame(options: Common & FrameDocument): Drawing {
  const title = oneLine(options.title ?? "") || "Output";
  const renderer =
    options.renderer.module === "built-in"
      ? htmlRenderer(options.renderer, title)
      : options.renderer;
  const iframe = document.createElement("iframe");
  iframe.setAttribute("sandbox", "allow-scripts");
  iframe.setAttribute("title", title);
  iframe.className = "pg-render-frame";
  // An empty frame is white, on a dark site too: ours is shown once it is drawn.
  if (renderer.module === "own") iframe.style.visibility = "hidden";
  options.fill(iframe);
  let silent: ReturnType<typeof setTimeout> | undefined;
  let policyWatch: PolicyWatch | undefined;
  /** The frame spoke, or is gone: nobody waits for it any more. */
  const settled = () => {
    clearTimeout(silent);
    policyWatch?.end();
    window.removeEventListener("message", onWindow);
  };
  const remove = () => {
    settled();
    port?.close();
    ownPort?.close();
    iframe.remove();
  };
  /** The document never spoke. Whether it is there and may be framed, the page finds by asking for it. */
  const mute = async () => {
    // Taken out of the page, or never in it: a browser loads no document for it.
    if (!iframe.isConnected) return;
    remove();
    options.onRemoved?.();
    logOnce(
      options.url === undefined
        ? new Error(
            "an output is not drawn: its inline frame said nothing, most likely since the page's Content-Security-Policy forbids it",
          )
        : await diagnoseSandbox(options.url),
    );
  };
  const listenWithin = (ms: number) => {
    clearTimeout(silent);
    silent = setTimeout(() => void mute(), ms);
  };
  // The frame's own document is its one load. The renderer runs one frame deeper and cannot
  // navigate this one, so another load is a navigation nothing of the framework makes: nothing
  // the page's policy lets through is trusted, so the frame goes (D105).
  let loads = 0;
  iframe.addEventListener("load", () => {
    if (++loads < 2) {
      // Chromium fires it after the frame's message, Firefox and WebKit before.
      if (!port) listenWithin(LOADED_MS);
      return;
    }
    remove();
    options.onRemoved?.();
  });
  let port: MessagePort | undefined;
  /** The port of a renderer of ours, and the state it was last told, as text. */
  let ownPort: MessagePort | undefined;
  let told = "";
  let latest: Links = { linked: [], marked: [] };
  let window0 = 0;
  let count = 0;
  const gate = heightGate();
  /** The state as it is now, or nothing if that is what the renderer was last told. */
  const state = (): object | undefined => {
    if (renderer.module !== "own") return undefined;
    const now = renderer.state(tokensOf(options.tokens));
    const text = JSON.stringify(now);
    if (text === told) return undefined;
    told = text;
    return now;
  };
  /** What the frame gets to draw, with what goes with it. */
  const drawing = () => {
    const type = "text/javascript";
    if (renderer.module !== "own")
      return {
        // After it, what keeps the height from following the frame's own.
        module: new Blob([renderer.module, "\n;", SETTLE], { type }),
        data: renderer.data,
        tokens: tokensOf(options.tokens),
        ...(options.look ? { look: options.look() } : {}),
        transfer: [],
      };
    const { port1, port2 } = new MessageChannel();
    ownPort = port1;
    port1.onmessage = (e: MessageEvent) => renderer.said(e.data, iframe);
    return {
      module: new Blob([renderer.source], { type }),
      data: { port: port2, ...state() },
      // They are in the page's state, and change with it.
      tokens: {},
      transfer: [port2],
    };
  };
  const onWindow = (event: MessageEvent) => {
    if (port || event.source !== iframe.contentWindow || !is(listening, event.data)) return;
    // A renderer frame under another policy than its own gets nothing to draw (D105).
    const kind = wasmOf(options.renderer) === "wasm" ? "render-wasm" : "render";
    if (!policyMatches(kind, event.data.policy)) {
      console.error(
        `the renderer frame reports the policy "${event.data.policy.slice(0, 300)}", expected "${expectedPolicy(kind)}" (its script hash apart): nothing is drawn in it`,
      );
      remove();
      options.onRemoved?.();
      return;
    }
    settled();
    const channel = new MessageChannel();
    port = channel.port1;
    port.onmessage = (e: MessageEvent) => {
      if (is(height, e.data)) {
        const next = gate.next(e.data.value, Date.now(), iframe.clientWidth);
        if (next !== undefined) iframe.style.height = `${next}px`;
        iframe.style.visibility = "";
      } else if (is(action, e.data)) options.onAction?.(e.data.id, e.data.args);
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
    const { transfer, ...given } = drawing();
    port.postMessage(
      { type: "render", ...given, ...(options.texts ? { texts: options.texts } : {}) },
      transfer,
    );
    port.postMessage({ type: "links", ...latest });
  };
  window.addEventListener("message", onWindow);
  if (options.url !== undefined)
    policyWatch = watchPolicy("frame-src", new URL(options.url, location.href), (advice) => {
      remove();
      options.onRemoved?.();
      logOnce(new Error(`the renderer frame ${options.url} did not open: ${advice}`));
    });
  listenWithin(LISTENS_MS);
  options.container.append(iframe);
  return {
    close: remove,
    update: () => {
      const now = ownPort && state();
      if (!now) return;
      ownPort?.postMessage(now);
      // New content: its height is its own.
      gate.reset();
    },
    links: (links) => {
      // The frame takes no message with more. A picture's area may link to thousands (D268).
      latest = { linked: links.linked.slice(0, 64), marked: links.marked.slice(0, 64) };
      port?.postMessage({ type: "links", ...latest });
    },
  };
}
