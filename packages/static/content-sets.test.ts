/**
 * What content may set, per notation (docs/plan.md D139). Each notation a stranger's text can
 * reach is given every attribute name of the elements, a few more, and values that probe its
 * checks; what reaches the element is printed to `tests/golden/content-sets/<notation>.txt` and
 * compared with the file. The notations: a Markdown fence (by default, and with every `allow`),
 * the same names as `data-pg-*` of a block the rehype plugin reads, `upgrade()`'s `data-pg-*`, the
 * static renderer's input, and the Astro component's props.
 *
 * A difference is a change of what page content may set: the author's call (AGENTS.md rule 5).
 * `UPDATE_GOLDEN=1` rewrites the files; never use it without the author's approval.
 */
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ts from "typescript";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import {
  ATTRIBUTES,
  CONTROL_ATTRIBUTES,
  GLOBAL_CONTENT,
  OUTPUT_ATTRIBUTES,
  TABS_ATTRIBUTES,
} from "../data/attributes.ts";
import { ALLOWABLE_FENCE_ATTRIBUTES } from "../data/fence.ts";
import { allowedAttributes } from "../element/upgrade.ts";
import { Fences } from "../markdown/fences.ts";
import { rehypePlaygrounds } from "../markdown/rehype.ts";
import { renderStatic } from "./index.ts";

const root = join(import.meta.dirname, "..", "..");
const goldens = join(root, "tests", "golden", "content-sets");

/**
 * Every row of the elements' tables and of `GLOBAL_CONTENT` (a row added is a name probed),
 * HTML's own that matter, and names a page might try.
 */
const NAMES = [
  ...new Set([
    ...[ATTRIBUTES, OUTPUT_ATTRIBUTES, CONTROL_ATTRIBUTES, TABS_ATTRIBUTES, GLOBAL_CONTENT].flatMap(
      (table) => Object.keys(table),
    ),
    ...["id", "title", "class", "style", "slot", "part", "lang", "dir", "hidden", "is"],
    ...["src", "integrity", "sandbox", "srcdoc", "onclick", "href", "data-x", "attach"],
    ...["session", "notes", "follow-delay", "sources", "frames", "remotes", "consent"],
  ]),
].sort();

/** Values that probe each check: names, lists, the closed vocabularies, text, bounds. */
const PROBES = [
  "",
  "a",
  "a b",
  " a  b ",
  "A-b_1",
  "1a",
  "a.b",
  ...["none", "plain", "basic", "full", "default", "vim", "run", "edit", "focus", "shown", "all"],
  ...["local", "indexeddb", "split", "eager", "idle"],
  ...["stdin", "argv options,stdin argv", "semantic-tokens hover", "hover x", "acme.submit run"],
  // A control left out, one of the editor's own parts, and a list with commas (D228).
  ...["default -reset", "hover line-numbers", "hover,folding"],
  ...["Run", "false", "true", "0", "-1", "500"],
  ...["location", "getElementById"],
  ...["https://evil.example/x.js", "javascript:alert(1)", "<b>&\"'</b>"],
  "a\u0000b\u001fc\u007fd\u0085e\u009f",
  '{1} /a+/ "w" ins={2-3}',
  "a".repeat(64),
  "a".repeat(65),
  Array.from({ length: 17 }, (_, i) => `n${i}`).join(" "),
  "x".repeat(1001),
];

