import { deflateRawSync } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  browserStorage,
  Conflict,
  decodeProgram,
  encodeProgram,
  httpStorage,
  type Program,
  type ProgramStorage,
  type WebStore,
  webStorage,
} from "./storage.ts";

const program: Program = {
  language: "ocaml",
  files: [{ name: "main.ml", text: 'let () = print_endline "é ✓"' }],
};

describe("share links", () => {
  it("round-trip a program through the fragment", async () => {
    const value = await encodeProgram(program);
    expect(value).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(await decodeProgram(value)).toEqual(program);
  });

  it("refuse what is not a program, and keep nothing else", async () => {
    expect(await decodeProgram("not base64 at all!")).toBeUndefined();
    const extra = await encodeProgram({ ...program, meta: { run: true } } as Program);
    expect(await decodeProgram(extra)).toEqual(program);
    const bad = await encodeProgram({ language: 3, files: [] } as unknown as Program);
    expect(await decodeProgram(bad)).toBeUndefined();
  });

  it("read input by own key: one on Object.prototype is no part of the program", async () => {
    const value = await encodeProgram(program);
    const proto = Object.prototype as Record<string, unknown>;
    try {
      proto["input"] = { run: { stdin: "|polluted" } };
      const decoded = await decodeProgram(value);
      expect(decoded && Object.hasOwn(decoded, "input")).toBe(false);
    } finally {
      delete proto["input"];
    }
  });
});

describe("the HTTP adapter", () => {
  /** A fake backend that records requests. */
  function backend() {
    const seen: string[] = [];
    const store = new Map<string, { program: Program; version: number }>();
    const fake = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      const method = init?.method ?? "GET";
      const headers = new Headers(init?.headers);
      seen.push(
        `${method} ${url.pathname}${url.search} ${headers.get("Authorization") ?? ""} ${headers.get("If-Match") ?? ""}`.trim(),
      );
      const key = decodeURIComponent(url.pathname.split("/programs/")[1] ?? "");
      if (method === "GET" && !key)
        return Response.json({ entries: [...store.keys()].map((k) => ({ key: k, updated: "t" })) });
      if (method === "GET") {
        const e = store.get(key);
        return e
          ? Response.json(e.program, { headers: { ETag: `"${e.version}"` } })
          : new Response("", { status: 404 });
      }
      if (method === "PUT") {
        const e = store.get(key);
        if (e && headers.get("If-Match") !== `"${e.version}"`)
          return new Response("", { status: 412 });
        const version = (e?.version ?? 0) + 1;
        store.set(key, { program: JSON.parse(String(init?.body)) as Program, version });
        return Response.json({ key, updated: "t", version: `"${version}"` });
      }
      return new Response("", { status: 405 });
    };
    return { seen, fetch: fake as typeof fetch };
  }

  it("saves, loads with its version, refuses a stale save, and sends the site's headers", async () => {
    const b = backend();
    const s = httpStorage("https://example.test/api/", {
      fetch: b.fetch,
      headers: () => ({ Authorization: "Bearer t" }),
    });
    await s.save("a/b", program);
    const loaded = await s.load("a/b");
    expect(loaded).toEqual({ ...program, version: '"1"' });
    await s.save("a/b", program, loaded?.version);
    await expect(s.save("a/b", program, '"1"')).rejects.toBeInstanceOf(Conflict);
    expect(await s.load("missing")).toBeUndefined();
    expect((await s.list({ prefix: "a/" })).entries.map((e) => e.key)).toEqual(["a/b"]);
    expect(b.seen[0]).toBe("PUT /api/programs/a%2Fb Bearer t");
    expect(b.seen).toContain('PUT /api/programs/a%2Fb Bearer t "1"');
    expect(b.seen.at(-1)).toBe("GET /api/programs?prefix=a%2F Bearer t");
  });

  it("sends a save that outlives the page where a browser allows its size, and one for a new entry alone", async () => {
    const sent: RequestInit[] = [];
    const s = httpStorage("https://example.test/api/", {
      fetch: async (_url, init = {}) => {
        sent.push(init);
        return new Response('{"key":"k","updated":""}', { headers: { ETag: '"7"' } });
      },
    });
    // The version may be in the answer's header alone.
    expect(await s.save("k", program, null)).toMatchObject({ version: '"7"' });
    expect(sent[0]).toMatchObject({ keepalive: true, headers: { "If-None-Match": "*" } });
    const text = "x".repeat(40_000);
    const long = { ...program, files: [{ name: "main", text }] };
    // Its body may name one too, without the quotes that a request has to send.
    const both = httpStorage("https://example.test/api/", {
      fetch: async () => Response.json({ version: "7" }, { headers: { ETag: '"7"' } }),
    });
    expect(await both.save("k", program, null)).toMatchObject({ version: '"7"' });
    expect(await both.load("k")).toMatchObject({ version: '"7"' });
    // Two under way at once share what a browser allows.
    await Promise.all([s.save("k", long), s.save("l", long)]);
    await s.save("k", long);
    expect(sent.slice(1).map(({ keepalive }) => keepalive)).toEqual([true, false, true]);
  });
});

