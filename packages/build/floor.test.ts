/** No code that a reader's browser runs counts on something newer than the floor (`floor.ts`, docs/plan.md D247). */
import { globSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { FLOOR, LEFT, NEWER, unlisted } from "./floor.ts";

/** The sources of what a page, a frame or a worker runs. */
const PARTS = "{protocol,data,kernel,sandbox,frame,core,view,element,worker,themes,adapters}";
const files = globSync(`packages/${PARTS}/**/*.{ts,tsx,css}`, {
  exclude: (path) => /node_modules|dist|vendor/.test(String(path)),
}).filter((path) => !/\.test\.|\.spec\.|-gen\.|[/]gen[/]/.test(path));

/** The text without its comments, which may name what the code does without. */
const code = (path: string): string =>
  readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

it("uses nothing newer than the floor, but where the file does without it", () => {
  const read = files.map((path) => [path.replace(/^packages\//, ""), code(path)] as const);
  expect(read.length).toBeGreaterThan(300);
  const found = NEWER.filter(({ since }) => since === undefined || since > FLOOR).flatMap(
    ({ id, use, asks = [] }) => [
      ...read
        .filter(([path, text]) => !asks.includes(path) && use.test(text))
        .map(([path]) => `${path} uses ${id}`),
      // A file that no longer uses it is no longer named.
      ...asks
        .filter((path) => !read.some(([at, text]) => at === path && use.test(text)))
        .map((path) => `${path} is named with ${id}, which it does not use`),
    ],
  );
  expect(found).toEqual([]);
});

it("names the same day in docs/browsers.md", () => {
  expect(readFileSync("docs/browsers.md", "utf8")).toContain(FLOOR);
});

it("has each later feature in one list, and names one that is in neither", () => {
  const listed = [...NEWER.map(({ id }) => id), ...LEFT.flatMap(({ ids }) => ids)];
  expect(listed.filter((id, i) => listed.indexOf(id) !== i)).toEqual([]);
  const known = listed.map((feature_id) => ({ feature_id }));
  const old = { feature_id: "old", baseline: { status: "newly", low_date: FLOOR } };
  expect(unlisted([...known, old, { feature_id: "next" }])).toEqual({
    missing: ["next"],
    gone: [],
  });
});
