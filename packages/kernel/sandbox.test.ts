/**
 * The page's side of the frame with a frame that says what it likes (docs/plan.md D189): what it gets
 * for a worker's lazy files. The frame's own side is in `packages/frame/frame.test.ts`.
 */
import { afterEach, expect, it, vi } from "vitest";
import { expectedPolicy } from "../sandbox/frame/policy.ts";
import { openFrame } from "./sandbox.ts";

afterEach(() => void vi.unstubAllGlobals());

/** An open frame: its launcher, the frame's end of the port, and what the page said on it. */
async function opened() {
  const heard: { type: string; worker: string; path?: string; message?: string }[] = [];
  let port: MessagePort | undefined;
  const contentWindow = {
    postMessage(_message: unknown, _target: string, [given]: [MessagePort]) {
      port = given;
      given.onmessage = (event: MessageEvent) => heard.push(event.data);
    },
  };
  vi.stubGlobal("document", {
    createElement: () => ({ contentWindow, setAttribute() {}, addEventListener() {}, remove() {} }),
  });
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
