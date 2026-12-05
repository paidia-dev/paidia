import { describe, expect, test } from "vitest";
import { loadMarked, Marked } from "./marked.ts";

describe("the stand-in for marked (docs/plan.md D110)", () => {
  const seen: string[] = [];
  const marked = new Marked({
    walkTokens(token) {
      seen.push(token.type);
    },
  });

  test("before the parser is fetched, Markdown is escaped text", () => {
    expect(marked.parse("**a** <b>\nc & d")).toBe("**a** &lt;b><br>c &amp; d");
    expect(seen).toEqual([]);
  });

  test("once fetched, the renderer made earlier parses with its options", async () => {
    await loadMarked();
    expect(marked.parse("**a**")).toBe("<p><strong>a</strong></p>\n");
    expect(seen).toContain("strong");
  });
});
