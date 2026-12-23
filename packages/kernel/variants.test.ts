/** When the site's choice of variants is read (docs/plan.md D160): until the page's first start, whenever the playground opened. */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type * as Config from "./config.ts";
import type * as Connection from "./connection.ts";
import type * as Node from "./node.ts";
import type { Allowed } from "./engine/requirements.ts";

/** What each engine was made with. */
const made = vi.hoisted(() => [] as (Allowed | undefined)[]);
vi.mock("./engine/load.ts", async (original) => ({
  ...(await original<typeof import("./engine/load.ts")>()),
  ENGINE_CODE: {
    load: async () => ({
      Engine: class {
        state = { kind: "ready", variant: 1 };
        remoteWorkers = [];
        constructor(options: { variants?: Allowed }) {
          made.push(options.variants);
        }
        onState = () => () => {};
        onArriving = () => () => {};
        activate = async () => {};
        text = () => undefined;
      },
    }),
  },
}));

let kernel: typeof Config & typeof Connection & typeof Node;

beforeEach(async () => {
  made.length = 0;
  vi.resetModules();
  kernel = {
    ...(await import("./config.ts")),
    ...(await import("./connection.ts")),
    ...(await import("./node.ts")),
  };
  const file = { path: "w.js", hash: "0".repeat(64), bytes: 1, compressed: 1 };
  const variant = { runtime: "js", entry: "w.js", files: [file], policy: "wasm" };
  const listed = { id: "toy", name: "Toy", aliases: ["t"], license: "MIT", outputs: [] };
  const frames = { wasm: "w.html", eval: "e.html", plain: "p.html", render: "r.html" };
  vi.stubGlobal("fetch", async (url: URL) =>
    Response.json(
      url.pathname.endsWith("index.json")
        ? {
            paidia: 2,
            blobs: "blobs/",
            packages: [{ ...listed, path: "toy", variants: [] }],
            frames,
          }
        : {
            ...listed,
            manifest: 1,
            version: "1",
            extensions: [".toy"],
            grammar: { scopeName: "source.toy", path: "g.json", hash: "0".repeat(64) },
            workers: [
              {
                id: "w",
                serves: ["outputs", "lsp"],
                variants: [{ ...variant, requires: ["threads"] }, variant],
              },
            ],
            examples: [],
          },
    ),
  );
  kernel.configure({ base: "https://site.example/pg/", sandbox: { threads: "auto" } });
});
afterEach(() => vi.unstubAllGlobals());

const opened = (variant?: "single") =>
  kernel.open("toy", { uri: "playground:///1/main.toy", ...(variant ? { variant } : {}) });
const started = (conn: Connection.Connection) =>
  conn.start("run", {
    by: kernel.readerToken(),
    document: { provenance: "site", since: 0, text: "a()" },
  });
const SITE = { indices: [1], said: 'configure({ variants: {"t":"single"} })' };

it("counts a configure() made before a playground opens", async () => {
  kernel.configure({ variants: { t: "single" } });
  const conn = await opened();
  expect(conn.package.download.variant).toBe(1);
  await started(conn);
  expect(made).toEqual([SITE]);
});

it("counts one made after, until the first start: the playgrounds that follow it share its engine", async () => {
  const [first, second] = [await opened(), await opened()];
  expect(first.package.download.variant).toBe(0);
  kernel.configure({ variants: { t: "single" } });
  expect(first.package.download.variant).toBe(1);
  await started(first);
  expect(() => kernel.configure({ variants: { t: "threads" } })).toThrowError(
    expect.objectContaining({ code: "sandbox-frozen" }),
  );
  await started(second);
  await started(await opened());
  expect(made).toEqual([SITE]);
  // Its own choice, though the same: another engine, for the site's might still have changed.
  await started(await opened("single"));
  expect(made).toHaveLength(2);
});

it("runs a playground's own choice, whatever the site chose for the language", async () => {
  kernel.configure({ variants: { t: "threads" } });
  const [own, site] = [await opened("single"), await opened()];
  expect([own.package.download.variant, site.package.download.variant]).toEqual([1, 0]);
  await started(own);
  expect(made).toEqual([{ indices: [1], said: 'the playground\'s variant "single"' }]);
});

it("judges a playground's own choice on the package it runs, though the site's base changes meanwhile", async () => {
  const opening = opened("single");
  kernel.configure({ base: "https://other.example/pg/" });
  const conn = await opening;
  expect([conn.package.base.host, conn.package.download.variant]).toEqual(["site.example", 1]);
});