/** A value as the files show it: JSON with every control character escaped, a long run of one character shortened. */
const shown = (value: string): string =>
  value.length > 40 && new Set(value).size === 1
    ? `${shown(value[0] as string)}×${value.length}`
    : JSON.stringify(value).replace(
        /[\u007f-\u009f]/g,
        (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`,
      );

/** Words joined into lines of at most 100 characters: the first after `head`, the rest under it. */
const wrapped = (head: string, words: readonly string[]): string[] => {
  const lines: string[] = [];
  for (const word of words) {
    const last = lines.length - 1;
    if (last >= 0 && (lines[last] as string).length + word.length < 100) lines[last] += ` ${word}`;
    else lines.push(`${last < 0 ? head : " ".repeat(head.length)}${word}`);
  }
  return lines;
};

/** The attributes of the first `<paidia-playground>` tag of some HTML, unescaped. */
function attributesOf(html: string): Record<string, string> {
  const tag = /<paidia-playground([^>]*)>/.exec(html)?.[1] ?? "";
  const out: Record<string, string> = {};
  for (const [, name, value] of tag.matchAll(/\s([^\s="'>]+)(?:="([^"]*)")?/g))
    out[name as string] = (value ?? "")
      .replaceAll("&quot;", '"')
      .replaceAll("&#39;", "'")
      .replaceAll("&lt;", "<")
      .replaceAll("&gt;", ">")
      .replaceAll("&amp;", "&");
  return out;
}

/** What a probe adds to or changes on the element, beside what it has with no probe. */
const changed = (base: Record<string, string>, made: Record<string, string>) =>
  Object.entries(made).filter(([name, value]) => base[name] !== value);

/**
 * The text of one notation: for each name that takes something, the probes it keeps as they are,
 * then each other result with the probes that give it (`{name=value}` where another attribute
 * moves); then the names that take nothing.
 */
function print(
  title: string,
  base: Record<string, string>,
  ask: (name: string, probe: string) => Record<string, string> | undefined,
  extra: [string, string[]][] = [],
): string {
  const lines = [`# ${title}`];
  const refused: string[] = [];
  for (const name of NAMES) {
    const kept: string[] = [];
    const results = new Map<string, string[]>();
    for (const probe of PROBES) {
      const moved = changed(base, ask(name, probe) ?? {});
      if (moved.length === 0) continue;
      const [first] = moved;
      if (moved.length === 1 && first?.[0] === name && first[1] === probe) {
        kept.push(shown(probe));
        continue;
      }
      const result =
        moved.length === 1 && first?.[0] === name
          ? shown(first[1])
          : `{${moved.map(([n, v]) => `${n}=${shown(v)}`).join(", ")}}`;
      results.set(result, [...(results.get(result) ?? []), shown(probe)]);
    }
    if (kept.length === 0 && results.size === 0) {
      refused.push(name);
      continue;
    }
    lines.push(name);
    if (kept.length > 0) lines.push(...wrapped("  kept: ", kept));
    for (const [result, probes] of results) lines.push(...wrapped(`  → ${result} from: `, probes));
  }
  for (const [heading, rows] of extra) lines.push(heading, ...rows.map((row) => `  ${row}`));
  lines.push(...wrapped("not taken as a value: ", refused));
  return `${lines.join("\n")}\n`;
}

/** Compares with the golden, or writes it under `UPDATE_GOLDEN=1`. */
function golden(file: string, text: string): void {
  const path = join(goldens, file);
  if (process.env["UPDATE_GOLDEN"] === "1") {
    writeFileSync(path, text);
    return;
  }
  expect(
    existsSync(path) ? readFileSync(path, "utf8") : "",
    `${file}: what content may set moved; that is the author's call (AGENTS.md rule 5)`,
  ).toBe(text);
}

const quoted = (value: string) => `"${value.replace(/[\\"]/g, "\\$&")}"`;

let dir = "";

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "pg-content-sets-"));
  await mkdir(join(dir, "packages", "echo.abc"), { recursive: true });
  await writeFile(
    join(dir, "index.json"),
    JSON.stringify({ packages: [{ id: "echo", aliases: [], path: "packages/echo.abc/" }] }),
  );
  await writeFile(
    join(dir, "packages", "echo.abc", "manifest.json"),
    // A line comment, as a package whose fences may carry notes has (D96).
    JSON.stringify({ grammar: { path: "g.json" }, editor: { comments: { line: "//" } } }),
  );
  await writeFile(
    join(dir, "packages", "echo.abc", "g.json"),
    JSON.stringify({ name: "echo", scopeName: "source.echo", patterns: [] }),
  );
  if (process.env["UPDATE_GOLDEN"] === "1") await mkdir(goldens, { recursive: true });
});

