/**
 * The page's side of the frame with a frame that says what it likes: what it gets for a worker's lazy files
 * (docs/plan.md D189), and when it counts as gone (D231). The frame's own side is in `packages/frame/frame.test.ts`.
 */
import { afterEach, expect, it, vi } from "vitest";
import { expectedPolicy } from "../sandbox/frame/policy.ts";
import { FrameWatch } from "./engine/alive.ts";
import { openFrame } from "./sandbox.ts";

afterEach(() => void vi.unstubAllGlobals());

/** An open frame: its launcher, the frame's end of the port, and what the page said on it. */
async function opened() {
  const heard: { type: string; worker: string; path?: string; message?: string; id?: number }[] =
    [];
  let port: MessagePort | undefined;
  const taken: (() => void)[] = [];
  const contentWindow = {
    postMessage(_message: unknown, _target: string, [given]: [MessagePort]) {
      port = given;
      given.onmessage = (event: MessageEvent) => heard.push(event.data);
    },
  };
  const iframe = {
    contentWindow: contentWindow as object | null,
    ...{ setAttribute() {}, addEventListener() {}, remove() {} },
  };
  vi.stubGlobal("document", { createElement: () => iframe });
  vi.stubGlobal(
    "MutationObserver",
    class {
      constructor(changed: () => void) {
        taken.push(changed);
      }
      observe() {}
      disconnect() {}
    },
  );
  let listener: ((event: object) => void) | undefined;
  vi.stubGlobal("window", {
    addEventListener(_type: string, handler: typeof listener) {
      listener = handler;
    },
    removeEventListener() {},
  });
  const parent = {
    append: () =>
      listener?.({
        source: contentWindow,
        data: { type: "listening", protocol: 1, policy: expectedPolicy("wasm") },
      }),
  } as unknown as HTMLElement;
  const launcher = await openFrame("https://site.invalid/f.html", { policy: "wasm", parent });
  return {
    launcher,
    heard,
    wants: (worker: string, path: string) => port?.postMessage({ type: "wants", worker, path }),
    says: (message: object) => port?.postMessage(message),
    /** A script of the page takes the frame out: it has no window any more. */
    takeOut: () => {
      iframe.contentWindow = null;
      for (const changed of taken) changed();
    },
  };
}

it("a frame gets the lazy files of the worker it names alone, one at a time, also after a restart", async () => {
  const { launcher, heard, wants } = await opened();
  const asked: string[] = [];
  let come: (file: Blob) => void = () => {};
  const lazy = (...paths: string[]) => ({
    paths,
    get: (path: string) => {
      asked.push(path);
      return path === "bad.txt"
        ? Promise.reject(new Error("bad.txt: HTTP 500"))
        : new Promise<Blob>((resolve) => {
            come = resolve;
          });
    },
  });
  const answers = () => heard.filter((m) => m.type === "file" || m.type === "no-file");
  launcher.start("two", "w.js", false, {}, { lazy: lazy("theirs.txt") });
  launcher.start("none", "w.js", false, {});
  const first = launcher.start("one", "w.js", false, {}, { lazy: lazy("a.txt", "bad.txt") });
  // Another worker's, one of no list, one of a worker with none or of no worker; then one twice.
  wants("one", "theirs.txt");
  wants("one", "w.js");
  wants("none", "a.txt");
  wants("gone", "a.txt");
  wants("one", "a.txt");
  wants("one", "a.txt");
  wants("one", "bad.txt");
  await vi.waitFor(() => expect(answers()).toHaveLength(1));
  const message = "bad.txt: HTTP 500";
  expect(answers()).toEqual([{ type: "no-file", worker: "one", path: "bad.txt", message }]);
  expect(asked).toEqual(["a.txt", "bad.txt"]);

  // The worker is started again before its file came: the answer to the first is said to nobody.
  first.stop();
  const late = come;
  launcher.start("one", "w.js", false, {}, { lazy: lazy("a.txt") });
  late(new Blob(["old"]));
  // What the old worker asked for may come late too; the new one still gets what it asks for.
  for (const text of ["for the old one", "for the new one"]) {
    const before = asked.length;
    wants("one", "a.txt");
    await vi.waitFor(() => expect(asked).toHaveLength(before + 1));
    come(new Blob([text]));
    await vi.waitFor(() => expect(answers()).toHaveLength(before));
  }
  expect(answers().map((m) => m.type)).toEqual(["no-file", "file", "file"]);
});

