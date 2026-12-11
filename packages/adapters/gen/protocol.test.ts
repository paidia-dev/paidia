import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { METHOD, type Method } from "../../protocol/index.ts";

const protocol = readFileSync(
  join(import.meta.dirname, "..", "..", "..", "docs", "protocol.md"),
  "utf8",
);

describe("the methods in docs/protocol.md (D133)", () => {
  test("every feature a method needs is a row of the additions to version 1 (§7.1)", () => {
    const additions = protocol.slice(
      protocol.indexOf("### 7.1 Additions to version 1"),
      protocol.indexOf("## 8. "),
    );
    expect(additions.length).toBeGreaterThan(0);
    for (const { name, feature } of Object.values<Method>(METHOD))
      if (feature) expect(additions, name).toContain(`\`${feature.name}\``);
  });
});
