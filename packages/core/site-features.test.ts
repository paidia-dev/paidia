import { describe, expect, it, vi } from "vitest";
import { siteSettings } from "../kernel/index.ts";
import { installSiteFeatures } from "./site-features.ts";

describe("the site's features, checked when a page has some (D124)", () => {
  it("take ids with a dot, once each, and say what is refused in the console", async () => {
    const spec = { when: () => true, load: async () => ({}) };
    const used: string[] = [];
    const feature = (name: string) => ({ name, install: () => ({}) });
    const given = [
      {
        grader: spec,
        "paidia.mine": spec,
        "acme.nowhen": { load: async () => ({}) } as never,
        "acme.ok": { when: () => true, load: async () => ({ default: feature("acme.ok") }) },
      },
      { "acme.ok": spec },
    ];
    siteSettings.features.push(...given);
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const model = { use: (f: { name: string }) => void used.push(f.name) };
    const site = await installSiteFeatures(model, { language: "toy" } as never);
    const said = error.mock.calls.map((c) => String(c[0]));
    error.mockRestore();
    expect(used).toEqual(["acme.ok"]);
    expect(site.name).toBe("paidia.site");
    expect(said.filter((m) => /needs a dot/.test(m))).toHaveLength(2);
    expect(said.some((m) => /load is a lazy import/.test(m))).toBe(true);
    expect(said.some((m) => /registered already/.test(m))).toBe(true);
  });
});
