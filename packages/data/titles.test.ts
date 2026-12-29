// SPDX-License-Identifier: MIT OR Apache-2.0
/** A package's titles in a language (docs/plan.md D205): which text wins, and what stays as it was. */
import { expect, it } from "vitest";
import type { L10nFile } from "../protocol/l10n.ts";
import type { Manifest } from "../protocol/manifest.ts";
import { strayTitles, titledBy, titledIn } from "./titles.ts";

const declared = {
  name: "Toy",
  description: "A toy.",
  outputs: [
    {
      id: "run",
      title: "Output",
      triggers: ["run"],
      options: [
        {
          id: "mode",
          title: "Mode",
          values: [
            { id: "a", title: "As is" },
            { id: "b", title: "Upper case" },
          ],
        },
      ],
      params: [{ id: "depth", title: "Depth", type: "integer", default: 1 }],
      parts: [{ id: "log", title: "Log" }],
    },
    { id: "constructor", title: "Constructor", triggers: ["run"] },
  ],
  groups: [{ id: "all", title: "All", outputs: ["run"] }],
  examples: [{ name: "world", code: "w" }],
} as unknown as Pick<Manifest, "name" | "description" | "outputs" | "groups" | "examples">;

/** Every title of the package, in the manifest's order. */
const titles = (d: typeof declared): (string | undefined)[] => [
  d.name,
  d.description,
  ...d.outputs.flatMap((o) => [
    o.title,
    ...(o.options ?? []).flatMap((p) => [p.title, ...p.values.map((v) => v.title)]),
    ...(o.params ?? []).map((p) => p.title),
    ...(o.parts ?? []).map((p) => p.title),
  ]),
  ...(d.groups ?? []).map((g) => g.title),
  ...d.examples.map((e) => e.name),
];

const own: Record<string, L10nFile> = {
  de: {
    name: "Spielzeug",
    description: "",
    outputs: {
      run: {
        title: "Ausgabe",
        options: { mode: { title: "Modus", values: { a: "Unverändert", b: "Groß" } } },
        params: { depth: "Tiefe" },
        parts: { log: "Protokoll" },
      },
    },
    groups: { all: "Alles" },
    examples: { world: "Welt" },
  },
  fr: { outputs: { run: { title: "Sortie" } } },
};

it("are the site's, then the package's, then the manifest's, one by one; a region has its language's", () => {
  const site = {
    de: { outputs: { run: { title: "Ergebnis", parts: { log: "" } } } },
    "de-AT": { outputs: { run: { options: { mode: { values: { a: "Wia's is" } } } } } },
  };
  // A key no file has, an empty text, and an id that every object answers to: the manifest's.
  expect(titles(titledIn(declared, "de-AT", [site, own]))).toEqual([
    ...["Spielzeug", "A toy.", "Ergebnis", "Modus", "Wia's is", "Groß", "Tiefe", "Protokoll"],
    ...["Constructor", "Alles", "Welt"],
  ]);
  expect(titles(titledIn(declared, "de", [site, own]))[4]).toBe("Unverändert");
  expect(titles(titledIn(declared, "ja", [site, own]))).toEqual(titles(declared));
  // The ids, and all else, are the package's.
  const { outputs, examples } = titledIn(declared, "de", [own]);
  expect(outputs.map(({ id, triggers }) => [id, triggers])).toEqual([
    ["run", ["run"]],
    ["constructor", ["run"]],
  ]);
  expect(examples).toEqual([{ name: "Welt", code: "w" }]);
});

it("go through what a page does to a stranger's texts, the manifest's own too", () => {
  const all = titles(titledBy(declared, [own["fr"] as L10nFile], (text) => `<${text}>`));
  expect(all.slice(0, 3)).toEqual(["<Toy>", "<A toy.>", "<Sortie>"]);
  expect(all.every((title) => /^<.*>$/.test(title ?? ""))).toBe(true);
});

it("point at something the package declares", () => {
  expect(strayTitles(declared, own["de"] as L10nFile)).toEqual([]);
  expect(
    strayTitles(declared, {
      outputs: {
        run: {
          options: { mode: { values: { c: "?" } }, speed: { title: "?" } },
          params: { size: "?" },
          parts: { err: "?" },
        },
        toString: { title: "?" },
      },
      groups: { none: "?" },
      examples: { moon: "?" },
    }),
  ).toEqual([
    "output run has no option speed",
    "option mode of run has no value c",
    "output run has no parameter size",
    "output run has no part err",
    "output toString is not declared",
    "group none is not declared",
    'example "moon" is not declared',
  ]);
});
