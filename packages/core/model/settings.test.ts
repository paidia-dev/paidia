/** What a playground says before its first start follows the page's settings (docs/plan.md D160). */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type * as Config from "../../kernel/config.ts";
import { configure } from "../../kernel/index.ts";
import { remote } from "../features/remote.ts";
import type { Model } from "../facade.ts";
import { createModel } from "./model.ts";

/** Who hears of `configure()` now. */
const heard = vi.hoisted(() => new Set<() => void>());
vi.mock("../../kernel/config.ts", async (original) => {
  const config = await original<typeof Config>();
  return {
    ...config,
    onConfigure(listener: () => void) {
      heard.add(listener);
      const off = config.onConfigure(listener);
      return () => {
        heard.delete(listener);
        off();
      };
    },
  };
});

const models: Model[] = [];
const made = (language: string) => {
  const model = createModel({ language });
  models.push(model);
  return model;
};

beforeEach(() => {
  const variant = (bytes: number, more: object = {}) => ({
    runtime: "js",
    entry: "w.js",
    files: [{ path: "w.js", hash: String(bytes).repeat(64), bytes, compressed: bytes }],
    policy: "wasm",
    ...more,
  });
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
                variants: [variant(4, { requires: ["threads"] }), variant(7)],
              },
            ],
            examples: [],
          },
    ),
  );
  configure({
    base: "https://site.example/pg/",
    remotes: { default: { url: "wss://run.example.org/" } },
  });
});
afterEach(() => {
  for (const model of models.splice(0)) model.dispose();
  vi.unstubAllGlobals();
});

it("names the size and the remote's host by the settings as they are, though they come late", async () => {
  const model = made("toy");
  model.use(remote);
  await model.ready;
  const says = () => {
    const { language, state } = model.snapshot;
    return [language?.download, state.remote?.status, state.remote?.host];
  };
  const host = "run.example.org";
  expect(says()).toEqual([4, "unused", host]);
  configure({ variants: { t: "single" } });
  expect(says()).toEqual([7, "unused", host]);
  configure({ variants: { t: "threads" } });
  expect(says()).toEqual([4, "unused", host]);
  // No variant is left that runs here: Run would go to the remote, and asks first.
  configure({ sandbox: { threads: "off" } });
  expect(says()).toEqual([0, "consent", host]);
  configure({ variants: { t: "auto" } });
  expect(says()).toEqual([7, "unused", host]);
});

it("listens to configure() once while it lives, also after a move to another engine", async () => {
  const model = made("toy");
  await model.ready;
  expect(heard.size).toBe(1);
  model.loadText("theirs()", { provenance: "foreign" });
  expect(heard.size).toBe(1);
  await vi.waitFor(() => expect(model.snapshot.state.package).toBe("loaded"));
  expect(heard.size).toBe(1);
  model.dispose();
  expect(heard.size).toBe(0);
});
