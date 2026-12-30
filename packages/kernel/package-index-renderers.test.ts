import { afterEach, describe, expect, it, vi } from "vitest";
import { IndexReader, type PackageEntry } from "./package-index.ts";
import { configure } from "./config.ts";
// The registry hands the package index the renderers switch; a page that hands out renderers has one.
import "./registry.ts";

afterEach(() => {
  vi.unstubAllGlobals();
  configure({ sandbox: { renderers: "built-in" } });
});

const hash = async (text: string) =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

describe("a package's renderer under sandbox.renderers (D109 row 12, D115)", () => {
  const module = "export default () => {};";
  const entry = async (provenance: "site" | "foreign" = "site") =>
    ({
      manifest: {
        id: "toy",
        renderers: [{ kind: "x/y", module: "r.js", hash: await hash(module) }],
      },
      base: new URL("https://site.test/pg/toy/"),
      provenance,
    }) as unknown as PackageEntry;
  const packages = () => new IndexReader("https://site.test/pg/");

  it('is fetched and checked with renderers "package"', async () => {
    vi.stubGlobal("fetch", async () => new Response(module));
    configure({ sandbox: { renderers: "package" } });
    expect(await (await packages().renderer(await entry(), "x/y"))?.text()).toBe(module);
  });

  it("is never fetched at the default: the output shows its text instead", async () => {
    const fetched = vi.fn(async () => new Response(module));
    vi.stubGlobal("fetch", fetched);
    expect(await packages().renderer(await entry(), "x/y")).toBe(undefined);
    expect(fetched).not.toHaveBeenCalled();
  });

  it("is fetched for a package the list names, and for no other", async () => {
    vi.stubGlobal("fetch", async () => new Response(module));
    configure({ sandbox: { renderers: ["toy"] } });
    expect(await packages().renderer(await entry(), "x/y")).toBeInstanceOf(Blob);
    const other = await entry();
    other.manifest = { ...other.manifest, id: "other" };
    expect(await packages().renderer(other, "x/y")).toBe(undefined);
  });

  it("has a frame that allows WebAssembly only where the switch lets a package draw (D273)", async () => {
    await expect(packages().rendererFrameSource("wasm")).rejects.toMatchObject({
      code: "sandbox-mismatch",
      message: expect.stringMatching(/no package's own renderer draws on this page/),
    });
  });

  it('is never fetched for a foreign package, whatever "package" says', async () => {
    const fetched = vi.fn(async () => new Response(module));
    vi.stubGlobal("fetch", fetched);
    configure({ sandbox: { renderers: "package" } });
    expect(await packages().renderer(await entry("foreign"), "x/y")).toBe(undefined);
    expect(fetched).not.toHaveBeenCalled();
  });
});
