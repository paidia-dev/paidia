import { describe, expect, it, vi } from "vitest";
import * as kernel from "./index.ts";

/**
 * The browser entry's export list (D111). A change here is a change of the wall: no port,
 * frame, launcher, engine, registry or writable setting may join it.
 */
const KERNEL_EXPORTS = [
  "PRESS_MS",
  "PlaygroundError",
  "RpcError",
  "SUPERSEDED",
  "canvasAllowed",
  "configure",
  "defaultBase",
  "diagnoseSandbox",
  "drawCanvas",
  "drawInFrame",
  "hearPresses",
  "htmlSink",
  "isAutorun",
  "isReaderPress",
  "isShown",
  "markupText",
  "onConfigure",
  "open",
  "packageFile",
  "packageIndex",
  "prepareEngine",
  "pressBegan",
  "serve",
  "settings",
  "siteSettings",
  "startReader",
  "wentOn",
];

describe("the kernel's browser entry (D111)", () => {
  it("exports exactly its list", () => {
    expect(Object.keys(kernel).sort()).toEqual(KERNEL_EXPORTS);
  });

  it("freezes each object it exports, and the lists the site's settings read", () => {
    const objects = Object.entries(kernel).filter(
      ([, value]) => typeof value === "object" && value !== null,
    );
    expect(objects.map(([name]) => name)).toContain("siteSettings");
    for (const [name, value] of objects)
      expect([name, Object.isFrozen(value)]).toEqual([name, true]);
    expect(() => {
      (kernel.siteSettings as { features: unknown }).features = [];
    }).toThrow(TypeError);
    expect(Object.isFrozen(kernel.siteSettings.features)).toBe(true);
    expect(Object.isFrozen(kernel.siteSettings.editorExtensions)).toBe(true);
  });

  it("hands out the settings as a frozen snapshot, never the live values", () => {
    const s = kernel.settings();
    expect(Object.isFrozen(s)).toBe(true);
    expect(Object.isFrozen(s.sandbox)).toBe(true);
    // No switch's value leaves the kernel (D134).
    expect(s.sandbox).toEqual({ consent: "notice" });
    expect(Object.isFrozen(s.remotes)).toBe(true);
    expect(Object.isFrozen(s.messages)).toBe(true);
    kernel.configure({ messages: { de: { run: "Los" } } });
    // The snapshot taken before does not change; the next one has the catalogue, frozen.
    expect(s.messages).toHaveLength(0);
    const next = kernel.settings().messages;
    expect(next.at(-1)).toMatchObject({ $lang: "de", run: "Los" });
    expect(Object.isFrozen(next.at(-1))).toBe(true);
  });

  it("answers a diagnosis also when its chunk is refused", async () => {
    vi.doMock("./diagnose.ts", () => {
      throw new Error("refused");
    });
    const error = await kernel.diagnoseSandbox("https://site.example/frame/wasm/a.html");
    vi.doUnmock("./diagnose.ts");
    expect(error).toBeInstanceOf(kernel.PlaygroundError);
    expect(error.code).toBe("frame-silent");
    expect(error.message).toMatch(/a\.html never spoke, and why is not known: .*did not load/);
  });

  it("says that a page isolated whole does not load a frame of the default's", async () => {
    const policy = "sandbox allow-scripts; frame-ancestors 'self'";
    vi.stubGlobal("crossOriginIsolated", true);
    const found = async (embedder: Record<string, string>) => {
      const headers = { "Content-Security-Policy": policy, ...embedder };
      vi.stubGlobal("fetch", async () => new Response("", { headers }));
      return kernel.diagnoseSandbox("https://site.example/frame/wasm/a.html");
    };
    const name = "Cross-Origin-Embedder-Policy";
    // A host that takes no header off a path sends the value of a browser without it (D218).
    const errors = [await found({}), await found({ [name]: "unsafe-none" })];
    const isolated = await found({ [name]: "require-corp" });
    vi.unstubAllGlobals();
    for (const error of errors) {
      expect(error.code).toBe("frame-policy");
      expect(error.message).toMatch(/cross-origin isolated: isolate only the pages/);
    }
    expect(isolated.code).toBe("frame-silent");
  });

  it("says that an output is not drawn when its frame has no document", async () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    const missing = new Error("no index");
    kernel.drawInFrame({
      container: {} as HTMLElement,
      packages: { rendererFrameSource: () => Promise.reject(missing) },
      renderer: { module: new Blob(), data: "" },
    });
    await vi.waitFor(() =>
      expect(said).toHaveBeenCalledWith(expect.stringContaining("is not drawn"), missing),
    );
    said.mockRestore();
  });
});
