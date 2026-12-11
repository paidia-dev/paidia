import { describe, expect, it } from "vitest";
import { HOST_FEATURES_NAMED, naming } from "./negotiation.ts";

describe("host features (D84)", () => {
  it("names none that no method of the table needs", () => {
    expect(HOST_FEATURES_NAMED).toEqual([]);
  });

  it("names what is served, whatever the page listed, and adds nothing where there is nothing to say", () => {
    const playground = { version: 1 as const, kinds: ["text/plain"], features: ["input", "steps"] };
    const params = { locale: "de", capabilities: { experimental: { playground, other: 1 } } };
    const features = (named: unknown) => ({
      locale: "de",
      capabilities: { experimental: { other: 1, playground: { ...playground, features: named } } },
    });
    expect(naming(params, [])).toEqual(features([]));
    expect(naming(params, ["input"])).toEqual(features(["input"]));
    expect(naming({}, [])).toEqual({});
    expect(naming({}, ["input"])).toEqual({
      capabilities: {
        experimental: { playground: { version: 1, kinds: [], features: ["input"] } },
      },
    });
  });
});
