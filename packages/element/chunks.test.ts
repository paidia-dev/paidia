import { describe, expect, it } from "vitest";
import { chunkName } from "./chunks.ts";
import { catalogueOf } from "./loader.ts";

it("a chunk is named after the module that enters it", () => {
  for (const [entry, name] of [
    ["view/items/view-code.ts", "view-code"],
    ["sandbox/network/page.ts", "sandbox-network"],
    ["@dagrejs/dagre", "dagre"],
    ["marked", "marked"],
  ] as const)
    expect(chunkName(entry)).toBe(name);
});

describe("a message catalogue file", () => {
  it("is read as text, never run", () => {
    expect(catalogueOf('export default {"$lang":"de","run":"Ausführen"};\n')).toEqual({
      $lang: "de",
      run: "Ausführen",
    });
  });
});
