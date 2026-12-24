/**
 * A package's files fetched ahead of a start (D175): one piece at a time and checked, behind any
 * start and only while the page is shown, within the page's room, and given to the start that takes
 * them.
 */
import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Manifest } from "../../protocol/index.ts";
import { Ahead, ROOM } from "./ahead.ts";
import { startGoes } from "./starts.ts";

const hex = (s: string) => createHash("sha256").update(s).digest("hex");
const piece = (name: string, bytes = name.length) => ({
  path: name,
  hash: hex(name),
  bytes,
  compressed: bytes,
});

/**
 * A package whose first variant's two workers share a file; the second worker's other one is in parts.
 * The first worker's lazy one is never fetched ahead (D189).
 */
const manifest = (id: string, bytes?: number): Manifest => ({
  manifest: 1,
  id,
  name: id,
  version: "1",
  aliases: [],
  extensions: [],
  grammar: { scopeName: `source.${id}`, path: "g.json" },
  workers: [
    {
      id: "run",
      serves: ["outputs"],
      variants: [
        {
          runtime: "wasm",
          entry: `${id}-run`,
          files: [
            piece(`${id}-run`, bytes),
            { ...piece(`${id}-lazy`), lazy: true },
            piece(`${id}-both`),
          ],
          policy: "wasm",
        },
        { runtime: "js", entry: `${id}-js`, files: [piece(`${id}-js`)], policy: "eval" },
      ],
    },
    {
      id: "lsp",
      serves: ["lsp"],
      variants: [
        {
          runtime: "wasm",
          entry: `${id}-both`,
          files: [
            piece(`${id}-both`),
            { ...piece(`${id}-whole`), parts: [piece(`${id}-0`), piece(`${id}-1`)] },
          ],
          policy: "wasm",
        },
      ],
    },
  ],
  outputs: [],
  examples: [],
  license: "MIT",
});

/** A server whose files hold their own names, but for the `broken` ones; `log` is what was asked for. */
function server() {
  const log: string[] = [];
  const broken = new Set<string>();
  const get = async (url: URL) => {
    const name = url.pathname.slice(1);
    log.push(name);
    return new Response(broken.has(name) ? "other" : name);
  };
  return { log, broken, get };
}

const made: Ahead[] = [];
function ahead(id: string, get: (url: URL) => Promise<Response>, bytes?: number): Ahead {
  const a = new Ahead({
    manifest: manifest(id, bytes),
    base: new URL("https://p.invalid/"),
    fetch: get,
  });
  made.push(a);
  return a;
}
afterEach(() => {
  for (const a of made.splice(0)) {
    a.stop();
    a.drop();
  }
  vi.unstubAllGlobals();
});

