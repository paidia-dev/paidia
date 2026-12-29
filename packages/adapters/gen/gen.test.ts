import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { ATTRIBUTES, type AttributeRow, readAttribute } from "../../data/attributes.ts";
import { readHeading } from "./decisions.ts";
import { attributeType, liveSentence } from "../../element/api.ts";
import { elements, newImports, tsType } from "./model.ts";
import { FRAMEWORKS, type Framework, surface } from "./baseline.ts";
import { forUsers, generatedFiles } from "./index.ts";
import { SWITCHES } from "./switches.ts";

const root = join(import.meta.dirname, "..", "..", "..");

describe("files printed from the elements' API (docs/plan.md D87)", () => {
  for (const [file, text] of generatedFiles())
    test(`${file} is what the generators print`, () => {
      expect(readFileSync(join(root, file), "utf8")).toBe(text);
    });

  test("the words of the table of what a playground can go without are ones their rows take (D228)", () => {
    for (const [name, rows] of Object.entries(SWITCHES))
      for (const { value } of rows)
        expect(readAttribute(ATTRIBUTES[name as keyof typeof SWITCHES], value), name).toEqual({
          value: expect.anything(),
        });
  });

  test("every attribute and property is a prop of its wrapper", () => {
    for (const e of elements()) {
      expect(e.attributes.length).toBeGreaterThan(0);
      for (const a of e.attributes) expect(a.attribute.length).toBeGreaterThan(0);
    }
    const playground = elements().find((e) => e.tag === "paidia-playground");
    expect(playground?.attributes.map((a) => a.prop)).toContain("readOnly");
    expect(playground?.attributes.map((a) => a.prop)).toContain("storageKey");
    expect(playground?.attributes.filter((a) => a.byLanguage).map((a) => a.prop)).toEqual(["wrap"]);
    expect(playground?.attributes.map((a) => a.prop)).not.toContain("outputs");
    expect(playground?.properties.map((p) => p.prop)).toEqual(
      expect.arrayContaining(["setup", "prelude", "tests", "examples"]),
    );
    // A slot named like an attribute is told apart: one prop for two things would be a clash.
    expect(playground?.slots.map((s) => s.prop)).toEqual(
      expect.arrayContaining(["toolbarSlot", "runIcon"]),
    );
  });

  // Each JSX wrapper spells `readonly` and `for` as its framework's own JSX does (D127).
  test.each([
    ["react", "node_modules/@types/react/index.d.ts"],
    ["preact", "node_modules/preact/src/dom.d.ts"],
    ["solid", "node_modules/@solidjs/web/types/jsx.d.ts"],
  ])("%s: the props for readonly and for are its JSX's attributes", (name, types) => {
    const wrapper = readFileSync(
      join(root, "packages", "adapters", name, "generated", "components.ts"),
      "utf8",
    );
    const jsx = readFileSync(join(root, types), "utf8");
    const spelt = [
      /\n\s+(\w+): "readonly",/.exec(wrapper)?.[1],
      /\n\s+(\w+): "for",/.exec(wrapper)?.[1],
    ];
    expect(spelt.every((n) => n !== undefined)).toBe(true);
    for (const n of spelt) expect(jsx).toMatch(new RegExp(`\\n\\s+${n}\\?:`));
    // One convention in a package: the names of Solid are the attributes' own.
    if (name === "solid") expect(spelt).toEqual(["readonly", "for"]);
  });

  // One rule in a package (D127): React and Preact name the element's property, the other four the
  // attribute. They differ where the property says more than the attribute, as a time's unit.
  test.each([
    ["react", "components.ts", (a: string) => `\\n\\s+(\\w+): "${a}",`],
    ["preact", "components.ts", (a: string) => `\\n\\s+(\\w+): "${a}",`],
    ["solid", "components.ts", (a: string) => `\\n\\s+(\\w+): "${a}",`],
    ["vue", "components.ts", (a: string) => `\\n\\s+(\\w+): "${a}",`],
    ["svelte", "specs.ts", (a: string) => `\\n\\s+(\\w+): "${a}",`],
    ["angular", "components.ts", (a: string) => `"\\[attr\\.${a}\\]": "(\\w+)\\(\\)`],
  ] as const)("%s: a prop is spelt by its package's one rule", (name, file, prop) => {
    const wrapper = readFileSync(
      join(root, "packages", "adapters", name, "generated", file),
      "utf8",
    );
    const dashed = (elements().find((e) => e.tag === "paidia-playground")?.attributes ?? []).filter(
      (a) => a.attribute.includes("-"),
    );
    expect(dashed.map((a) => a.attribute)).toEqual(
      expect.arrayContaining(["storage-key", "run-timeout"]),
    );
    const property = name === "react" || name === "preact";
    expect(dashed.map((a) => new RegExp(prop(a.attribute)).exec(wrapper)?.[1])).toEqual(
      dashed.map((a) => (property ? a.prop : a.camel)),
    );
    expect(dashed.find((a) => a.attribute === "run-timeout")).toMatchObject({
      prop: "runTimeoutMs",
      camel: "runTimeout",
    });
  });

  test("what the generators do not know throws, with its name", () => {
    const row = { type: "string", live: "view" } as const;
    expect(() => attributeType({ ...row, type: "date" } as never)).toThrow("date");
    expect(() => liveSentence({ ...row, live: "later" } as never)).toThrow("later");
    expect(() => tsType("PlaygroundModel | Widget", newImports())).toThrow("Widget");
  });

  test("editor data names every element and attribute, and offers a row's words", () => {
    const files = Object.fromEntries(generatedFiles());
    const html = JSON.parse(files["packages/element/html-custom-data.json"] ?? "") as {
      tags: { name: string; attributes: { name: string; values?: { name: string }[] }[] }[];
    };
    const offered = (tag: string, name: string) =>
      html.tags
        .find((t) => t.name === tag)
        ?.attributes.find((a) => a.name === name)
        ?.values?.map((v) => v.name);
    for (const [name, row] of Object.entries(ATTRIBUTES) as [string, AttributeRow][])
      if (row.values) expect(offered("paidia-playground", name), name).toEqual(row.values);
    const web = JSON.parse(files["packages/element/web-types.json"] ?? "") as {
      contributions: { html: { elements: { name: string; attributes: { name: string }[] }[] } };
    };
    for (const e of elements()) {
      const tag = html.tags.find((t) => t.name === e.tag);
      const entry = web.contributions.html.elements.find((t) => t.name === e.tag);
      for (const a of e.attributes) {
        expect(tag?.attributes.map((x) => x.name)).toContain(a.attribute);
        expect(entry?.attributes.map((x) => x.name)).toContain(a.attribute);
      }
    }
  });
});

