import { afterEach, describe, expect, it, vi } from "vitest";
import { Catalog, type CatalogEntry } from "./catalog.ts";
import { configure } from "./config.ts";

afterEach(() => {
  vi.unstubAllGlobals();
  configure({ sandbox: { renderers: "default" } });
});

const hash = async (text: string) =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

describe("a package's renderer under sandbox.renderers (D105)", () => {
  const module = "export default () => {};";
  const entry = async () =>
    ({
      manifest: { renderers: [{ kind: "x/y", module: "r.js", hash: await hash(module) }] },
      base: new URL("https://site.test/pg/toy/"),
    }) as unknown as CatalogEntry;

  it("is fetched and checked at the default", async () => {
    vi.stubGlobal("fetch", async () => new Response(module));
    const blob = await new Catalog("https://site.test/pg/").renderer(await entry(), "x/y");
    expect(await blob?.text()).toBe(module);
  });

  it('is never fetched with renderers "built-in": the output shows its text instead', async () => {
    const fetched = vi.fn(async () => new Response(module));
    vi.stubGlobal("fetch", fetched);
    configure({ sandbox: { renderers: "built-in" } });
    expect(await new Catalog("https://site.test/pg/").renderer(await entry(), "x/y")).toBe(
      undefined,
    );
    expect(fetched).not.toHaveBeenCalled();
  });
});
