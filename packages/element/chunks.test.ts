import { describe, expect, it } from "vitest";
import { chunkName, sharedName } from "./chunks.ts";
import { catalogueOf } from "./loader-core.ts";

it("a chunk is named after the module that enters it", () => {
  for (const [entry, name] of [
    ["view/items/view-code.ts", "view-code"],
    ["sandbox/network/page.ts", "sandbox-network"],
    ["@dagrejs/dagre", "dagre"],
    ["marked", "marked"],
  ] as const)
    expect(chunkName(entry)).toBe(name);
});

it("a chunk that nothing enters is named by the whole path of its last module", () => {
  for (const [module, name] of [
    ["view/controls.ts", "view.controls"],
    ["core/controls/index.ts", "core.controls"],
    ["\0rolldown/runtime.js", "rolldown.runtime"],
    ["@codemirror/view", "codemirror.view"],
  ] as const)
    expect(sharedName(module)).toBe(name);
});

describe("a message catalogue file", () => {
  it("is read as text, never run", () => {
    expect(catalogueOf('export default {"$lang":"de","run":"Ausführen"};\n')).toEqual({
      $lang: "de",
      run: "Ausführen",
    });
  });
});
