/**
 * The framed embed's page (docs/plan.md D101): the script of `embed/index.html` in a built
 * directory (`embedPageDocument()` of `packages/build/site.ts`), `embed/page.js`, after `../element/define.js`;
 * `embed-build.ts` builds it as `cdn/embed-page.js`, and `paidia site --embed-page` copies it
 * there. It makes one `<paidia-playground>` from its URL's
 * fragment (`#language=…&code=…`, `readFragment`) and answers its parent's calls
 * (`embed-messages.ts`). A key of the fragment that it does not know is left out, with one console
 * warning for all of them; a known one with a wrong value shows a sentence that names it.
 *
 * - The code is foreign: it came from the framing page. So is the document of an address with no
 *   code, or the parent could run what the reader types in it. It runs on the reader's press of Run;
 *   the parent's `run()` is the site's call (`by: "site"`), which the kernel refuses with
 *   `foreign-code` until the reader has pressed Run on that text (D109); what they type
 *   after it carries that press (D115).
 * - It configures nothing: no remote (`remote="off"`), no base, no sandbox setting. The page
 *   runs at the default, whatever its fragment or a message says.
 * - It reads a message only when its `source` is `window.parent`, and after the first that reads
 *   as a call, only from that call's origin, to which it sends every answer and event. Before
 *   that it says nothing but `ready`, which holds only the table's version. A call from an opaque
 *   origin (`"null"`: a sandboxed frame, a `data:` page) is dropped with one warning: `postMessage`
 *   cannot name such an origin, and the events carry the reader's edits, so never `"*"`.
 * - It tells its height, as every event, only to the origin it pinned, and first when the parent has
 *   its first answer: the client drops an event that comes before.
 * - The toolbar is the address's, else Run and Stop. A stranger wrote it, so it places the controls of
 *   `PLACED` alone.
 * - The colours follow the reader's scheme or, where the framing page gives its `<iframe>` a `color-scheme`, that:
 *   the browser hands it on as the reader's. The address's `color-scheme` goes before both. It is one of two words.
 */
import type { RunResult } from "../data/snapshot.ts";
import { toolbarNames } from "../data/toolbar.ts";
import {
  type CallResult,
  type CallType,
  dropper,
  EMBED_VERSION,
  type EmbedEventDetail,
  type EmbedEventName,
  type EmbedMessage,
  type FragmentReading,
  readFragment,
  readMessage,
} from "./embed-messages.ts";
import type { PaidiaPlaygroundElement } from "./generated/elements.ts";

/** What a run comes to, as the parent is told: each output's status and error. */
function summary(result: RunResult): CallResult<"run"> {
  return {
    outputs: Object.fromEntries(
      Object.entries(result.outputs).map(([id, { status, error }]) => [
        id,
        { status, ...(error ? { error: told(error) } : {}) },
      ]),
    ),
  };
}

/**
 * A failure as the parent is told it. The kernel's words on foreign code name `loadText()`, which the
 * framing page does not have.
 */
function told(error: unknown): { code: string; message: string } {
  const { code, message } = (error ?? {}) as { code?: unknown; message?: unknown };
  return {
    code: typeof code === "string" && code !== "" ? code.slice(0, 64) : "error",
    message:
      code === "foreign-code"
        ? "the reader has to press Run for this code: they have not run it yet"
        : String(message ?? error).slice(0, 4000),
  };
}

/** What the page does for each call of the parent. */
export type PageCalls = {
  [K in CallType]: (message: EmbedMessage<K>) => Promise<CallResult<K>>;
};

/** What `channel` reads of a message event. */
export type ParentEvent = Pick<MessageEvent, "source" | "origin" | "data">;

/**
 * The channel to the parent window: `receive` takes each message event of the page's window,
 * `tell` sends an event once a call pinned the parent's origin. Calls are answered after `before`;
 * `answered` resolves once the first one is.
 */
export function channel(
  parent: Pick<Window, "postMessage">,
  calls: PageCalls,
  before: Promise<unknown>,
): {
  receive(event: ParentEvent): void;
  tell<N extends EmbedEventName>(name: N, detail: EmbedEventDetail<N>): void;
  answered: Promise<void>;
} {
  const warn = dropper("embed page");
  let origin: string | undefined;
  let next = 1;
  let first = () => {};
  const answered = new Promise<void>((resolve) => {
    first = resolve;
  });
  const send = (message: EmbedMessage<"result" | "error" | "event">) => {
    if (origin !== undefined) parent.postMessage(message, origin);
  };
  return {
    receive(event) {
      // Another window's message (the sandboxed frames') is not for this script.
      if (event.source !== parent) return;
      if (origin !== undefined && event.origin !== origin) {
        warn("a message from another origin than the parent's first");
        return;
      }
      const message = readMessage("parent", event.data);
      if (!message.ok) {
        warn(message.reason);
        return;
      }
      if (event.origin === "null") {
        warn(
          "a call from an opaque origin (a sandboxed frame, a data: page): the page answers only an origin it can name, so such a framing page cannot use embedFrame()",
        );
        return;
      }
      origin ??= event.origin;
      const { type, id } = message.message;
      const call = calls[type] as (message: EmbedMessage) => Promise<unknown>;
      before
        .then(() => call(message.message))
        .then(
          (value) => send({ type: "result", id, value }),
          (error: unknown) => send({ type: "error", id, ...told(error) }),
        )
        .then(() => first());
    },
    tell(name, detail) {
      send({ type: "event", id: next++, name, detail } as EmbedMessage<"event">);
    },
    answered,
  };
}

