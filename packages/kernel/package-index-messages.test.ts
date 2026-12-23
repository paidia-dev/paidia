import { createHash } from "node:crypto";
import { afterEach, describe, expect, test, vi } from "vitest";
import { IndexReader } from "./package-index.ts";

const sha = (text: string) => createHash("sha256").update(text).digest("hex");

/** A fetch that serves a valid index with `listed` and the files given. */
function serve(files: Record<string, string>, listed: object) {
  const fetched: string[] = [];
  const index = {
    paidia: 2,
    blobs: "blobs/",
    packages: [],
    frames: {
      wasm: "frame/wasm/w.html",
      eval: "frame/eval/e.html",
      plain: "frame/plain/p.html",
      render: "frame/render/r.html",
    },
    ...listed,
  };
  vi.stubGlobal("fetch", async (url: URL | string) => {
    const path = new URL(String(url)).pathname;
    fetched.push(path);
    const body = path.endsWith("/index.json") ? JSON.stringify(index) : files[path];
    return body === undefined
      ? new Response("no", { status: 404 })
      : new Response(body, { status: 200 });
  });
  return fetched;
}

afterEach(() => vi.unstubAllGlobals());

const text = 'export default {"$lang":"de","run":"Ausführen"};\n';

describe("IndexReader.messages", () => {
  test("reads a listed catalogue as data, once, matching the tag in any case", async () => {
    const fetched = serve(
      { "/pg/messages/de.js": text },
      { messages: { de: { path: "messages/de.js", hash: sha(text) } } },
    );
    const packages = new IndexReader("http://x.test/pg/");
    expect(await packages.messages("DE")).toEqual({ $lang: "de", run: "Ausführen" });
    await packages.messages("de");
    expect(fetched.filter((p) => p.endsWith("de.js"))).toHaveLength(1);
  });

  test("is undefined for a language the index does not list", async () => {
    serve({}, { messages: { de: { path: "messages/de.js", hash: sha(text) } } });
    expect(await new IndexReader("http://x.test/pg/").messages("fr")).toBeUndefined();
    serve({}, {});
    expect(await new IndexReader("http://x.test/pg/").messages("de")).toBeUndefined();
  });

  test("refuses a file whose hash is not the listed one, and never runs it", async () => {
    const tampered = 'export default {"$lang":"de"};globalThis.__ran = true;\n';
    serve(
      { "/pg/messages/de.js": tampered },
      { messages: { de: { path: "messages/de.js", hash: sha(text) } } },
    );
    await expect(new IndexReader("http://x.test/pg/").messages("de")).rejects.toThrow(/sha256/);
    expect((globalThis as { __ran?: boolean }).__ran).toBeUndefined();
  });

  test("refuses a catalogue that is not sound, and a file that is not found", async () => {
    const bad = 'export default {"$lang":"de","nope":"x"};\n';
    serve(
      { "/pg/messages/de.js": bad },
      {
        messages: {
          de: { path: "messages/de.js", hash: sha(bad) },
          fr: { path: "messages/fr.js", hash: "00" },
        },
      },
    );
    const packages = new IndexReader("http://x.test/pg/");
    await expect(packages.messages("de")).rejects.toThrow(/nope: no such key/);
    await expect(packages.messages("fr")).rejects.toThrow(/HTTP 404/);
  });

  test("refuses text that is not an export of JSON", async () => {
    const code = "export default (() => ({ $lang: 'de' }))();\n";
    serve(
      { "/pg/messages/de.js": code },
      { messages: { de: { path: "messages/de.js", hash: sha(code) } } },
    );
    await expect(new IndexReader("http://x.test/pg/").messages("de")).rejects.toThrow();
  });
});
