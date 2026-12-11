// SPDX-License-Identifier: MIT OR Apache-2.0
import { describe, expect, it } from "vitest";
import { PlaygroundError } from "./error.ts";

describe("PlaygroundError", () => {
  it("is an Error with a code, and plain data through toJSON", () => {
    const error = new PlaygroundError("timeout", "check took too long", {
      output: "check",
      step: "the phrase at line 3",
      ms: 5000,
    });
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("PlaygroundError");
    expect(JSON.parse(JSON.stringify(error))).toEqual({
      code: "timeout",
      message: "check took too long",
      output: "check",
      step: "the phrase at line 3",
      ms: 5000,
    });
  });
});
