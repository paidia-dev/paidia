import { afterEach, describe, expect, it, vi } from "vitest";
import type { Manifest } from "../protocol/index.ts";
import { loadGrammar } from "./grammar.ts";

const grammarFile = JSON.stringify({ name: "toy", scopeName: "source.toy", patterns: [] });
const sha = async (text: string) =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

async function load(form: unknown, formHash?: string) {
  const text = JSON.stringify(form);
  const served: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: URL) => {
      served.push(url.pathname);
      return new Response(url.pathname.endsWith("toy.compiled.json") ? text : grammarFile);
    }),
  );
  const manifest = {
    id: "toy",
    grammar: {
      path: "toy.json",
      hash: await sha(grammarFile),
      scopeName: "source.toy",
      compiled: { path: "toy.compiled.json", hash: formHash ?? (await sha(text)) },
    },
  } as unknown as Manifest;
  const loaded = await loadGrammar(manifest, new URL("https://example.test/p/"));
  return { served, loaded, name: loaded.grammar.name };
}

describe("a package's grammar with a compiled form (D121)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("is read from the compiled file alone; a form that is not usable gives one note and the grammar file", async () => {
    const note = vi.spyOn(console, "info").mockImplementation(() => {});
    const own = await sha(grammarFile);
    const good = {
      compiled: 1,
      grammar: own,
      definition: JSON.parse(grammarFile),
      patterns: {},
      templates: [],
    };
    const first = await load(good);
    expect(first.served).toEqual(["/p/toy.compiled.json"]);
    expect(first.loaded.compiledForm).toEqual(good);
    expect(note).not.toHaveBeenCalled();

    const refused: [unknown, string?][] = [
      [{ ...good, grammar: "0".repeat(64) }],
      [{ ...good, definition: [] }],
      [{ compiled: 2 }],
      [good, "1".repeat(64)],
    ];
    for (const [form, hash] of refused) {
      note.mockClear();
      const result = await load(form, hash);
      expect(result.served).toEqual(["/p/toy.compiled.json", "/p/toy.json"]);
      expect(result.loaded.compiledForm).toBeUndefined();
      expect(note).toHaveBeenCalledTimes(1);
    }
  });
});