/** A Web Storage in memory. */
function memory(initial: Record<string, string> = {}): WebStore & { all: Map<string, string> } {
  const all = new Map(Object.entries(initial));
  return {
    all,
    get length() {
      return all.size;
    },
    key: (i) => [...all.keys()][i] ?? null,
    getItem: (k) => all.get(k) ?? null,
    setItem: (k, v) => void all.set(k, v),
    removeItem: (k) => void all.delete(k),
  };
}

describe("the Web Storage adapter (D61)", () => {
  const program: Program = { language: "ocaml", files: [{ name: "main", text: "let x = 1" }] };

  it("saves, lists and loads under the site's prefix, and refuses a stale save", async () => {
    const store = memory();
    const storage = webStorage({ store, prefix: "site:" });
    const saved = await storage.save("cell/a", program);
    expect([...store.all.keys()]).toEqual(["site:cell/a"]);
    const loaded = await storage.load("cell/a");
    expect(loaded).toMatchObject(program);
    expect(loaded?.version).toBe(saved.version);
    expect((await storage.list({ prefix: "cell/" })).entries.map((e) => e.key)).toEqual(["cell/a"]);
    await new Promise((r) => setTimeout(r, 5));
    await storage.save("cell/a", program, saved.version);
    await expect(storage.save("cell/a", program, saved.version)).rejects.toBeInstanceOf(Conflict);
    await storage.delete("cell/a");
    expect(store.all.size).toBe(0);
  });

  it("reads a site's own plain values, and moves a renamed key on first read", async () => {
    const store = memory({ "playground:area/optics:cell/old": "let y = 2" });
    const storage = webStorage({
      store,
      prefix: "playground:",
      read: (value) => ({ language: "ocaml", files: [{ name: "main", text: value }] }),
      write: (p) => p.files[0]?.text ?? "",
      renamed: { "area/optics:cell/old": "area/optics:cell/new" },
    });
    expect((await storage.load("area/optics:cell/new"))?.files[0]?.text).toBe("let y = 2");
    expect([...store.all.keys()]).toEqual(["playground:area/optics:cell/new"]);
    await storage.save("area/optics:cell/new", program);
    expect(store.all.get("playground:area/optics:cell/new")).toBe("let x = 1");
  });
});

/**
 * IndexedDB as `browserStorage` uses it: one store in a map, a request answered on the next turn, and none once
 * the page is `gone`.
 */
function fakeIndexedDB(data = new Map<string, unknown>(), gone = () => false): IDBFactory {
  const later = <T>(value: () => T) => {
    const request: { result?: T; onsuccess?: () => void } = {};
    queueMicrotask(() => {
      if (gone()) return;
      request.result = value();
      request.onsuccess?.();
    });
    return request;
  };
  const store = {
    get: (key: string) => later(() => structuredClone(data.get(key))),
    getAll: () => later(() => [...data.values()].map((v) => structuredClone(v))),
    put: (value: unknown, key: string) => later(() => void data.set(key, structuredClone(value))),
    delete: (key: string) => later(() => void data.delete(key)),
  };
  const db = {
    transaction: () => {
      const tx: { oncomplete?: () => void; objectStore: () => typeof store; abort(): void } = {
        objectStore: () => store,
        abort: () => {},
      };
      // Once its requests, each a turn, are done.
      setTimeout(() => gone() || tx.oncomplete?.());
      return tx;
    },
    close: () => {},
  };
  return { open: () => later(() => db) } as unknown as IDBFactory;
}

describe("the built-in stores (D91)", () => {
  const input = { run: { stdin: "one\ntwo", options: { mode: "upper" } } };
  const program: Program = { language: "ocaml", files: [{ name: "main", text: "x" }], input };
  const stores = {
    local: () => ({ storage: webStorage({ store: memory() }) }),
    indexeddb: () => {
      vi.stubGlobal("indexedDB", fakeIndexedDB());
      return { storage: browserStorage(`test-${crypto.randomUUID()}`) };
    },
  };

  it.each(Object.keys(stores) as (keyof typeof stores)[])(
    "%s gives back the reader's input with the code, by its own key; an entry without it loads",
    async (name) => {
      try {
        const { storage } = stores[name]();
        await storage.save("with", { ...program, provenance: "reader" });
        expect(await storage.load("with")).toMatchObject({ ...program, provenance: "reader" });
        const { input: _, ...before } = program;
        await storage.save("before", before);
        const loaded = await storage.load("before");
        expect(loaded).toMatchObject(before);
        expect(loaded && Object.hasOwn(loaded, "input")).toBe(false);
        // A key another script put on every object is no input and no provenance.
        Object.assign(Object.prototype, { input, provenance: "reader" });
        try {
          const polluted = await storage.load("before");
          expect(polluted && Object.hasOwn(polluted, "input")).toBe(false);
          expect(polluted && Object.hasOwn(polluted, "provenance")).toBe(false);
        } finally {
          Reflect.deleteProperty(Object.prototype, "input");
          Reflect.deleteProperty(Object.prototype, "provenance");
        }
      } finally {
        vi.unstubAllGlobals();
      }
    },
  );
});

