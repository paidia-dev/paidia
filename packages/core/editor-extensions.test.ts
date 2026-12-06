import { describe, expect, it, vi } from "vitest";
import { resolveEditorExtensions } from "./editor-extensions.ts";

describe("the site's editor extensions (D124)", () => {
  it("are the site's then the playground's, from arrays or lazy modules, and a failed load is left out", async () => {
    expect(await resolveEditorExtensions(undefined, [])).toEqual([]);
    const site = [["site-a"], ["site-b"]];
    expect(await resolveEditorExtensions(["own"], site)).toEqual(["site-a", "site-b", "own"]);
    expect(await resolveEditorExtensions(async () => ({ default: ["lazy"] }), site)).toEqual([
      "site-a",
      "site-b",
      "lazy",
    ]);
    expect(await resolveEditorExtensions(async () => ({ extensions: "single" }), site)).toEqual([
      "site-a",
      "site-b",
      "single",
    ]);
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(
      await resolveEditorExtensions(async () => {
        throw new Error("offline");
      }, site),
    ).toEqual(["site-a", "site-b"]);
    expect(errors).toHaveBeenCalled();
    errors.mockRestore();
  });
});