/**
 * What the frame shows in place of a playground it cannot make from its address. For whoever wrote
 * the address, and in English, as the errors' messages are. It names the key, never the value: a
 * stranger wrote that, and the reader would take it for this page's word.
 */
export function refusal({ key, problem }: Extract<FragmentReading, { ok: false }>): string {
  const what = {
    missing: `the address of this frame gives no “${key}”`,
    twice: `the address of this frame gives “${key}” twice`,
    value: `the address of this frame gives “${key}” a value it cannot have`,
  }[problem];
  return `No playground to show: ${what}.`;
}

/**
 * The built-in controls that an address may place. The others need what this page has not (tests,
 * hints, a session, a share link, a text beside it), and Reset would go back to the page's own text, which is empty.
 * `docs/framed-embed.md` lists them too.
 */
export const PLACED: readonly string[] = [
  "run",
  "stop",
  "edit",
  "undo",
  "redo",
  "format",
  "rename",
  "code-actions",
  "examples",
  "copy",
  "download",
  "expand",
  "pin",
  "step-back",
  "step",
  "step-to",
  "keymap",
  "wrap",
];

/** The toolbar of an address that says none: Reset has nothing to go back to. */
const STOCK = ["run", "stop"];

/** Names a stranger wrote, for the console: on one line, and no character that hides or turns text. */
function quoted(names: readonly string[]): string {
  return JSON.stringify(names)
    .replace(/[^ -~]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`)
    .slice(0, 200);
}

/** The page's code, a playground and a channel to the parent. */
function start(): void {
  const read = readFragment(location.hash);
  if (!read.ok) {
    const text = document.createElement("p");
    text.lang = "en";
    text.textContent = refusal(read);
    document.body.append(text);
    console.error(`embed page: ${text.textContent}`);
    return;
  }
  const { language, code, lang, editor, toolbar = "", "color-scheme": scheme } = read.value;
  const named = toolbar.split(/\s+/).filter((name) => name !== "");
  const words = ["default", "none", ...PLACED];
  const strange = named.filter((name) => !name.startsWith("-") && !words.includes(name));
  const left = [...read.unknown, ...strange];
  if (left.length > 0)
    console.warn(
      `embed page: left out what this page does not take in its address: ${quoted(left)}`,
    );
  if (lang !== undefined) document.documentElement.lang = lang;
  // The page is the playground: no margin around it. A constructed sheet, as the elements' own:
  // the page's policy allows no inline style.
  const sheet = new CSSStyleSheet();
  // `flow-root`: a margin inside counts for the height that the page tells.
  // The query, and not `light dark`: WebKit tells it alone what the framing page says of its `<iframe>`.
  const colours = scheme
    ? `:root{color-scheme:${scheme}}`
    : ":root{color-scheme:light}@media(prefers-color-scheme:dark){:root{color-scheme:dark}}";
  sheet.replaceSync(`${colours}body{margin:0;display:flow-root}`);
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  const element = document.createElement("paidia-playground") as PaidiaPlaygroundElement;
  element.setAttribute("language", language);
  element.setAttribute("remote", "off");
  if (editor !== undefined) element.setAttribute("editor", editor);
  // Never empty: the element would read none given, and draw its own default with Reset.
  const asked = toolbarNames(named, STOCK);
  const controls = asked.filter((name) => PLACED.includes(name));
  element.setAttribute(
    "toolbar",
    asked.length === 0 ? "none" : (controls.length > 0 ? controls : STOCK).join(" "),
  );
  element.setAttribute("load", "eager");
  document.body.append(element);
  const model = element.ready;
  // The document is foreign, with the fragment's code or with none, before any call is answered.
  const loaded = model.then((playground) => {
    playground.loadText(code ?? "", { provenance: "foreign" });
  });

  const parent = window.parent;
  if (parent === window) return;
  const calls: PageCalls = {
    run: async ({ output }) => summary(await element.run(output)),
    setCode: async ({ code: text }) => {
      (await model).loadText(text, { provenance: "foreign" });
      return null;
    },
    getCode: async () => element.value,
  };

  const { receive, tell, answered } = channel(parent, calls, loaded);
  addEventListener("message", receive);
  // The reader's edits, as the element's `input`; the parent's own `setCode` is not told back.
  element.addEventListener("playground-change", ({ detail }) => {
    if (detail.by === "reader") tell("input", { value: detail.code });
  });
  element.addEventListener("playground-items", ({ detail }) => {
    if (detail.final) tell("output", { output: detail.output, status: detail.status });
  });
  // The body is as high as what it holds, whatever the frame's height is.
  let told = 0;
  const height = new ResizeObserver(() => {
    const now = Math.ceil(document.body.getBoundingClientRect().height);
    if (now === told || now === 0) return;
    told = now;
    tell("resize", { height: now });
  });
  void answered.then(() => height.observe(document.body));
  parent.postMessage(
    { type: "ready", id: 0, version: EMBED_VERSION } satisfies EmbedMessage<"ready">,
    "*",
  );
}

// On the page; a test imports `channel` alone.
if (typeof document !== "undefined") start();
