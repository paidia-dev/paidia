/**
 * The built-in renderer of `text/html` (docs/plan.md D13, D202): the source of the module that the
 * page's kernel hands the renderer frame (`kernel/render-host.ts`). It draws a web page. A whole
 * document keeps the attributes of `<html>` and `<body>` and the styles of its head; a fragment is
 * what a body holds. Scripts never run in it: they are taken out, and the frame's policy refuses any.
 *
 * It has a port of its own to the page, given with the first state, so the frame's script knows
 * nothing of it. The page says the whole state each time (`PageState`). The renderer changes the
 * document where the text changed, so the scroll position, what the reader filled in and an animation
 * that goes on stay as they are. It answers with what the page needs around the frame (`PageFacts`).
 *
 * The source is in parts, each with its comment out here: what is in a string, a reader downloads.
 */
import { SETTLE } from "./settle.ts";

/** What the page draws, and how. */
export interface PageState {
  html: string;
  /** The design tokens where the output is shown, `--pg-…`. */
  tokens: Record<string, string>;
  /** The colour scheme there: the document's own, unless it names one. */
  scheme: "light" | "dark";
  /** The colour behind the output; none where nothing around it has one. */
  ground?: string | undefined;
  /** The language of a text that names none, and the direction of a fragment. */
  lang: string;
  dir: "ltr" | "rtl";
  /** What moves by itself stands still. */
  paused: boolean;
}

/** What a drawn page says of itself. */
export interface PageFacts {
  /** Its `<title>`, at most `MAX_PAGE_TITLE` characters. */
  title: string;
  /** Something in it moves by itself for more than five seconds, or would if it were not paused. */
  moves: boolean;
  /** It has a viewport tag: it says that it follows the width of its window. */
  adapts: boolean;
}

export const MAX_PAGE_TITLE = 1000;

/**
 * Where the reader goes by a link to a part of the page, in pixels from the frame's top. Not every
 * browser lets a frame scroll the page around it.
 */
export interface PageJump {
  at: number;
}

/** The highest a renderer frame is, in CSS pixels. */
export const HIGHEST = 4000;

/**
 * A page may name its elements: an `<img name=body>` or a `<form name=title>` makes `document.body`,
 * `document.title` and every other member of a document, and a form's fields those of the form, an
 * element instead (the DOM lets a named element win over a built-in member, `LegacyOverrideBuiltIns`).
 * So each member the renderer uses is taken from its prototype once, before any page is in the
 * document, and called on the object. Nothing of the page's, a parsed document or a node of it, is
 * reached by its own name.
 */
const SAFE = `
const fn = (C, name) => {
  const f = C.prototype[name];
  return (on, ...args) => f.apply(on, args);
};
const get = (C, name) => {
  const g = Object.getOwnPropertyDescriptor(C.prototype, name).get;
  return (on) => g.call(on);
};
const attributes = get(Element, "attributes");
const hasAttribute = fn(Element, "hasAttribute");
const getAttribute = fn(Element, "getAttribute");
const removeAttribute = fn(Element, "removeAttribute");
const removeAttributeNode = fn(Element, "removeAttributeNode");
const setAttribute = fn(Element, "setAttribute");
const setAttributeNode = fn(Element, "setAttributeNode");
const closest = fn(Element, "closest");
const matches = fn(Element, "matches");
const boxOf = fn(Element, "getBoundingClientRect");
const scrollOn = fn(Element, "scrollBy");
const childNodes = get(Node, "childNodes");
const parentOf = get(Node, "parentElement");
const namespaceOf = get(Element, "namespaceURI");
const nodeName = get(Node, "nodeName");
const nodeType = get(Node, "nodeType");
const nodeValue = get(Node, "nodeValue");
const setNodeValue = (on, value) => Object.getOwnPropertyDescriptor(Node.prototype, "nodeValue").set.call(on, value);
const isEqual = fn(Node, "isEqualNode");
const appendChild = fn(Node, "appendChild");
const insertBefore = fn(Node, "insertBefore");
const removeChild = fn(Node, "removeChild");
const replaceChild = fn(Node, "replaceChild");
const rootOf = get(Document, "documentElement");
const headOf = get(Document, "head");
const bodyOf = get(Document, "body");
const titleOf = get(Document, "title");
const timelineOf = get(Document, "timeline");
const queryOne = fn(Document, "querySelector");
const queryAll = fn(Document, "querySelectorAll");
const animationsOf = fn(Document, "getAnimations");
const importNode = fn(Document, "importNode");
const byId = fn(Document, "getElementById");
const focusOn = fn(HTMLElement, "focus");
const pauseDrawing = fn(SVGSVGElement, "pauseAnimations");
const goOnDrawing = fn(SVGSVGElement, "unpauseAnimations");
const stopBanner = fn(HTMLMarqueeElement, "stop");
const startBanner = fn(HTMLMarqueeElement, "start");
`;