describe("files fetched ahead of a start (D175)", () => {
  it("fetches each stored piece of the wanted workers once, and gives it to the start that takes it", async () => {
    const { log, get } = server();
    const a = ahead("toy", get);
    // Two playgrounds ask at once: what one fetched the other finds.
    expect(await Promise.all([a.fetch(0, [0]), a.fetch(0, [0, 1])])).toEqual([
      { ready: true },
      { ready: true },
    ]);
    expect(log).toEqual(["toy-run", "toy-both", "toy-0", "toy-1"]);
    expect(await (await a.take(hex("toy-0")))?.text()).toBe("toy-0");
    expect(a.take(hex("toy-0"))).toBeUndefined();
  });

  it("says how much is here of a piece that a start takes on its way", async () => {
    let more = (_: string): void => {};
    let end = (): void => {};
    const get = async () =>
      new Response(
        new ReadableStream<Uint8Array>({
          start(out) {
            more = (text) => out.enqueue(new TextEncoder().encode(text));
            end = () => out.close();
          },
        }),
      );
    const a = ahead("toy", get);
    void a.fetch(0, [0]);
    await new Promise((r) => setTimeout(r));
    more("toy-");
    await new Promise((r) => setTimeout(r));
    const came: number[] = [];
    const piece = a.take(hex("toy-run"), (bytes) => came.push(bytes));
    more("run");
    end();
    expect(await (await piece)?.text()).toBe("toy-run");
    expect(came).toEqual([4, 7]);
    a.stop();
  });

  it("asks the browser for a low priority, one piece after the other", async () => {
    const asked: unknown[] = [];
    let going = 0;
    vi.stubGlobal("fetch", async (url: URL, init: unknown) => {
      asked.push(init);
      expect(++going).toBe(1);
      await new Promise((r) => setTimeout(r));
      going--;
      return new Response(url.pathname.slice(1));
    });
    const a = new Ahead({ manifest: manifest("toy"), base: new URL("https://p.invalid/") });
    made.push(a);
    await a.fetch(0, [0]);
    expect(asked).toEqual([{ priority: "low" }, { priority: "low" }]);
  });

  it("forgets a piece whose sha256 is not the manifest's, says only that it is not here, and tries it again", async () => {
    const { log, broken, get } = server();
    broken.add("toy-both");
    const a = ahead("toy", get);
    // Nothing would change by itself: it is not worth asking again.
    expect(await a.fetch(0, [0])).toEqual({ ready: false });
    expect(a.take(hex("toy-both"))).toBeUndefined();
    broken.clear();
    expect(await a.fetch(0, [0])).toEqual({ ready: true });
    expect(log).toEqual(["toy-run", "toy-both", "toy-both"]);
  });

  it("waits while a start of any package goes on, and ends at its own package's start, which keeps only its variant's files", async () => {
    const { log, get } = server();
    const a = ahead("toy", get);
    let started = () => {};
    startGoes({}, new Promise<void>((resolve) => (started = resolve)));
    const other = a.fetch(1, [0]);
    await new Promise((r) => setTimeout(r));
    expect(log).toEqual([]);
    started();
    expect(await other).toEqual({ ready: true });
    expect(log).toEqual(["toy-js"]);
    a.end(0);
    a.stop();
    expect(a.take(hex("toy-js"))).toBeUndefined();
    expect(await a.fetch(0, [0])).toEqual({ ready: false });
    expect(log).toEqual(["toy-js"]);
  });

  it("fetches no further piece in a page that was hidden meanwhile, until it is shown", async () => {
    const page = Object.assign(new EventTarget(), { visibilityState: "visible" });
    vi.stubGlobal("document", page);
    const { log, get } = server();
    const a = ahead("toy", async (url) => {
      page.visibilityState = "hidden";
      return get(url);
    });
    const all = a.fetch(0, [0]);
    await vi.waitFor(() => expect(a.take(hex("toy-run"))).toBeDefined());
    await new Promise((r) => setTimeout(r));
    expect(log).toEqual(["toy-run"]);
    page.visibilityState = "visible";
    page.dispatchEvent(new Event("visibilitychange"));
    expect(await all).toEqual({ ready: true });
    expect(log).toEqual(["toy-run", "toy-both"]);
  });

  it("keeps a first package of any size, others beside it within the room, and says when there is room again", async () => {
    const { log, get } = server();
    const large = ahead("large", get, ROOM + 1);
    const small = ahead("small", get);
    expect(await large.fetch(0, [0])).toEqual({ ready: true });
    // Its own files are no others': the rest of it still comes.
    expect(await large.fetch(0, [0, 1])).toEqual({ ready: true });
    const { ready, again } = await small.fetch(0, [0]);
    expect(ready).toBe(false);
    expect(log).toEqual(["large-run", "large-both", "large-0", "large-1"]);
    await large.take(hex("large-run"));
    await again;
    expect(await small.fetch(0, [0])).toEqual({ ready: true });
  });

  it("holds the room of what is on its way, and gives it back where a file does not come", async () => {
    const { broken, get } = server();
    broken.add("large-run");
    const [large, other] = [ahead("large", get, ROOM), ahead("other", get, ROOM)];
    // Asked for at once: the room is the first one's until its file fails.
    const [first, second] = await Promise.all([large.fetch(0, [0]), other.fetch(0, [0])]);
    expect([first, second]).toEqual([
      { ready: false },
      { ready: false, again: expect.any(Promise) },
    ]);
    await second.again;
    expect(await other.fetch(0, [0])).toEqual({ ready: true });
  });

  it("lets go of what no start took once the engine closed, and says so of that alone", async () => {
    const { get } = server();
    const a = ahead("toy", get, ROOM + 1);
    await a.fetch(0, [0, 1]);
    a.end(0);
    await Promise.all(["toy-both", "toy-0", "toy-1"].map((name) => a.take(hex(name))));
    // An engine that only waited leaves its files to the next one; the reader's start ends that.
    a.drop();
    expect(a.has(0, [0])).toBe(true);
    a.stop();
    a.drop();
    // The start has the second worker's files; the first's are gone, and their room is free.
    expect([a.has(0, [1]), a.has(0, [0])]).toEqual([true, false]);
    expect(await ahead("next", get).fetch(0, [0])).toEqual({ ready: true });
  });
});
