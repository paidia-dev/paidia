/**
 * A package's titles on a page (docs/plan.md D205): what is fetched and when, what a file must be, and
 * whose titles the site's own words are for.
 */
import { createHash } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { L10nFile, Manifest } from "../protocol/index.ts";
import type { PackageEntry } from "./package-index.ts";

const sha = (text: string) => createHash("sha256").update(text).digest("hex");
const file = (titles: L10nFile | object) => {
  const text = JSON.stringify(titles);
  return { text, hash: sha(text) };
};
const de = file({ name: "Spiel\u202ezeug", outputs: { run: { title: "Ausgabe" } } });

let served: Record<string, string>;
let fetched: string[];
let warned: string[];
let titled: typeof import("./titles.ts").titled;
let configure: typeof import("./config.ts").configure;
beforeEach(async () => {
  [served, fetched, warned] = [{ "/pg/packages/toy/l10n/de.json": de.text }, [], []];
  vi.stubGlobal("fetch", async (url: URL) => {
    fetched.push(url.pathname);
    const text = served[url.pathname];
    return new Response(text ?? "no", { status: text === undefined ? 404 : 200 });
  });
  vi.spyOn(console, "warn").mockImplementation((text: string) => void warned.push(text));
  // What the site gave is a page's own.
  vi.resetModules();
  ({ titled } = await import("./titles.ts"));
  ({ configure } = await import("./config.ts"));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const entry = (
  l10n: Manifest["l10n"],
  { provenance = "site", listed }: { provenance?: string; listed?: Manifest["l10n"] } = {},
) =>
  ({
    manifest: {
      id: "toy",
      aliases: ["t"],
      name: "Toy\u202e",
      outputs: [{ id: "run", title: "Output", triggers: ["run"] }],
      examples: [],
      ...(l10n && { l10n }),
    },
    index: { packages: [{ id: "toy", ...(listed && { l10n: listed }) }] },
    root: new URL("https://site.example/pg/index.json"),
    base: new URL("https://site.example/pg/packages/toy/"),
    provenance,
  }) as unknown as PackageEntry;
const says = async (of: PackageEntry, lang?: string) => {
  const { name, outputs } = await titled(of, lang);
  return [name, outputs[0]?.title];
};
const german = { de: { path: "l10n/de.json", hash: de.hash } };

it("cost nothing where nobody has any for the language: the manifest itself, and no request", async () => {
  const [none, some] = [entry(undefined), entry(german)];
  expect(await titled(none, "de")).toBe(none.manifest);
  expect(await titled(some, "fr")).toBe(some.manifest);
  expect(await titled(some, undefined)).toBe(some.manifest);
  configure({ titles: { other: { de: { name: "X" } } } });
  expect(await titled(none, "de")).toBe(none.manifest);
  expect(fetched).toEqual([]);
});

it("are read once from the package's file for the page's language, checked, and frozen", async () => {
  const toy = entry(german);
  expect(await says(toy, "de-CH")).toEqual(["Spiel\u202ezeug", "Ausgabe"]);
  const again = await titled(toy, "de");
  expect([again.outputs[0]?.title, Object.isFrozen(again.outputs[0])]).toEqual(["Ausgabe", true]);
  expect(fetched).toEqual(["/pg/packages/toy/l10n/de.json"]);
});

it("are the manifest's where the file is not the one it names, or not sound; the next ask tries again", async () => {
  const wrong = entry({ de: { path: "l10n/de.json", hash: sha("other") } });
  expect(await says(wrong, "de")).toEqual(["Toy\u202e", "Output"]);
  const bad = file({ outputs: { run: { title: 5 } } });
  served["/pg/packages/toy/l10n/de.json"] = bad.text;
  const toy = entry({ de: { path: "l10n/de.json", hash: bad.hash } });
  expect(await says(toy, "de")).toEqual(["Toy\u202e", "Output"]);
  await says(toy, "de");
  expect(fetched).toHaveLength(3);
  expect(warned).toEqual([
    expect.stringMatching(/^paidia: titles of toy: .*l10n\/de\.json/),
    expect.stringMatching(/^paidia: titles of toy: l10n\/de\.json: .*outputs\.run\.title/),
    expect.any(String),
  ]);
});

it("are the site's own first, by id or alias, the later call's before; a title of nothing is told once", async () => {
  configure({ titles: { toy: { de: { name: "Unser", outputs: { run: { title: "Eins" } } } } } });
  configure({
    titles: { t: { de: { outputs: { run: { title: "Zwei" }, gone: { title: "?" } } } } },
  });
  const toy = entry(german);
  expect(await says(toy, "de")).toEqual(["Unser", "Zwei"]);
  await says(toy, "de-AT");
  expect(warned).toEqual(["paidia: titles of toy: output gone is not declared"]);
  // The manifest's own language too: a site may say other words than the package.
  configure({ titles: { toy: { en: { outputs: { run: { title: "Result" } } } } } });
  expect(await says(entry(undefined), "en-GB")).toEqual(["Toy\u202e", "Result"]);
  expect(() => configure({ titles: { toy: { de: { output: {} } as object } } })).toThrow(
    /configure\(\{ titles \}\)\.toy\.de/,
  );
});

it("of a stranger's package are cleaned in any language, and never the site's", async () => {
  configure({ titles: { toy: { de: { name: "Unser" } } } });
  const theirs = entry(german, { provenance: "foreign" });
  expect(await says(theirs, "de")).toEqual(["Spielzeug", "Ausgabe"]);
  expect(await says(theirs, undefined)).toEqual(["Toy", "Output"]);
});

it("are those the built directory lists, which hold the package's already", async () => {
  const both = file({ outputs: { run: { title: "Vom Bau" } } });
  served["/pg/packages/titles/toy/de.json"] = both.text;
  const listed = { de: { path: "packages/titles/toy/de.json", hash: both.hash } };
  expect(await says(entry(german, { listed }), "de")).toEqual(["Toy\u202e", "Vom Bau"]);
  expect(fetched).toEqual(["/pg/packages/titles/toy/de.json"]);
});
