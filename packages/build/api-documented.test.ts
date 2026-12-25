/**
 * What is public is documented (docs/plan.md D150), read from the baselines of `api-surface.ts` and
 * from the documents: a page names each function, class and constant that a package exports under the
 * semver guarantee, a type is named by a page or by what such a value takes and gives, and no public
 * signature names a type that no package exports.
 */
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { describe, expect, it } from "vitest";
import { readGolden } from "./api-surface.ts";
import { root } from "./npm-common.ts";

/** The documents of who uses a package: not the decisions, the old names, or how the code is built. */
const NOT_A_USERS = /\/(plan|migrating|sizes|modules|architecture)\.md$/;

/** A public name, with the lines of its declaration and members. */
interface Public {
  readonly file: string;
  readonly subpath: string;
  readonly name: string;
  readonly value: boolean;
  readonly text: string;
}

const VALUE = /^(export )?(declare )?(abstract )?(const|let|var|function|class|enum|namespace)\b/;
/** A value that is no type as well: a signature names it only by its `typeof`. */
const VALUE_ALONE = /^(export )?(declare )?(const|let|var|function|namespace)\b/;

function publicNames(): Public[] {
  const found = new Map<string, Public & { text: string }>();
  for (const [file, surface] of readGolden())
    for (const [key, line] of surface) {
      const [, subpath, name, member] = /^name (\S+) ([\w$]+)(\..+)?$/.exec(key) ?? [];
      if (!subpath || !name) continue;
      const at = `${file} ${subpath} ${name}`;
      const known = found.get(at);
      if (known) known.text += `\n${line}`;
      else if (!member) found.set(at, { file, subpath, name, value: VALUE.test(line), text: line });
    }
  return [...found.values()];
}

/** The code in a document: its spans and its blocks. */
function codeIn(markdown: string): string[] {
  const code: string[] = [];
  const visit = (node: { type: string; value?: string; children?: unknown[] }): void => {
    if (node.type === "inlineCode" || node.type === "code") code.push(node.value ?? "");
    for (const child of node.children ?? []) visit(child as typeof node);
  };
  visit(unified().use(remarkParse).parse(markdown));
  return code;
}

/**
 * Whether a piece of code names `name`. A plain word (`request`, `object`) is also an option, a key or
 * an English word, so it counts only as a call, in an import, or alone. `MAX_*` names each constant
 * that begins so.
 */
function names(code: string, name: string): boolean {
  if (code === name) return true;
  if (/^[A-Z_]+_\*$/.test(code)) return name.startsWith(code.slice(0, -1));
  const word = `(?<![\\w$./-])${name}(?![\\w$-])`;
  return new RegExp(/^[a-z]+$/.test(name) ? `${word}\\(|import [^;]*\\{[^}]*${word}` : word).test(
    code,
  );
}

const say = ({ file, subpath, name }: Public) => `${file.replace(".txt", "")} ${subpath}: ${name}`;

/** The names a declaration uses, its texts (`"run"`) left out. */
const words = (text: string) =>
  new Set(text.replace(/"[^"]*"/g, "").match(/\b[A-Za-z_$][\w$]*\b/g));

/** Fails with each of `found`, and what to do about them. */
function none(found: readonly string[], advice: string): void {
  if (found.length > 0) expect.fail(`${advice}\n${[...found].sort().join("\n")}`);
}

describe("the public names of the npm packages (D150)", () => {
  const all = publicNames();
  const documents = globSync("docs/*.md", { cwd: root }).filter((file) => !NOT_A_USERS.test(file));
  const code = [...documents, "README.md"].flatMap((file) =>
    codeIn(readFileSync(join(root, file), "utf8")),
  );
  const inDocuments = new Set(
    [...new Set(all.map(({ name }) => name))].filter((name) => code.some((c) => names(c, name))),
  );

  it("names each value in a document", () => {
    none(
      all.filter(({ value, name }) => value && !inDocuments.has(name)).map(say),
      "Each of these is exported and in no document. Say in a page for its reader what it is for, or do not export it (D150):",
    );
  });

  it("names each type in a document, or gives it through a value that one names", () => {
    const byName = new Map<string, Public[]>();
    for (const one of all) byName.set(one.name, [...(byName.get(one.name) ?? []), one]);
    const reached = new Set(
      all.filter(({ value, name }) => value || inDocuments.has(name)).map(({ name }) => name),
    );
    // A set that grows while it is read: what each declaration names, and what those name.
    for (const name of reached)
      for (const { text } of byName.get(name) ?? [])
        for (const word of words(text)) if (byName.has(word)) reached.add(word);
    none(
      all.filter(({ value, name }) => !value && !reached.has(name)).map(say),
      "Each of these types is exported, in no document, and in no signature of a documented name. Name it in a page for its reader, or do not export it (D150):",
    );
  });

  it("names no type or class in a public signature that no package exports", () => {
    const exported = new Set(all.map(({ name }) => name));
    /** The names inside, each with the packages that declare it. */
    const inside = new Map<string, string[]>();
    for (const [file, surface] of readGolden())
      for (const [key, line] of surface) {
        const name = /^internal ([\w$]+)( \(.*\))?$/.exec(key)?.[1];
        if (name && !VALUE_ALONE.test(line)) inside.set(name, [...(inside.get(name) ?? []), file]);
      }
    // A name that the same package also exports is another thing there: whoever imports it gets the wrong one.
    const hidden = (word: string, file: string) =>
      inside.get(word)?.some((at) => at === file || !exported.has(word));
    none(
      all.flatMap((p) =>
        [...words(p.text)]
          .filter((word) => hidden(word, p.file))
          .map((word) => `${say(p)} names ${word}`),
      ),
      "Each of these names a type that a user cannot import. Export the type, or write it out where it is used (D150):",
    );
  });
});
