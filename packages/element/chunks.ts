/**
 * The graph of a built `element/` directory and the table that pins it
 * (docs/plan.md D88). The build writes `chunks.json` beside the chunks: each module's
 * SHA-384 (a Subresource Integrity value) and the files it imports statically.
 * `loader.ts` reads it to load the graph with each module checked; `embed.js`
 * holds the same table, so the page's one `integrity` on that script pins all.
 *
 * Dynamic imports (the editor, the language server's client, the item views, the
 * upgrader) go through a guard the loader installs: the build rewrites each
 * `import("./x.js")` into `guard("./x.js", import.meta.url)`, then `import()`,
 * so a lazy chunk is checked before it is fetched. Without a loader the guard
 * is absent and the import is as it was. The specifier may be in any of
 * JavaScript's quotes: `"`, `'`, or a template literal without a substitution, which
 * the minifier writes. `define.js` also exports its own `import.meta.url`
 * (`paidiaModuleUrl`): the loader refuses a `define.js` that ran from another
 * directory than the table's, where its lazy imports would be in no table.
 *
 * `writeChunkTable` fails the build on an `import(` that is not behind the guard
 * (a computed or interpolated specifier among them; `loader.js`, which checks what it
 * imports itself, aside) and on an import of a file the table does not list.
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import type { Asset, ChunkEntry, ChunkTable } from "./loader.ts";

export type { Asset, ChunkEntry, ChunkTable };

/** The symbol under which the loader leaves its guard (a global, so every copy of a chunk finds it). */
export const GUARD = "paidia.guard";

/**
 * The name of the chunk that holds the module `entry` (a path below `packages/`, or an npm
 * package's name), before its hash: the file's own name, the package's without its scope. A
 * switch's page side, `sandbox/<switch>/page.ts` (D119), is `sandbox-<switch>`: every switch has a
 * `page.ts`, and the check of the default sandbox finds them by that name.
 */
export function chunkName(entry: string): string {
  const switchPage = /^sandbox\/([a-z-]+)\/page\.ts$/.exec(entry);
  return switchPage ? `sandbox-${switchPage[1]}` : basename(entry, ".ts");
}

/** What the bundler put in a file of the elements. A module is a path below `packages/` or `node_modules/`. */
export interface BuiltFile {
  /** The modules it holds. */
  modules: string[];
  /** Those among them that an `import()` or a page enters it by. */
  entries: string[];
  /** The files it imports statically, and by `import()`. */
  imports: string[];
  dynamicImports: string[];
}

/** The bundler's account of a build, by file. For the tools: it is in no built directory. */
export type Graph = Readonly<Record<string, BuiltFile>>;

/** What `define.js` gains: its own URL, for the loader to compare. */
const MODULE_URL = "\nexport const paidiaModuleUrl = import.meta.url;\n";

export const sri = (bytes: Uint8Array | string, algorithm: "sha256" | "sha384" = "sha384") =>
  `${algorithm}-${createHash(algorithm).update(bytes).digest("base64")}`;

/**
 * A literal naming a module of the directory: `"./x.js"`, `'./x.js'` or `` `./x.js` ``,
 * with no `${`, escape or line break. Group 1 is the quote, group 2 the specifier.
 */
const SPECIFIER = String.raw`(["'\x60])(\.\/(?:(?!\$\{)[^"'\x60\\\n])+)\1`;

/** `import(<SPECIFIER>)`, not part of a longer name. */
const LAZY = new RegExp(String.raw`(?<![\w$.])import\(\s*${SPECIFIER}\s*\)`, "g");

/**
 * A static `import` or `export … from` anywhere on a line (minified code is one line),
 * not a word inside a string; group 2 is the specifier, which may be any string.
 */