test.each([
  "Shown once (D95).",
  "The goals of a proof (D5).",
  "See docs/plan.md.",
  "A `remake` attribute.",
])("a text for users is refused with a word of ours: %s", (text) => {
  expect(() => forUsers(["docs/elements.md", `First.\n${text}`])).toThrow("docs/elements.md");
  expect(forUsers(["docs/elements.md", "First."])).toEqual(["docs/elements.md", "First."]);
});

test("a decision's file opens with its own number (docs/plan.md D144)", () => {
  expect(readHeading("D7.md", "# D7. A title (2026-12-11)\n\nText.\n")).toEqual({
    number: 7,
    title: "A title (2026-12-11)",
  });
  expect(() => readHeading("D7.md", "# D8. A title (2026-12-11)\n")).toThrow(
    "docs/decisions/D7.md",
  );
  expect(() => readHeading("D07.md", "# D7. A title (2026-12-11)\n")).toThrow("D07.md");
});

// What the six packages export: the same names for the same things, and a reason where they differ
// (docs/plan.md D154). A row names a thing in each package that has it.
const SAME = [
  "controlView",
  "defineElements",
  "itemView",
  "PaidiaControlElement",
  "PaidiaControlEventMap",
  "PaidiaOutputElement",
  "PaidiaOutputEventMap",
  "PaidiaPlaygroundElement",
  "PaidiaPlaygroundEventMap",
  "PaidiaTabsElement",
  "PaidiaTabsEventMap",
  "Playground",
  "PlaygroundControl",
  "PlaygroundModel",
  "PlaygroundOutput",
  "PlaygroundSnapshot",
  "PlaygroundTabs",
  "Selectable",
  "SiteItem",
  "SiteItemViewHandle",
];
const ALL_BUT_ANGULAR = ["react", "preact", "vue", "svelte", "solid"] as const;
const USE = ["react", "preact", "vue"] as const;
const DIFFERENT: readonly { names: Partial<Record<Framework, string>>; why: string }[] = [
  ...["ItemView", "ControlView"].map((view) => ({
    names: {
      ...Object.fromEntries(ALL_BUT_ANGULAR.map((f) => [f, `${view}Props`])),
      angular: `${view}Inputs`,
    },
    why: "an Angular view component takes signal inputs, not props",
  })),
  ...["Playground", "PlaygroundOutput", "PlaygroundControl", "PlaygroundTabs"].map((c) => ({
    names: Object.fromEntries(["react", "preact", "svelte", "solid"].map((f) => [f, `${c}Props`])),
    why: "a Vue component declares its props at run time (ComponentProps reads them); an Angular component has inputs",
  })),
  {
    names: {
      ...Object.fromEntries(USE.map((f) => [f, "usePlaygroundState"])),
      svelte: "playgroundState",
      solid: "createPlaygroundState",
      angular: "playgroundSignal",
    },
    why: "each framework's own word: a hook or composable is use…, a Solid primitive create…, an Angular one a signal, a Svelte helper has no prefix",
  },
  {
    names: {
      ...Object.fromEntries(USE.map((f) => [f, "useElementPlayground"])),
      svelte: "elementPlayground",
      solid: "createElementPlayground",
      angular: "elementPlayground",
    },
    why: "as the model hook; Solid's returns the model and the ref to give the element",
  },
  {
    names: { vue: "ElementSource", angular: "PlaygroundSource" },
    why: "what the element hook takes where it is more than the element: Vue's template ref of a component, Angular's model, element or ElementRef",
  },
  {
    names: { vue: "PropOf" },
    why: "the type of a component's prop, which the signatures of Vue's itemView and controlView read",
  },
];
const SUBPATHS: Record<Framework, string[]> = {
  // `./server`: a React Server Component's StaticCode; `./signals`: Preact's signals, an optional
  // peer; `./types`: the bare elements' types for a framework whose JSX or templates cannot import them.
  react: [".", "./server"],
  preact: [".", "./signals"],
  vue: [".", "./types"],
  svelte: [".", "./types"],
  solid: [".", "./types"],
  angular: ["."],
};

