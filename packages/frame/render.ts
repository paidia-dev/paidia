/**
 * The renderer frame's script (docs/plan.md D13). A page loads the renderer
 * document in an `<iframe sandbox="allow-scripts">` for each item of a kind
 * it cannot draw itself: `text/html`, or a package's own kind with a
 * renderer module. The frame's policy allows no network, no eval and no
 * WebAssembly; styles inside it are free, since nothing there is the page's.
 *
 * The renderer runs one frame deeper: the renderer document holds a nested
 * `<iframe sandbox="allow-scripts">` and gives it a copy of itself, marked
 * (`data-renderer`), as its document. The renderer document's policy
 * (`default-src 'none'`) refuses every navigation of the nested frame (a meta
 * refresh, a `location` set, a link clicked), and a sandboxed frame cannot
 * navigate its parent; the nested document is another opaque origin, so it
 * reaches nothing of the renderer document.
 *
 * The renderer document tells the page it is listening once the nested one is,
 * and hands the page's port on unopened. The nested document takes one `connect`
 * with that port, then one `render` message: `{ module: Blob, data, tokens, texts? }`.
 * It imports the module from a blob: URL and calls its `render(data, element, host)`.
 * It tells the page only its height, an item's actions, and the document ranges it
 * links to (D53); the page tells it the ranges linked and marked now (`links`).
 */
import { range, type Range } from "../protocol/outputs.ts";
import {
  array,
  instance,
  is,
  literal,
  object,
  optional,
  record,
  string,
  unknown,
} from "../protocol/schema.ts";
import { FRAME_PROTOCOL, frameTexts, listening, policyOf } from "./messages.ts";

const connect = object(
  { type: literal("connect"), protocol: literal(FRAME_PROTOCOL) },
  { strict: true },
);
const renderMessage = object(
  {
    type: literal("render"),
    module: instance(Blob, "Blob"),
    data: unknown(),
    tokens: record(string({ maxLength: 200 })),
    texts: optional(frameTexts),
  },
  { strict: true },
);

/** What the page links now: the ranges a hovered part of any output links to, and the page's marks. */
export interface Links {
  linked: Range[];
  marked: Range[];
}

const linksMessage = object(
  {
    type: literal("links"),
    linked: array(range, { maxItems: 64 }),
    marked: array(range, { maxItems: 64 }),
  },
  { strict: true },
);

export interface Host {
  tokens: Record<string, string>;
  action(id: string, args?: unknown): void;
  resize(): void;
  /**
   * Links document ranges, as hovering a part of an output does: the editor
   * and every output mark them; null when the pointer leaves. With `scroll`,
   * the editor scrolls to the first (D53).
   */
  link(ranges: Range[] | null, options?: { scroll?: boolean }): void;
  /** Calls `handler` with what is linked and marked now, and again whenever it changes. */
  onLinks(handler: (links: Links) => void): void;
}

/**
 * WebRTC is outside Content-Security-Policy in every engine (D105): a renderer that builds
 * an RTCPeerConnection sends STUN requests to any address. The frame's policy refuses workers
 * (`worker-src 'none'`) and windows, and a frame nested in a sandboxed one is another opaque
 * origin, so the renderer has no pristine constructor to take: removing them here, before its
 * module is imported, closes the channel.
 */
export function closeWebRtc(frame: Window): void {
  for (const name of [
    "RTCPeerConnection",
    "webkitRTCPeerConnection",
    "mozRTCPeerConnection",
    "RTCDataChannel",
    "RTCIceTransport",
  ])
    try {
      delete (frame as unknown as Record<string, unknown>)[name];
    } catch {
      // Not configurable: nothing more can be done from here.
    }
}

/** The attribute that marks the nested document, the one that draws. */
const MARK = "data-renderer";

export function serveRenderer(frame: Window): void {
  if (frame.origin !== "null" || frame.parent === frame) return;
  closeWebRtc(frame);
  if (frame.document.documentElement.hasAttribute(MARK)) draw(frame);
  else hold(frame);
}

/**
 * The nested document: the renderer document's own policy and script, marked. Built as nodes,
 * so the script's text is the same and its hash still the one the policy pins.
 */
function nestedDocument(doc: Document, policy: string, code: string): string {
  const nested = doc.implementation.createHTMLDocument("");
  nested.documentElement.lang = "en";
  nested.documentElement.setAttribute(MARK, "");
  const charset = nested.createElement("meta");
  charset.setAttribute("charset", "utf-8");
  const csp = nested.createElement("meta");
  csp.httpEquiv = "Content-Security-Policy";
  csp.content = policy;
  nested.head.prepend(charset, csp);
  const script = nested.createElement("script");
  script.text = code;
  nested.body.append(script);
  return `<!doctype html>${nested.documentElement.outerHTML}`;
}

/**
 * The renderer document: gives its nested frame the nested document, and the page's port to it
 * once both are there. Only the page's `connect` and the nested document's `listening`, under
 * this document's policy, are taken; nothing else is read.
 */
