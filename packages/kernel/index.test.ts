import { describe, expect, it, vi } from "vitest";
import * as kernel from "./index.ts";

/**
 * The browser entry's export list (D111). A change here is a change of the wall: no port,
 * frame, launcher, engine, registry or writable setting may join it.
 */
const KERNEL_EXPORTS = [
  "HOST_FEATURES_NAMED",
  "PlaygroundError",
  "QUERIES",
  "QUERY_NOTIFICATIONS",
  "RpcError",
  "catalog",
  "configure",
  "defaultBase",
  "diagnoseSandbox",
  "drawInFrame",
  "htmlSink",
  "markupText",
  "open",
  "serve",
  "settings",
  "siteSettings",
];

describe("the kernel's browser entry (D111)", () => {
  it("exports exactly its list", () => {
    expect(Object.keys(kernel).sort()).toEqual(KERNEL_EXPORTS);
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

  it("says that an output is not drawn when its frame has no document", async () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    const missing = new Error("no index");
    kernel.drawInFrame({
      container: {} as HTMLElement,
      catalog: { rendererFrameSource: () => Promise.reject(missing) },
      module: "built-in",
      data: "",
    });
    await vi.waitFor(() =>
      expect(said).toHaveBeenCalledWith(expect.stringContaining("is not drawn"), missing),
    );
    said.mockRestore();
  });

  it("lets a query through request() only from its closed list", () => {
    expect(kernel.QUERIES).not.toContain("playground/produce");
    expect(kernel.QUERIES).not.toContain("initialize");
    expect(kernel.QUERIES.some((m) => m.startsWith("textDocument/did"))).toBe(false);
    expect(kernel.QUERY_NOTIFICATIONS).toEqual(["$/cancelRequest"]);
  });
});
