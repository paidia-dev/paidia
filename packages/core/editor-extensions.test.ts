import { describe, expect, it, vi } from "vitest";
import { configure } from "../kernel/config.ts";
import { resolveEditorExtensions } from "./editor-extensions.ts";

describe("the site's editor extensions (D124)", () => {
  it("are the site's then the playground's, from arrays or lazy modules, and a failed load is left out", async () => {
    expect(await resolveEditorExtensions(undefined)).toEqual([]);
    configure({ editorExtensions: ["site-a", "site-b"] as never });
    expect(await resolveEditorExtensions(["own"])).toEqual(["site-a", "site-b", "own"]);
    expect(await resolveEditorExtensions(async () => ({ default: ["lazy"] }))).toEqual([
      "site-a",
      "site-b",
      "lazy",
    ]);
    expect(await resolveEditorExtensions(async () => ({ extensions: "single" }))).toEqual([
      "site-a",
      "site-b",
      "single",
    ]);
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(
      await resolveEditorExtensions(async () => {
        throw new Error("offline");
      }),
    ).toEqual(["site-a", "site-b"]);
    expect(errors).toHaveBeenCalled();
    errors.mockRestore();
  });
});