function hold(frame: Window): void {
  const doc = frame.document;
  const nested = doc.querySelector("iframe");
  const code = doc.querySelector("script")?.text;
  if (nested?.getAttribute("sandbox") !== "allow-scripts" || !code) return;
  const page = frame.parent;
  const policy = policyOf(doc);
  let port: MessagePort | undefined;
  let connected = false;
  let ready = false;
  const handOn = () => {
    if (!port || !ready) return;
    nested.contentWindow?.postMessage({ type: "connect", protocol: FRAME_PROTOCOL }, "*", [port]);
    port = undefined;
  };
  frame.addEventListener("message", (event: MessageEvent) => {
    if (event.source === page && !connected) {
      if (!is(connect, event.data) || event.ports.length !== 1) return;
      connected = true;
      port = event.ports[0] as MessagePort;
      handOn();
    } else if (event.source === nested.contentWindow && !ready) {
      if (!is(listening, event.data) || event.data.policy !== policy) return;
      ready = true;
      handOn();
      page.postMessage({ type: "listening", protocol: FRAME_PROTOCOL, policy }, "*");
    }
  });
  // It fills this document's window, whose size the page sets (D149).
  doc.body.style.margin = "0";
  Object.assign(nested.style, { display: "block", border: "0", width: "100%", height: "100vh" });
  nested.srcdoc = nestedDocument(doc, policy, code);
}

/** The nested document: takes the page's port and draws the item. */
function draw(frame: Window): void {
  const parent = frame.parent;
  let port: MessagePort | undefined;
  let rendered = false;

  const height = () => {
    const h = Math.ceil(frame.document.documentElement.getBoundingClientRect().height);
    port?.postMessage({ type: "height", value: Math.min(Math.max(h, 16), 4000) });
  };

  let links: Links = { linked: [], marked: [] };
  const linkHandlers: ((links: Links) => void)[] = [];

  const onPage = async (event: MessageEvent) => {
    if (is(linksMessage, event.data)) {
      links = { linked: event.data.linked, marked: event.data.marked };
      for (const handler of linkHandlers) handler(links);
      return;
    }
    if (rendered || !is(renderMessage, event.data)) return;
    rendered = true;
    const { module, data, tokens, texts } = event.data;
    const root = frame.document.documentElement;
    for (const [name, value] of Object.entries(tokens))
      if (/^--pg-[a-z0-9-]+$/.test(name)) root.style.setProperty(name, value);
    const element = frame.document.createElement("div");
    // The page's words for the frame, in their own language (D103).
    if (texts) {
      element.lang = texts.lang;
      element.dir = texts.dir;
    }
    frame.document.body.append(element);
    const host: Host = {
      tokens,
      action: (id, args) => port?.postMessage({ type: "action", id: String(id), args }),
      resize: height,
      link: (ranges, options) =>
        port?.postMessage({
          type: "link",
          ranges: ranges === null ? null : [...ranges],
          ...(options?.scroll ? { scroll: true } : {}),
        }),
      onLinks: (handler) => {
        linkHandlers.push(handler);
        handler(links);
      },
    };
    const url = URL.createObjectURL(module);
    try {
      const mod = (await import(/* @vite-ignore */ url)) as {
        render?: (data: unknown, element: HTMLElement, host: Host) => unknown;
      };
      if (typeof mod.render !== "function") throw new Error("the renderer exports no render()");
      await mod.render(data, element, host);
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error);
      element.textContent = (
        texts?.couldNotDraw ?? "This output could not be drawn: {message}"
      ).replace("{message}", () => why);
    } finally {
      URL.revokeObjectURL(url);
    }
    new ResizeObserver(height).observe(frame.document.documentElement);
    height();
  };

  frame.addEventListener("message", (event: MessageEvent) => {
    if (port || event.source !== parent) return;
    if (!is(connect, event.data) || event.ports.length !== 1) return;
    port = event.ports[0] as MessagePort;
    port.onmessage = (e) => void onPage(e);
  });
  parent.postMessage(
    { type: "listening", protocol: FRAME_PROTOCOL, policy: policyOf(frame.document) },
    "*",
  );
}

/**
 * The built-in renderer for `text/html`: the HTML set inside the renderer
 * frame, where its scripts never run and it can reach nothing; its `<link>`s, `<meta>`s and
 * `<base>`s are dropped (a `<meta http-equiv=refresh>` would navigate the frame to any host).
 * Handed to the frame as a module's source.
 */
export const HTML_RENDERER = `export function render(data, element) {
  // Parsed inertly, in a template: a <link> is removed before it is in the document, where
  // WebKit would open a connection for rel=preconnect whatever the policy says (D105); a <meta>
  // (refresh) and a <base> would navigate the frame or redirect what it loads.
  const template = document.createElement("template");
  template.innerHTML = typeof data === "string" ? data : "";
  for (const node of template.content.querySelectorAll("link, meta, base")) node.remove();
  element.append(template.content);
}
`;
