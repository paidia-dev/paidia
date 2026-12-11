import { describe, expect, it, vi } from "vitest";
import { configure } from "../kernel/index.ts";
import { installSiteFeatures } from "./site-features.ts";

describe("the site's features (D124)", () => {
  it("install where their when() says yes; one that fails is said in the console and stops no other", async () => {
    const feature = (name: string) => ({ name, install: () => ({}) });
    const yes = () => true;
    configure({
      features: {
        "acme.ok": { when: yes, load: async () => ({ default: feature("acme.ok") }) },
        "acme.elsewhere": {
          when: ({ language }) => language === "other",
          load: async () => feature("acme.elsewhere"),
        },
        "acme.throws": {
          when: () => {
            throw new Error("when");
          },
          load: async () => feature("acme.throws"),
        },
        "acme.misnamed": { when: yes, load: async () => feature("acme.other") },
      },
    });
    configure({
      features: {
        "acme.named": { when: yes, load: async () => ({ feature: feature("acme.named") }) },
      },
    });
    const used: string[] = [];
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const model = { use: (f: { name: string }) => void used.push(f.name) };
    const site = await installSiteFeatures(model, { language: "toy" } as never);
    const said = error.mock.calls.map((c) => String(c[0]));
    error.mockRestore();
    expect(used.toSorted()).toEqual(["acme.named", "acme.ok"]);
    expect(site.name).toBe("paidia.site");
    expect(said).toEqual([
      "the feature acme.throws: when() threw:",
      "the feature acme.misnamed did not load:",
    ]);
  });
});