describe("the framework packages (docs/plan.md D154)", () => {
  test.each(FRAMEWORKS)("%s exports the names the others do, but for the table's reasons", (f) => {
    const { subpaths, names } = surface(f);
    expect(subpaths).toEqual(SUBPATHS[f]);
    const atRoot = [...names.keys()].filter((k) => k.startsWith(". ")).map((k) => k.slice(2));
    const expected = [...SAME, ...DIFFERENT.flatMap((row) => row.names[f] ?? [])];
    expect(atRoot.sort()).toEqual(expected.sort());
  });

  // A type every package exports is one type: the same declaration and members in all six.
  test("a type in SAME is declared alike in every package", () => {
    const declared = (f: Framework, name: string) => {
      const { names, members } = surface(f);
      const own = [...members].filter(([key]) => key.startsWith(`. ${name}.`));
      return { declaration: names.get(`. ${name}`), members: own.sort() };
    };
    const types = SAME.filter((name) =>
      /^(type|interface) /.test(declared("react", name).declaration ?? ""),
    );
    expect(types.length).toBeGreaterThan(0);
    for (const name of types) {
      for (const f of FRAMEWORKS)
        expect(declared(f, name), `${f}: ${name}`).toEqual(declared("react", name));
    }
  });

  // A thing every package has under one name belongs in SAME, not here with a reason.
  test("every difference is one", () => {
    for (const row of DIFFERENT) {
      const spelt = FRAMEWORKS.map((f) => row.names[f]);
      expect(spelt.every((n) => n === spelt[0])).toBe(false);
    }
  });
});
