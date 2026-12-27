import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { brokenLinks } from "./doc-paths.ts";
import { barePaths, onMain } from "./npm-check.ts";
import { pinned } from "./npm-common.ts";
import { packedIndex, packedText, sitePages } from "./npm-docs.ts";

const repo = join(import.meta.dirname, "..", "..");
const read = (file: string) => readFileSync(join(repo, file), "utf8");
const pages = sitePages(read("docs/sites.md"));
const TAG = "v1.2.3";

describe("the documents of the core package", () => {
  const packed = new Map(pages.map((page) => [page, packedText(read(page), page, pages, TAG)]));
  packed.set("llms.txt", packedIndex(read("llms.txt"), pages, TAG));

  test("are the pages for a site's author", () => {
    expect(pages).toContain("docs/sites.md");
    expect(pages).toContain("docs/cli.md");
    expect(pages.length).toBeGreaterThan(14);
    // The index names each of them by its path in the package.
    for (const page of pages) expect(packed.get("llms.txt")).toContain(`](${page})`);
  });

  test("link to each other, and to anything else at the version's tag", () => {
    const files = [...packed.keys()];
    for (const [file, text] of packed) {
      expect(
        brokenLinks(text, file, files, (name) => packed.get(name) ?? ""),
        file,
      ).toEqual([]);
      expect(onMain(text), file).toEqual([]);
    }
    expect(barePaths(packed.get("llms.txt") as string, files)).toEqual([
      "docs/guide.md",
      "docs/protocol.md",
      "docs/architecture.md",
      "docs/plan.md",
      "docs/modules.md",
      "docs/sizes.md",
      "docs/migrating.md",
    ]);
  });
});

test("llms.txt names each page of docs/ and each template once, docs/sites.md first", () => {
  const named = [
    ...read("llms.txt").matchAll(
      /\]\(https:\/\/[^)]*\/paidia\/main\/((?:docs|templates)\/[^)]*)\)/g,
    ),
  ].map((m) => m[1] as string);
  expect(named[0]).toBe("docs/sites.md");
  const all = [
    ...readdirSync(join(repo, "docs")).filter((name) => name.endsWith(".md")),
    ...readdirSync(join(repo, "templates")),
  ];
  expect(named.map((path) => path.split("/")[1]).sort()).toEqual(all.sort());
});

test("the skill in the worker package sends its reader to the documents of that version (D150)", () => {
  const skill = ".claude/skills/new-language/SKILL.md";
  const text = packedText(read(skill), skill, [], TAG);
  for (const page of ["docs/guide.md", "docs/protocol.md", "docs/decisions"])
    expect(text).toMatch(
      new RegExp(`https://github\\.com/paidia-dev/paidia/(blob|tree)/${TAG}/${page}`),
    );
  expect(onMain(text)).toEqual([]);
  // "In this repository" is a heading of the languages' guide.
  expect(text).not.toMatch(/(?<!"In )this repository/);
});

test("a link to a file that is not packed becomes its address, whatever its form", () => {
  const text =
    "[a](a.md#x) [b](b.md#x) [b.md](b.md)\n\n[t](../templates/t) [u](https://x.org) [h](#h)\n";
  expect(packedText(`${text}[r]: b.md\n`, "docs/c.md", ["docs/a.md"], TAG)).toBe(
    `[a](a.md#x) [b](https://github.com/paidia-dev/paidia/blob/${TAG}/docs/b.md#x) [b.md](https://github.com/paidia-dev/paidia/blob/${TAG}/docs/b.md)

[t](https://github.com/paidia-dev/paidia/tree/${TAG}/templates/t) [u](https://x.org) [h](#h)
[r]: b.md
`,
  );
  expect(packedText("[r]: b.md\n", "docs/c.md", [], TAG)).toBe(
    `[r]: https://github.com/paidia-dev/paidia/blob/${TAG}/docs/b.md\n`,
  );
});

test("an address on main names the tag, and another project's stays", () => {
  expect(
    pinned(
      "github.com/paidia-dev/paidia/tree/main/a raw.githubusercontent.com/paidia-dev/paidia/main/b github.com/paidia-dev/languages/blob/main/c",
      TAG,
    ),
  ).toBe(
    `github.com/paidia-dev/paidia/tree/${TAG}/a raw.githubusercontent.com/paidia-dev/paidia/${TAG}/b github.com/paidia-dev/languages/blob/main/c`,
  );
});