/**
 * Parsed inertly: a script in the text never runs, and a `<link>` is removed before it is in this
 * document, where WebKit and Firefox would open a connection for `rel=preconnect` whatever the policy says (D105).
 * A `<meta>` (refresh) and a `<base>` would navigate the frame or redirect what it loads; two metas are
 * read for what they say of the page. A document in `srcdoc` could hold all of these, so none is drawn.
 *
 * Nothing in the page has an address that a browser could go to. The policy of the frame around this one refuses
 * every navigation, but Chromium has connected to the host by then, and Firefox connects as the button of the
 * mouse goes down. A press cannot be stopped in every case: a browser follows a link in a disabled button and
 * tells nobody, and `<use>` draws a copy that works and that the page cannot look into. So the addresses go:
 * - A frame has none.
 * - A link has the empty script in its place: it is a link still, for the focus, a screen reader and `:link`, and
 *   a browser that follows it does nothing. An address that no browser can read had Chromium empty the page, and
 *   one within the document had Firefox open a tab. The address that was there is its `title`, but that of a file (`data:`)
 *   tells a reader nothing. A part of the page is in `data-pg-part`, for `FOLLOW`: no text of the page is in the script.
 * - What else has an `href` keeps it only where it names a part of the page. A picture's is the policy's to judge.
 * - No animation of SVG sets an `href`.
 */
const PARSE = `
const isLink = (node) => matches(node, "a, area") || namespaceOf(node) === "http://www.w3.org/1998/Math/MathML";
function unlink(page) {
  for (const node of queryAll(page, "[*|href]")) {
    const all = [...attributes(node)].filter((one) => one.localName === "href");
    if (isLink(node)) {
      // Of an SVG link's two, a browser goes to the one without a prefix.
      const to = (all.find((one) => one.name === "href") ?? all[0]).value.trim();
      for (const given of all) given.value = "javascript:";
      if (to[0] === "#") setAttribute(node, "data-pg-part", to);
      else if (to && !/^data:/i.test(to) && !hasAttribute(node, "title")) setAttribute(node, "title", to);
    } else if (!/^(fe)?image$/i.test(nodeName(node)))
      for (const given of all) if (given.value.trim()[0] !== "#") removeAttributeNode(node, given);
  }
  for (const node of queryAll(page, "[attributeName]"))
    if (/href/i.test(getAttribute(node, "attributeName"))) removeAttribute(node, "attributeName");
}
function parse(html) {
  const page = new DOMParser().parseFromString(html, "text/html");
  const adapts = queryOne(page, "meta[name=viewport i]") !== null;
  const schemes = queryOne(page, "meta[name=color-scheme i]")?.content ?? "";
  for (const node of queryAll(page, "link, meta, base, script")) removeChild(node.parentNode, node);
  for (const frame of queryAll(page, "iframe, frame, object, embed"))
    for (const name of ["srcdoc", "src", "data"]) removeAttribute(frame, name);
  unlink(page);
  return { page, adapts, schemes };
}`;

/**
 * `dress` gives an element that has the attributes of `was` those of `next`. What the reader changed
 * since (an open `<details>`) stays where the text did not change. An attribute goes over as a node:
 * the parser takes names that `setAttribute()` refuses.
 *
 * `patch` makes what `live` holds after its first `kept` nodes, drawn from `was`, what `next` holds. The
 * nodes that both begin and end with stay; between them, as many as before change where they are, and
 * any other number is drawn anew. A text that the reader may edit (`contenteditable`) can have
 * other nodes than were drawn: they go.
 */
const PATCH = `
const copy = (node) => importNode(document, node, true);
function dress(live, was, next) {
  for (const { name } of attributes(was)) if (!hasAttribute(next, name)) removeAttribute(live, name);
  for (const given of attributes(next))
    if (getAttribute(was, given.name) !== given.value) setAttributeNode(live, copy(given));
}
function rebuild(live, from, kept = 0) {
  for (const node of [...childNodes(live)].slice(kept)) removeChild(live, node);
  for (const node of childNodes(from)) appendChild(live, copy(node));
}
function patch(live, was, next, kept = 0) {
  const there = [...childNodes(live)].slice(kept);
  const before = [...childNodes(was)];
  const after = [...childNodes(next)];
  if (there.length !== before.length) return rebuild(live, next, kept);
  let start = 0;
  let old = before.length;
  let end = after.length;
  while (start < old && start < end && isEqual(before[start], after[start])) start++;
  while (start < old && start < end && isEqual(before[old - 1], after[end - 1])) old--, end--;
  if (old !== end) {
    for (const node of there.slice(start, old)) removeChild(live, node);
    for (const node of after.slice(start, end)) insertBefore(live, copy(node), there[old] ?? null);
    return;
  }
  for (let i = start; i < end; i++) {
    if (nodeName(before[i]) !== nodeName(after[i])) replaceChild(live, copy(after[i]), there[i]);
    else if (nodeType(after[i]) === Node.ELEMENT_NODE) {
      dress(there[i], before[i], after[i]);
      patch(there[i], before[i], after[i]);
    } else setNodeValue(there[i], nodeValue(after[i]));
  }
}`;

