import { describe, expect, it } from "vitest";
import { HOST_FEATURES_NAMED } from "./negotiation.ts";

describe("host features (D84)", () => {
  it("names no host features yet", () => {
    expect(HOST_FEATURES_NAMED).toEqual([]);
  });
});
