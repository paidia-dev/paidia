// SPDX-License-Identifier: MIT OR Apache-2.0
import { expect, test } from "vitest";
import type { Graph } from "./chunks.ts";
import { notices, packageOfModule, renderNotices } from "./notices.ts";

const licence = (name: string) => ({
  name,
  version: "1.0.0",
  identifier: "MIT",
  text: `MIT License\n\nCopyright (c) ${name}\n`,
});

test("a bundled package has the files that hold it, and its licence text in the notices", () => {
  const graph: Graph = {
    "define.js": {
      modules: ["element/playground.ts", "node_modules/@scope/pkg/dist/index.js"],
      entries: [],
      imports: [],
    },
    "../chunks/b-HASH.js": {
      modules: ["node_modules/@scope/pkg/dist/x.js", "node_modules/crelt/a.js"],
      entries: [],
      imports: [],
    },
  };
  const list = notices([licence("crelt"), licence("@scope/pkg"), licence("gone")], graph);
  expect(list.map(({ name, files }) => [name, files])).toEqual([
    ["@scope/pkg", ["chunks/b-HASH.js", "element/define.js"]],
    ["crelt", ["chunks/b-HASH.js"]],
  ]);
  const text = renderNotices(list);
  expect(text.startsWith("\uFEFF# ")).toBe(true); // UTF-8, also from a server that names no charset
  expect(text).toContain("## @scope/pkg 1.0.0 (MIT)");
  expect(text).toContain("Bundled in: `chunks/b-HASH.js`, `element/define.js`");
  expect(text).toContain("Copyright (c) crelt");
  expect(text).not.toContain("gone");
});

test("a module is a package's only below node_modules", () => {
  expect(packageOfModule("node_modules/marked/lib/marked.js")).toBe("marked");
  expect(packageOfModule("node_modules/@lezer/common/dist/index.js")).toBe("@lezer/common");
  expect(packageOfModule("element/playground.ts")).toBeUndefined();
});