/**
 * `tell` holds what moves by itself while the state is `paused`, lets it go again after, and says the
 * page's facts when they changed. `held` has the animations that we paused: one that its own style
 * holds is not among them. An animation of a timeline of its own moves with the scroll. SVG's own
 * animations and `<marquee>` are not in the list of `getAnimations()`. A name says little of an element:
 * in `<math>` an `svg` is MathML's and has nothing to pause, so each is asked what it is. One that animates
 * no attribute moves nothing (`unlink` takes the name of an `href`). What one element
 * refuses keeps no other from standing still, and no fact from the page.
 */
const TELL = `
const held = new WeakSet();
const running = () =>
  animationsOf(document).filter(
    (a) => a.timeline === timelineOf(document) && (a.playState === "running" || held.has(a)),
  );
const clock = (text) => {
  if (text === "indefinite") return Infinity;
  const [, whole, unit] = /^\\s*(\\d+(?:\\.\\d+)?)(ms|s|min|h)?\\s*$/.exec(text ?? "") ?? [];
  if (whole) return parseFloat(whole) * { ms: 0.001, min: 60, h: 3600 }[unit] || parseFloat(whole);
  const parts = /^\\s*(?:(\\d+):)?(\\d+):(\\d+(?:\\.\\d+)?)\\s*$/.exec(text ?? "");
  return parts ? (+(parts[1] ?? 0) * 60 + +parts[2]) * 60 + +parts[3] : 0;
};
const span = (a) => {
  // An animation that begins when another ends or repeats goes on as long as the chain does.
  if (/\\.(end|repeat|begin)\\b/.test(getAttribute(a, "begin") ?? "")) return Infinity;
  const times = getAttribute(a, "repeatCount");
  return Math.max(
    clock(getAttribute(a, "dur")) * (times === "indefinite" ? Infinity : parseFloat(times) || 1),
    clock(getAttribute(a, "repeatDur")),
  );
};
const all = (selector, C) => [...queryAll(document, selector)].filter((one) => one instanceof C);
const each = (list, act) => {
  for (const one of list)
    try {
      act(one);
    } catch {}
};
let said = "";
function tell() {
  each(running(), (a) => {
    if (state.paused) held.add(a), a.pause();
    else if (held.delete(a)) a.play();
  });
  each(all("svg", SVGSVGElement), state.paused ? pauseDrawing : goOnDrawing);
  const banners = all("marquee", HTMLMarqueeElement);
  each(banners, state.paused ? stopBanner : startBanner);
  const facts = {
    title: titleOf(page).slice(0, ${MAX_PAGE_TITLE}),
    moves:
      banners.length > 0 ||
      running().some((a) => a.effect.getComputedTiming().activeDuration > 5000) ||
      all("animate[attributeName], animateMotion, animateTransform, animateColor[attributeName], set[attributeName]", SVGElement).some((a) => span(a) > 5),
    adapts,
  };
  const text = JSON.stringify(facts);
  if (text !== said) port.postMessage(facts);
  said = text;
}`;

/**
 * `paint` gives the document the tokens and the colour scheme. Its rule is the first of the document
 * and in a layer: any rule of the page's own wins over it, and none over it where it is marked
 * important. That it is where the page is for both schemes, which a browser would choose between by
 * the system and not by the page around. What the page's styles say of the scheme is asked without our
 * rule, and only when its text on that changed: its colours move meanwhile.
 *
 * The browser gives a dark document in a light one a ground, and the renderer document around this one
 * is light. So on a dark page a dark document that sets no ground gets the one behind the output. On
 * paper all is light.
 */
const PAINT = `
const one = (text) => /light/.test(text) !== /dark/.test(text);
let named = "normal";
let asked;
function paint({ html, tokens, scheme, ground }) {
  for (const [name, value] of Object.entries(tokens)) root.style.setProperty(name, value);
  const says = root.className + String(html.match(/color-scheme[^;}"']*/gi));
  if (says !== asked) {
    style.textContent = "";
    named = getComputedStyle(root).colorScheme;
    asked = says;
  }
  const own = one(schemes) ? (/dark/.test(schemes) ? "dark" : "light") : scheme;
  const force = named !== "normal" && !one(named) ? "!important" : "";
  const { backgroundColor, backgroundImage } = getComputedStyle(body);
  const under =
    ground &&
    scheme === "dark" &&
    /dark/.test(one(named) ? named : own) &&
    backgroundColor === "rgba(0, 0, 0, 0)" &&
    backgroundImage === "none"
      ? ";background:" + ground
      : "";
  const text = "@media screen{@layer{:root{color-scheme:" + own + force + under + "}}}";
  if (style.textContent !== text) style.textContent = text;
}`;

