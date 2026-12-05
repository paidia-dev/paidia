import { describe, expect, test } from "vitest";
import { is } from "../protocol/schema.ts";
import { frameTexts } from "./messages.ts";

describe("the words handed to a renderer frame", () => {
  const ok = { couldNotDraw: "Not drawn: {message}", lang: "de", dir: "ltr" };

  test("accepts texts, a language and a direction", () => {
    expect(is(frameTexts, ok)).toBe(true);
    expect(is(frameTexts, { ...ok, dir: "rtl" })).toBe(true);
  });

  test("refuses anything else: another key, a bad direction, a long text, a non-string", () => {
    expect(is(frameTexts, { ...ok, extra: "x" })).toBe(false);
    expect(is(frameTexts, { ...ok, dir: "auto" })).toBe(false);
    expect(is(frameTexts, { ...ok, couldNotDraw: "x".repeat(501) })).toBe(false);
    expect(is(frameTexts, { ...ok, lang: 3 })).toBe(false);
    expect(is(frameTexts, { lang: "de", dir: "ltr" })).toBe(false);
  });
});
