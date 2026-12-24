import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as client from "./embed-frame.ts";
import { EmbedError, type EmbedFrame, embedFrame } from "./embed-frame.ts";

const PAGE = "https://play.example";
const READY = { type: "ready", id: 0, version: 1 };

/** The framing page's window: its `message` events, and the frame's window that posts them. */
let page: EventTarget;
let sent: { message: { type: string; id: number; code?: string }; origin: string }[];
let frameWindow: { postMessage(message: never, origin: string): void };
let warnings: string[];

beforeEach(() => {
  page = new EventTarget();
  sent = [];
  warnings = [];
  frameWindow = { postMessage: (message, origin) => sent.push({ message, origin }) };
  vi.stubGlobal("addEventListener", page.addEventListener.bind(page));
  vi.stubGlobal("removeEventListener", page.removeEventListener.bind(page));
  vi.spyOn(console, "warn").mockImplementation((text: string) => warnings.push(text));
  // The framing page's document, whose frames post to `sent`.
  vi.stubGlobal("Element", Object);
  vi.stubGlobal("document", {
    baseURI: "https://site.example/",
    documentElement: { lang: "" },
    createElement: frame,
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const frame = () =>
  ({ contentWindow: frameWindow, remove: vi.fn() }) as unknown as HTMLIFrameElement;

/** A handle on a frame of the page, as a framing page makes one. */
const handleOf = (): EmbedFrame =>
  embedFrame({ append() {} } as unknown as Element, { page: PAGE, language: "echo" });

/** A message to the framing page, from `source` at `origin`. */
function post(data: unknown, origin = PAGE, source: unknown = frameWindow): void {
  page.dispatchEvent(Object.assign(new Event("message"), { data, origin, source }));
}

/** The page's answer to the last call sent. */
const answer = (value: unknown) => post({ type: "result", id: sent.at(-1)?.message.id, value });

/** A handle whose page said `ready` and answered the handshake. */
async function opened(): Promise<EmbedFrame> {
  const handle = handleOf();
  post(READY);
  answer("code");
  await handle.ready;
  return handle;
}

describe("the framed embed's client (D101)", () => {
  it("offers embedFrame() and EmbedError: a handle has no constructor a page can call (D158)", () => {
    expect(Object.keys(client).sort()).toEqual(["EmbedError", "embedFrame"]);
  });

  it("sends nothing before ready; ready pins the page's origin and a first call pins its own", async () => {
    const handle = handleOf();
    const code = handle.getCode();
    expect(sent).toEqual([]);
    post(READY);
    // The handshake, to the pinned origin, never `*`.
    expect(sent).toEqual([{ message: { type: "getCode", id: 1 }, origin: PAGE }]);
    answer("first");
    await handle.ready;
    expect(sent.at(-1)).toEqual({ message: { type: "getCode", id: 2 }, origin: PAGE });
    answer("x");
    expect(await code).toBe("x");
  });

  it("reads only its frame's window, and only the origin of the page's URL", async () => {
    const handle = await opened();
    const changes: unknown[] = [];
    handle.addEventListener("input", (event) => changes.push(event.detail));
    const change = { type: "event", id: 7, name: "input", detail: { value: "v" } };
    // Another window's message is for someone else: dropped without a word.
    post(change, PAGE, {});
    post(change, PAGE, null);
    expect(warnings).toEqual([]);
    post(change, "https://evil.example");
    post(change, "https://evil.example");
    expect(warnings).toEqual([
      "embed-frame: dropped a message from another origin than the page's",
    ]);
    post(change);
    expect(changes).toEqual([{ value: "v" }]);
  });

  it("fails the handshake and every waiting call when the frame is on another origin, or speaks another version", async () => {
    const moved = handleOf();
    const waiting = moved.getCode();
    // A redirect took the frame elsewhere: its first word comes from there.
    post(READY, "https://elsewhere.example");
    await expect(moved.ready).rejects.toMatchObject({ code: "origin" });
    await expect(waiting).rejects.toMatchObject({ code: "origin" });
    await expect(moved.getCode()).rejects.toMatchObject({ code: "origin" });
    const old = handleOf();
    const run = old.run();
    post({ ...READY, version: 2 });
    await expect(old.ready).rejects.toMatchObject({ code: "version" });
    await expect(run).rejects.toMatchObject({ code: "version" });
    // Nothing was sent to either page.
    expect(sent).toEqual([]);
  });

  it("drops an unknown type, a wrong shape, a call's message and an answer to no call, once per reason", async () => {
    const handle = await opened();
    const value = handle.getCode();
    const id = sent.at(-1)?.message.id;
    post({ type: "configure", id: 9 });
    post({ type: "configure", id: 10 });
    post({ type: "event", id: 9, name: "input", detail: { value: 1 } });
    post({ type: "run", id: 9 });
    post({ type: "result", id: 99, value: "x" });
    post(READY);
    // A wrong answer is dropped: the call waits for a right one.
    post({ type: "result", id, value: 1 });
    post({ type: "result", id, value: "right" });
    // A second answer to the same id answers no call.
    post({ type: "result", id, value: "again" });
    expect(await value).toBe("right");
    expect(warnings).toEqual([
      "embed-frame: dropped a message of no known type",
      "embed-frame: dropped a message of type event of the wrong shape",
      "embed-frame: dropped a message of type run from the wrong side",
      "embed-frame: dropped an answer to no call",
      "embed-frame: dropped a second ready",
      "embed-frame: dropped an answer to getCode of the wrong shape",
    ]);
  });

  it("rejects a refused call with the page's code, and one unanswered after its timeout", async () => {
    const handle = await opened();
    const run = handle.run();
    post({
      type: "error",
      id: sent.at(-1)?.message.id,
      code: "foreign-code",
      message: "press Run",
    });
    await expect(run).rejects.toMatchObject({ name: "EmbedError", code: "foreign-code" });
    // A code of a newer page's, or one that is the client's to say, is `error`.
    for (const code of ["of-a-newer-page", "closed"]) {
      const failed = handle.getCode();
      post({ type: "error", id: sent.at(-1)?.message.id, code, message: "why" });
      await expect(failed).rejects.toMatchObject({ code: "error", message: "why" });
    }
    const ran = handle.run();
    const failure = { code: "of-a-newer-page", message: "why" };
    answer({ outputs: { run: { status: "failed", error: failure }, check: { status: "ok" } } });
    expect(await ran).toEqual({
      outputs: {
        run: { status: "failed", error: { ...failure, code: "error" } },
        check: { status: "ok" },
      },
    });
    vi.useFakeTimers();
    const slow = handle.setCode("x", { timeoutMs: 50 });
    expect(sent.at(-1)?.message).toEqual({
      type: "setCode",
      id: sent.at(-1)?.message.id,
      code: "x",
    });
    vi.advanceTimersByTime(50);
    await expect(slow).rejects.toMatchObject({ code: "timeout" });
    await expect(handle.getCode({ timeoutMs: 0 })).rejects.toThrow(TypeError);
    // `run(output)` as the element's; an id no manifest could hold is refused before it is sent.
    void handle.run(["run", "check"]);
    expect(sent.at(-1)?.message).toMatchObject({ type: "run", output: ["run", "check"] });
    await expect(handle.run("Not An Id")).rejects.toThrow(TypeError);
  });

  it("times each call from when it is made, sent or not: a page that never says ready ends them too", async () => {
    vi.useFakeTimers();
    const mute = handleOf();
    const quick = mute.getCode({ timeoutMs: 50 });
    const slow = mute.run(undefined, { timeoutMs: 200 });
    vi.advanceTimersByTime(50);
    await expect(quick).rejects.toMatchObject({ code: "timeout" });
    vi.advanceTimersByTime(150);
    await expect(slow).rejects.toMatchObject({ code: "timeout" });
    expect(sent).toEqual([]);
    // `ready` itself fails 10 s after embedFrame(): a wrong URL, a directory without the page.
    const waiting = mute.getCode({ timeoutMs: 60_000 });
    vi.advanceTimersByTime(9_750);
    await expect(Promise.race([mute.ready, Promise.resolve("pending")])).resolves.toBe("pending");
    vi.advanceTimersByTime(50);
    await expect(mute.ready).rejects.toMatchObject({ code: "timeout" });
    await expect(waiting).rejects.toMatchObject({ code: "timeout" });
  });

  it("fails every waiting call with the handshake's timeout, and what waits when disposed of", async () => {
    vi.useFakeTimers();
    const silent = handleOf();
    const waiting = silent.getCode({ timeoutMs: 60_000 });
    post(READY);
    vi.advanceTimersByTime(10_000);
    await expect(silent.ready).rejects.toMatchObject({ code: "timeout" });
    await expect(waiting).rejects.toMatchObject({ code: "timeout" });
    const handle = handleOf();
    const pending = handle.getCode();
    handle.dispose();
    await expect(pending).rejects.toBeInstanceOf(EmbedError);
    await expect(handle.ready).rejects.toMatchObject({ code: "closed" });
    expect(handle.frame.remove).toHaveBeenCalled();
    // It no longer listens.
    post(READY);
    expect(sent).toHaveLength(1);
    const open = await opened();
    const sentCall = open.getCode();
    open.dispose();
    await expect(sentCall).rejects.toMatchObject({ code: "closed" });
  });
});

describe("embedFrame", () => {
  class FakeElement {
    children: unknown[] = [];
    append(child: unknown) {
      this.children.push(child);
    }
  }
  let host: FakeElement;

  beforeEach(() => {
    host = new FakeElement();
    vi.stubGlobal("Element", FakeElement);
    vi.stubGlobal("document", {
      baseURI: "https://site.example/docs/",
      documentElement: { lang: "fr" },
      querySelector: (selector: string) => (selector === "#here" ? host : null),
      createElement: () => ({ title: "", src: "", contentWindow: null }),
    });
  });

  it("makes a frame of the page with the language and the code in its fragment, and no sandbox attribute", () => {
    const handle = embedFrame("#here", {
      page: "../play/embed/",
      language: "echo",
      code: 'echo "hi"',
    });
    expect(host.children).toEqual([handle.frame]);
    expect(handle.frame).toEqual({
      title: "echo",
      src: "https://site.example/play/embed/#language=echo&code=echo+%22hi%22&lang=fr",
      contentWindow: null,
    });
  });

  it("throws a TypeError that names a wrong argument", () => {
    const wrong: [Element | string, Parameters<typeof embedFrame>[1], RegExp][] = [
      ["#nowhere", { page: PAGE, language: "echo" }, /target/],
      ["#here", { page: "javascript:alert(1)", language: "echo" }, /options\.page/],
      ["#here", { page: "http://[", language: "echo" }, /options\.page/],
      ["#here", { page: PAGE, language: "a b" }, /options\.language/],
      ["#here", { page: PAGE, language: "echo", lang: "--" }, /options\.lang/],
      ["#here", { page: PAGE, language: "echo", toolbar: "Run!" }, /options\.toolbar/],
      ["#here", { page: PAGE, language: "echo", maxHeight: 0 }, /options\.maxHeight/],
      ["#here", { page: PAGE, language: "echo", code: 1 as unknown as string }, /options\.code/],
    ];
    for (const [target, options, message] of wrong)
      expect(() => embedFrame(target, options)).toThrow(message);
    expect(host.children).toEqual([]);
  });

  it("leaves out a document language the page would refuse, and pins the page URL's origin", () => {
    for (const lang of ["en_US", "x-pirate", ""]) {
      vi.stubGlobal("document", { ...document, documentElement: { lang } });
      const handle = embedFrame(host as unknown as Element, { page: PAGE, language: "echo" });
      expect(handle.frame.src).toBe(`${PAGE}/#language=echo`);
    }
  });
});