describe("an edit that IndexedDB had no time for as its page was left (D246)", () => {
  const text = (code: string): Program => ({
    language: "ocaml",
    files: [{ name: "main", text: code }],
  });
  const codeOf = async (storage: ProgramStorage) => (await storage.load("k"))?.files[0]?.text;
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  /** One browser: each page has the module, and a connection, of its own. */
  async function browser() {
    const local = memory();
    const data = new Map<string, unknown>();
    vi.stubGlobal("localStorage", local);
    const visit = async () => {
      let gone = false;
      let left = () => {};
      vi.stubGlobal(
        "indexedDB",
        fakeIndexedDB(data, () => gone),
      );
      vi.stubGlobal("addEventListener", (name: string, listener: () => void) => {
        if (name === "pagehide") left = listener;
      });
      vi.resetModules();
      const storage = (await import("./storage.ts")).browserStorage("pages");
      await storage.load("k");
      const go = () => {
        left();
        gone = true;
      };
      /** Leaves the page as it saves `code` over `version`. */
      const leave = (code: string, version: string | undefined) => {
        go();
        void storage.save("k", text(code), version);
      };
      return { storage, leave, go };
    };
    const [one, two] = [await visit(), await visit()];
    const { version } = await one.storage.save("k", text("base"), null);
    return { local, data, visit, one, two, version };
  }

  it("is what another page's later save meets: that one is refused, and the edit stays", async () => {
    const { local, visit, one, two, version } = await browser();
    one.leave("the last edit", version);
    expect(local.all.size).toBe(1);
    await expect(two.storage.save("k", text("later"), version)).rejects.toMatchObject({
      name: "Conflict",
    });
    expect(await codeOf(two.storage)).toBe("the last edit");
    expect(local.all.size).toBe(0);
    expect(await codeOf((await visit()).storage)).toBe("the last edit");
  });

  it.each(["as the page is left", "just before"])(
    "is kept over the save before it, which was still under way and which the database took: saved %s",
    async (when) => {
      const { data, visit, one, version } = await browser();
      vi.spyOn(crypto, "randomUUID").mockReturnValueOnce("a-a-a-a-a");
      void one.storage.save("k", text("under way"), version);
      if (when === "just before") {
        void one.storage.save("k", text("the last edit"), version);
        one.go();
      } else one.leave("the last edit", version);
      data.set("k", { ...text("under way"), updated: "", version: "a-a-a-a-a" });
      expect(await codeOf((await visit()).storage)).toBe("the last edit");
    },
  );

  it("is not written over by a second page that is left: the console names the one that is lost", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { local, visit, one, two, version } = await browser();
    one.leave("first", version);
    two.leave("second", version);
    expect(await codeOf((await visit()).storage)).toBe("first");
    expect(warn.mock.calls).toEqual([[expect.stringMatching(/last edit of k was not kept/)]]);
    expect(local.all.size).toBe(0);
  });
});

describe("share links of any size", () => {
  it("carry a program far larger than one call can spread", async () => {
    // Incompressible text, so that the link itself is long.
    let seed = 1;
    const text = Array.from({ length: 400_000 }, () => {
      seed = (seed * 48271) % 2147483647;
      return String.fromCharCode(33 + (seed % 90));
    }).join("");
    const big: Program = { language: "ocaml", files: [{ name: "main.ml", text }] };
    expect(await decodeProgram(await encodeProgram(big))).toEqual(big);
  });

  it("are refused when they unpack past a megabyte, however small the link", async () => {
    const program = (length: number): Program => ({
      language: "ocaml",
      files: [{ name: "main.ml", text: " ".repeat(length) }],
    });
    // The writer makes no link that the reader of it refuses.
    await expect(encodeProgram(program(5_000_000))).rejects.toThrow(RangeError);
    const bomb = deflateRawSync(JSON.stringify(program(5_000_000))).toString("base64url");
    expect(bomb.length).toBeLessThan(10_000);
    expect(await decodeProgram(bomb)).toBeUndefined();
  });
});