it("asks the frame whether it lives: its answer says so, silence does not, and other words give it time (D231)", async () => {
  const { launcher, heard, says } = await opened();
  const ms = 200;
  const ask = async () => {
    const before = heard.length;
    const began = performance.now();
    const answer = launcher
      .alive?.(ms)
      .then((lives) => ({ lives, took: performance.now() - began }));
    await vi.waitFor(() => expect(heard).toHaveLength(before + 1));
    return { answer, id: heard.at(-1)?.id as number };
  };
  const first = await ask();
  says({ type: "alive", id: first.id });
  expect(await first.answer).toMatchObject({ lives: true });

  const silent = await ask();
  expect(await silent.answer).toMatchObject({ lives: false });
  // Its answer comes late, and is none to the question after it.
  const next = await ask();
  says({ type: "alive", id: silent.id });
  const { lives, took } = (await next.answer) ?? {};
  expect(lives).toBe(false);
  // It said something meanwhile, so it had its time again.
  expect(took).toBeGreaterThan(ms);

  const closed = await ask();
  launcher.close();
  expect(await closed.answer).toMatchObject({ lives: false });
});

it("knows at once that a script of the page took the frame out, and why (D247)", async () => {
  const { launcher, takeOut } = await opened();
  const { alive } = launcher as Required<typeof launcher>;
  const lost: string[] = [];
  const watch = new FrameWatch(alive, (fault) => lost.push(fault.message), launcher);
  const idle = new FrameWatch(alive, (fault) => lost.push(fault.message), launcher);
  const waits = alive(60_000);
  watch.begin();
  takeOut();
  expect(await waits).toBe(false);
  await expect(watch.lost).rejects.toMatchObject({ code: "engine-restarted" });
  // Where nothing was under way nothing is said: the next run asks, and is answered at once.
  expect(lost).toEqual([expect.stringMatching(/a script of this page removed the sandbox frame/)]);
  expect(await idle.answers()).toBe(false);
});

it("counts the time in which the page stood still as one step, however long it was (D231)", async () => {
  const { launcher, says, heard } = await opened();
  // The page's own turns are all that counts, so a clock that jumps would tell nothing: the timers are held here.
  const timers: (() => void)[] = [];
  vi.stubGlobal("setInterval", (step: () => void) => timers.push(step));
  vi.stubGlobal("clearInterval", () => {});
  let lives: boolean | undefined;
  void launcher.alive?.(2_000).then((answer) => {
    lives = answer;
  });
  const [step] = timers as [() => void];
  // A long script, or a computer that slept: the timer comes up first, and the answer waits behind it.
  step();
  await vi.waitFor(() => expect(heard).toHaveLength(1));
  expect(lives).toBeUndefined();
  says({ type: "alive", id: heard[0]?.id as number });
  await vi.waitFor(() => expect(lives).toBe(true));
});

it("a page's policy that refuses the frame ends the start at once, and says what to add to it", async () => {
  const page = new EventTarget();
  vi.stubGlobal("addEventListener", page.addEventListener.bind(page));
  vi.stubGlobal("removeEventListener", page.removeEventListener.bind(page));
  vi.stubGlobal("location", { origin: "https://site.test", href: "https://site.test/a/" });
  vi.stubGlobal("window", { addEventListener() {}, removeEventListener() {} });
  const element = { setAttribute() {}, addEventListener() {}, remove() {} };
  vi.stubGlobal("document", { createElement: () => element });
  const said = vi.spyOn(console, "error").mockImplementation(() => {});
  const url = "https://site.test/paidia/frame/wasm/a.html";
  const violation = Object.assign(new Event("securitypolicyviolation"), {
    ...{ effectiveDirective: "frame-src", disposition: "enforce", blockedURI: url },
  });
  const parent = { append: () => page.dispatchEvent(violation) } as unknown as HTMLElement;
  const message = `the sandbox frame ${url} did not open: this page's Content-Security-Policy refuses it: add 'self' to its frame-src`;
  await expect(openFrame(url, { policy: "wasm", parent })).rejects.toMatchObject({
    code: "frame-blocked",
    message,
  });
  expect(said.mock.calls).toEqual([[message]]);
  said.mockRestore();
});