const STATIC = /(?<![\w$."'`])(?:import|export)\b\s*(?:[^;"'`()]*?\bfrom\s*)?(["'])([^"'\n]*)\1/g;

/** The specifiers of a built module's static imports and of its lazy imports of sibling files. */
export function importsOf(source: string): { static: string[]; dynamic: string[] } {
  const siblings = (pattern: RegExp) =>
    [...source.matchAll(pattern)]
      .map((m) => m[2])
      .filter((s): s is string => s?.startsWith("./") === true);
  return { static: siblings(STATIC), dynamic: siblings(LAZY) };
}

/** A shared chunk the bundler split: `<name>-<hash>.js`, which no entry carries. */
const SPLIT = /^[\w.-]+-[A-Za-z0-9_-]{8}\.js$/;

/**
 * Merges each split chunk under `limit` bytes that imports nothing into the modules that
 * import it (docs/plan.md D112): a request and a table entry cost more than the few bytes a
 * copy adds. Its code becomes an immediate function at the place of the import, so its names
 * cannot meet the importer's. A chunk that is imported lazily, or in a form this does not
 * read (a default or namespace import, a side-effect import), stays. Returns the names merged.
 */
export function inlineTinyChunks(dir: string, limit = 1100): string[] {
  const names = readdirSync(dir).filter((n) => n.endsWith(".js"));
  const source = new Map(names.map((n) => [n, readFileSync(join(dir, n), "utf8")]));
  const merged: string[] = [];
  const named = (list: string) =>
    list
      .split(",")
      .map((part) => part.trim())
      .filter((part) => part !== "")
      .map((part) => {
        const [from, to] = part.split(/\s+as\s+/);
        return [from as string, to ?? (from as string)] as const;
      });
  for (const tiny of names.filter((n) => SPLIT.test(n))) {
    const code = source.get(tiny) as string;
    if (code.length >= limit) continue;
    const parsed = importsOf(code);
    const exported = /^([\s\S]*?)export\s*\{([^}]*)\}\s*;?\s*$/.exec(code);
    if (parsed.static.length > 0 || parsed.dynamic.length > 0 || !exported) continue;
    const body = exported[1] as string;
    const exports = named(exported[2] as string);
    const spec = `./${tiny}`;
    const importers = names.filter((n) => n !== tiny && source.get(n)?.includes(tiny));
    const statement = (file: string) =>
      new RegExp(
        String.raw`import\s*\{([^}]*)\}\s*from\s*(["'\x60])${spec.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\2\s*;?`,
      ).exec(source.get(file) as string);
    const lazy = importers.some((n) => importsOf(source.get(n) as string).dynamic.includes(spec));
    // Every mention of the chunk must be the one import statement we can rewrite.
    const readable = importers.every((n) => {
      const m = statement(n);
      return m !== null && (source.get(n) as string).split(tiny).length === 2;
    });
    if (lazy || importers.length === 0 || !readable) continue;
    const returns = exports.map(([local, as]) => `${as}:${local}`).join(",");
    for (const file of importers) {
      const text = source.get(file) as string;
      const m = statement(file) as RegExpExecArray;
      const wanted = named(m[1] as string)
        .map(([as, local]) => (as === local ? as : `${as}:${local}`))
        .join(",");
      const replacement = `const{${wanted}}=(()=>{${body}return{${returns}}})();`;
      source.set(file, text.slice(0, m.index) + replacement + text.slice(m.index + m[0].length));
    }
    for (const file of importers) writeFileSync(join(dir, file), source.get(file) as string);
    rmSync(join(dir, tiny));
    source.delete(tiny);
    merged.push(tiny);
  }
  return merged;
}

/**
 * Rewrites each `import("./x.js")` of the built modules in `dir` (in any quote of
 * `SPECIFIER`) to ask the guard first. Returns the files it changed. Another form of
 * `import(` is left as it is, for `unguarded` to refuse.
 */
export function guardDynamicImports(dir: string): string[] {
  const changed: string[] = [];
  const guard = `globalThis[Symbol.for("${GUARD}")]?.`;
  for (const name of readdirSync(dir).filter((n) => n.endsWith(".js"))) {
    let source = readFileSync(join(dir, name), "utf8");
    if (name === "define.js" && !source.includes(MODULE_URL)) {
      source += MODULE_URL;
      writeFileSync(join(dir, name), source);
      changed.push(name);
    }
    if (source.includes(GUARD)) continue;
    const guarded = source.replace(
      LAZY,
      (_all, quote: string, spec: string) =>
        `Promise.resolve(${guard}(${quote}${spec}${quote}, import.meta.url)).then(() => import(${quote}${spec}${quote}))`,
    );
    if (guarded !== source) {
      writeFileSync(join(dir, name), guarded);
      if (!changed.includes(name)) changed.push(name);
    }
  }
  return changed;
}

/** A lazy import in the form `guardDynamicImports` writes; group 2 is the specifier. */
const GUARDED = new RegExp(
  String.raw`Promise\.resolve\(globalThis\[Symbol\.for\("paidia\.guard"\)\]\?\.\(${SPECIFIER}, import\.meta\.url\)\)\.then\(\(\) => import\(\1\2\1\)\)`,
  "g",
);

/**
 * What in the modules of `dir` escapes the table: an `import(` not behind the guard, and an
 * import (static, or lazy behind the guard) of a file `names` does not hold.
 */
export function unguarded(dir: string, names: readonly string[]): string[] {
  const listed = new Set(names);
  const problems: string[] = [];
  const unlisted = (name: string, spec: string) => {
    if (!spec.startsWith("./") || !listed.has(spec.slice(2)))
      problems.push(`${name} imports ${spec}, which the chunk table does not list`);
  };
  // The loader imports what it checked itself, by computed URL.
  for (const name of names.filter((n) => n !== "loader.js")) {
    const source = readFileSync(join(dir, name), "utf8");
    const rest = source.replace(GUARDED, (_all, _quote, spec: string) => {
      unlisted(name, spec);
      return "";
    });
    if (/(?<![\w$.])import\s*\(/.test(rest))
      problems.push(`${name} has an import( that is not behind the loader's guard`);
    for (const match of rest.matchAll(STATIC)) unlisted(name, match[2] ?? "");
  }
  return problems;
}

/** The table of the modules in `dir`, and the file `chunks.json` written from it. */
export function writeChunkTable(dir: string): ChunkTable {
  const chunks: Record<string, ChunkEntry> = {};
  for (const name of readdirSync(dir)
    .filter((n) => n.endsWith(".js"))
    .sort()) {
    const bytes = readFileSync(join(dir, name));
    chunks[name] = {
      hash: sri(bytes),
      imports: importsOf(bytes.toString("utf8")).static.map((s) => s.slice(2)),
    };
  }
  const problems = unguarded(dir, Object.keys(chunks));
  if (problems.length > 0)
    throw new Error(`the chunk table cannot pin ${dir}:\n${problems.join("\n")}`);
  const table: ChunkTable = { chunks };
  writeFileSync(join(dir, "chunks.json"), `${JSON.stringify(table, null, 1)}\n`);
  return table;
}