describe("what content may set", () => {
  for (const allow of [false, true]) {
    const suffix = allow ? "-allow" : "";
    const options = () => ({
      dir,
      base: "/p/",
      ...(allow ? { allow: [...ALLOWABLE_FENCE_ATTRIBUTES] } : {}),
    });

    test(`a fence's meta${allow ? ", with every allow" : ""}`, () => {
      const fences = new Fences(options());
      const element = (meta: string) =>
        attributesOf(fences.document().convert({ lang: "echo", meta, value: "echo" }) ?? "");
      const base = element("playground");
      const words = NAMES.flatMap((name) =>
        changed(base, element(`playground ${name}`)).map(
          ([n, v]) => `${name} → {${n}=${shown(v)}}`,
        ),
      );
      const marks = PROBES.flatMap((probe) =>
        changed(base, element(`playground ${probe}`))
          .filter(([n]) => n === "markers")
          .map(([, v]) => `${shown(probe)} → ${shown(v)}`),
      );
      golden(
        `fence${suffix}.txt`,
        print(
          `a fence's \`name=value\`${allow ? `, with allow: ${ALLOWABLE_FENCE_ATTRIBUTES.join(", ")}` : ", by default"}`,
          base,
          (name, probe) => element(`playground ${name}=${quoted(probe)}`),
          [
            ["(a bare word)", words],
            ["(the fence's own markers)", marks],
          ],
        ),
      );
    });

    test(`a block's data-pg-* the rehype plugin reads${allow ? ", with every allow" : ""}`, () => {
      const camel = (name: string) =>
        `dataPg${name.replace(/(^|-)([a-z])/g, (_, __, c: string) => c.toUpperCase())}`;
      const element = (properties: Record<string, string>) => {
        const code = {
          type: "element",
          tagName: "code",
          properties: { className: ["language-echo"], dataMeta: "playground", ...properties },
          children: [{ type: "text", value: "echo" }],
        };
        const tree = {
          type: "root",
          children: [{ type: "element", tagName: "pre", properties: {}, children: [code] }],
        };
        rehypePlaygrounds(options())(tree);
        const [node] = tree.children as { value?: string }[];
        return attributesOf(node?.value ?? "");
      };
      const base = element({});
      golden(
        `rehype${suffix}.txt`,
        print(
          `a block's \`data-pg-*\` (rehype)${allow ? `, with allow: ${ALLOWABLE_FENCE_ATTRIBUTES.join(", ")}` : ", by default"}`,
          base,
          (name, probe) => element({ [camel(name)]: probe }),
        ),
      );
    });
  }

  test("upgrade()'s data-pg-*", () => {
    // `window` and `document` as far as `upgrade()` reads them: an id that names a property of
    // either is refused (`location`, `getElementById`).
    vi.stubGlobal("window", { location: {} });
    vi.stubGlobal("document", { getElementById: () => null });
    try {
      const element = (name: string, probe: string) =>
        allowedAttributes(
          { getAttribute: (n: string) => (n === `data-pg-${name}` ? probe : null) } as Element,
          null,
        );
      golden("upgrade.txt", print("upgrade()'s `data-pg-*` of a <pre>", {}, element));
    } finally {
      vi.unstubAllGlobals();
    }
  });

  test("the static renderer's input", () => {
    const element = (input: Partial<Parameters<typeof renderStatic>[0]>) =>
      attributesOf(renderStatic({ language: "echo", code: "echo", ...input }));
    const base = element({});
    /** The element for one attribute. A name that is the site's to give is refused: it sets nothing. */
    const given = (name: string, value: string | boolean) => {
      try {
        return element({ attributes: { [name]: value } });
      } catch (error) {
        expect(String(error)).toContain(
          `TypeError: renderStatic: ${name}: the site's own attributes`,
        );
        return base;
      }
    };
    const flags = NAMES.flatMap((name) =>
      [true, false].flatMap((flag) =>
        changed(base, given(name, flag)).map(([n, v]) => `${name}: ${flag} → {${n}=${shown(v)}}`),
      ),
    );
    const marks = PROBES.flatMap((probe) =>
      changed(base, element({ markers: probe })).map(
        ([n, v]) => `${shown(probe)} → {${n}=${shown(v)}}`,
      ),
    );
    golden(
      "static.txt",
      print("renderStatic(input): `input.attributes`, text", base, given, [
        ["(input.attributes, true and false)", flags],
        ["(input.markers)", marks],
      ]),
    );
  });

  test("the Astro component's props", () => {
    const source = readFileSync(join(root, "packages", "astro", "Playground.astro"), "utf8");
    const front = /^---\n([\s\S]*?)\n---/.exec(source)?.[1] ?? "";
    // The component's script as a TypeScript module beside it, so that its imports resolve.
    const file = join(root, "packages", "astro", "Playground.astro.ts");
    const options: ts.CompilerOptions = {
      strict: true,
      exactOptionalPropertyTypes: true,
      noEmit: true,
      skipLibCheck: true,
      target: ts.ScriptTarget.ES2023,
      module: ts.ModuleKind.Preserve,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      allowImportingTsExtensions: true,
      types: [],
      lib: ["lib.es2023.d.ts", "lib.dom.d.ts"],
      // The package's own names, as a site that installed it resolves them.
      paths: {
        "@paidia/core/static": [join(root, "packages", "static", "index.ts")],
        "@paidia/core/data": [join(root, "packages", "data", "index.ts")],
      },
    };
    const host = ts.createCompilerHost(options);
    const read = host.getSourceFile.bind(host);
    host.getSourceFile = (name, language) =>
      name === file ? ts.createSourceFile(name, front, language) : read(name, language);
    host.fileExists = (
      (exists) => (name: string) =>
        name === file || exists(name)
    )(host.fileExists.bind(host));
    const program = ts.createProgram([file], options, host);
    const checker = program.getTypeChecker();
    const sourceFile = program.getSourceFile(file);
    const props = sourceFile?.statements.find(
      (s): s is ts.InterfaceDeclaration | ts.TypeAliasDeclaration =>
        (ts.isInterfaceDeclaration(s) || ts.isTypeAliasDeclaration(s)) && s.name.text === "Props",
    );
    expect(props, "Playground.astro declares its Props").toBeDefined();
    const type = checker.getTypeAtLocation((props as ts.InterfaceDeclaration).name);
    const lines = checker
      .getPropertiesOfType(type)
      .map((p) => {
        const optional = (p.flags & ts.SymbolFlags.Optional) !== 0 ? "?" : "";
        const shape = checker.typeToString(
          checker.getTypeOfSymbolAtLocation(p, props as ts.Node),
          undefined,
          ts.TypeFormatFlags.NoTruncation,
        );
        return `${p.name}${optional}: ${shape}`;
      })
      .sort();
    // Every attribute of the element is a prop but `base`, which the integration gives (D264).
    const rows = Object.keys({ ...GLOBAL_CONTENT, ...ATTRIBUTES }).filter(
      (name) => name !== "base",
    );
    const names = lines.map((line) => line.replace(/\??: .*/, ""));
    expect(names).toEqual(expect.arrayContaining(rows));
    const fences = new Fences({ dir, base: "/" });
    // The component's own code knows the same: it says of a wrong value what it takes.
    for (const name of [...names, "base", "class"])
      expect(
        () => fences.component({ language: "echo", code: "x", [name]: Symbol() }),
        name,
      ).toThrow(names.includes(name) ? /^(?!.*is no prop of it)/ : "is no prop of it");
    golden(
      "astro.txt",
      `# the Astro component's props (each but language, code, markers and outputs is checked as a site's default is, and written as the site's own attribute)\n${lines.join("\n")}\n`,
    );
  });
});

afterAll(async () => {
  if (dir) await rm(dir, { recursive: true });
});