/**
 * `show` draws a state. A page that names no unit of the window's height follows its content again
 * (`settle.ts`). A whole document that names no direction is written from left to right, as in any
 * browser.
 */
const SHOW = `
function show(next) {
  const { html, lang, dir } = next;
  if (html !== state.html) {
    const made = parse(html);
    if (!/\\d[sld]?v(h|b|min|max)/i.test(html)) release();
    const was = page;
    try {
      dress(root, rootOf(was), rootOf(made.page));
      dress(body, bodyOf(was), bodyOf(made.page));
      patch(head, headOf(was), headOf(made.page), kept);
      patch(body, bodyOf(was), bodyOf(made.page));
    } catch {
      // Whatever the page holds, what it says is drawn: anew, where it could not be patched.
      rebuild(head, headOf(made.page), kept);
      rebuild(body, bodyOf(made.page));
    }
    ({ page, adapts, schemes } = made);
  }
  const given = rootOf(page);
  if (!hasAttribute(given, "lang")) root.lang = lang;
  if (!hasAttribute(given, "dir"))
    root.dir = /<(!doctype|html|head|body)\\b/i.test(html) ? "ltr" : dir;
  state = next;
  paint(next);
  tell();
}`;

/**
 * A link to a part of the page scrolls to it (`PageJump`). Each box that scrolls is scrolled until the place
 * is at its top, from the inside out, the document last. `scrollIntoView()` would also scroll the page around
 * the frame, and in a browser that gives the frame a process of its own that comes after the page went where
 * `PageJump` says.
 *
 * No other link has an address to go to (`PARSE`), but for one that the reader pasted into a text of the page's
 * that they may edit: the press on it is stopped here.
 */
const FOLLOW = `
const follow = (event) => {
  const { target } = event;
  const link = target instanceof Element && closest(target, "a[*|href], area[*|href], math[*|href], math [*|href]");
  if (!link) return;
  event.preventDefault();
  const to = getAttribute(link, "data-pg-part");
  if (event.type !== "click" || !to) return;
  // The text as it stands, then decoded, as a browser looks for it.
  let place = byId(document, to.slice(1));
  if (!place)
    try {
      place = byId(document, decodeURIComponent(to.slice(1)));
    } catch {}
  place ||= to === "#" || to === "#top" ? root : null;
  if (!place) return;
  const px = (text) => parseFloat(text) || 0;
  const { scrollMarginTop } = getComputedStyle(place);
  for (let box = place === root ? root : parentOf(place); box; box = parentOf(box)) {
    const { overflowY, scrollPaddingTop } = getComputedStyle(box);
    if (box !== root && overflowY === "visible") continue;
    const at = boxOf(place);
    const seen = box === root ? { top: 0, left: 0, right: innerWidth } : boxOf(box);
    const top = at.top - seen.top - px(scrollMarginTop) - px(scrollPaddingTop);
    // Sideways only as far as it takes to see it.
    const left = Math.min(at.left - seen.left, Math.max(at.right - seen.right, 0));
    scrollOn(box, { top, left, behavior: "instant" });
  }
  try {
    focusOn(place, { preventScroll: true });
  } catch {}
  port.postMessage({ at: Math.min(Math.max(boxOf(place).top, 0), ${HIGHEST}) });
};
for (const name of ["click", "auxclick"]) document.addEventListener(name, follow);`;

/**
 * The module. The frame's own script and the element it gives a renderer go, so the page has its body
 * to itself. Animations that begin or end together are looked at once.
 */
export const HTML_RENDERER = `
${SAFE}
const release = ${SETTLE};
const root = document.documentElement;
const { head, body } = document;
const style = document.createElement("style");
head.append(style);
const kept = childNodes(head).length;
let port;
let state = { html: "" };
let adapts = false;
let schemes = "";
${PARSE}
let { page } = parse("");
${PATCH}
${TELL}
${PAINT}
${SHOW}
${FOLLOW}
let soon = 0;
for (const name of ["animationstart", "animationend", "animationcancel"])
  document.addEventListener(name, () => {
    soon ||= requestAnimationFrame(() => {
      soon = 0;
      tell();
    });
  });
export function render(data) {
  const { port: own, ...first } = data;
  port = own;
  port.onmessage = (event) => typeof event.data?.html === "string" && show(event.data);
  body.replaceChildren();
  show(first);
}
`;
