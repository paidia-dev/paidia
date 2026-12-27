/**
 * What makes the built elements safe to load (docs/plan.md D88, D135, D151): a plugin of the
 * elements' build, the CDN's directory written from its files, and a check of what each holds.
 *
 * **The plugin**, `pinned()`:
 *
 * - fails the build for an `import()` of anything but a literal, so every lazy file is one the
 *   table can pin. It runs before the minifier and before the bundler fills in the hashes of file
 *   names;
 * - writes `element/chunks.json` (`ChunkTable`) from the scripts as they ship: the SHA-384 of each, a
 *   Subresource Integrity value, and the files it imports statically, all named from `element/`
 *   (`define.js`, `../chunks/<name>-<hash>.js`);
 * - fails the build when a page that leaves the sandbox alone would load the page side of one of
 *   its switches, and when anything but that side's `page.ts` is loaded by itself (D119).
 *
 * Its directories, `cdn/element/` and `cdn/chunks/`, are for a page that serves the files from its own
 * origin: the modules import each other by relative specifiers, and the page takes its origin's files
 * as its own code.
 *
 * **The mapped directory**, `writeMapped()`, is the same files for a page that loads them from
 * another origin with the loader (`loader.ts`, `embed.js`): `cdn/mapped/`, written from
 * the two on the bundler's syntax tree. It is one directory, since a release's address on a CDN never
 * changes its files. Each specifier between scripts becomes a prefix and
 * the file's name (`@paidia/core/cdn/mapped/<file>`, from the core package's name:
 * `packages/build/npm-mapped.ts`), which the page's import map resolves, so a module imports
 * the URL the loader checked whatever address its own response came from (a relative specifier
 * would resolve beside a redirect's target). Each `import()` goes behind the loader's guard, so a
 * lazy chunk is checked before it is fetched: `import(S)` becomes `guarded(S)` below. Without a
 * loader on the page there is no guard, and the import is as it was. `define.js` gains its own
 * address (`paidiaModuleUrl`), which the loader compares with the table's. Its `chunks.json` adds
 * the `prefix`.
 *
 * **The check**, `checkPinned()`, is the last step of each. It reads the files back from disk, as
 * they ship, and fails for one that is neither in the table nor a sheet, at any depth, for one in
 * `chunks/` without a hash in its name or in `element/` with one, for a
 * script whose bytes are not those of its hash, for a static import its entry leaves out or that is
 * not spelled with the table's prefix (relative without one), and for an `import()` that is not a listed
 * file, behind the guard where the table has a prefix. `loader.js` alone imports by itself: it
 * checks each file first.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, join, relative } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { type ESTree, type Plugin, type Rolldown, Visitor } from "vite";
import { CHUNKS, type ChunkTable, fileAt, GUARD, sri } from "./chunks.ts";
import { parsed } from "./syntax-tree.ts";

const LOADER = "loader.js";

/** What `define.js` of the mapped directory gains. */
const MODULE_URL = "\nexport const paidiaModuleUrl = import.meta.url;\n";

/**
 * The one form of a lazy import in a mapped file: `literal` is its specifier, in quotes. The guard
 * gets the URL the page's import map gives it, as the `import()` will.
 */
const guarded = (literal: string): string =>
  `Promise.resolve(globalThis[Symbol.for("${GUARD}")]?.(import.meta.resolve(${literal}))).then(() => import(${literal}))`;

/** The text of a string literal, in any of JavaScript's quotes (the minifier writes a template). */
function textOf(node: ESTree.Node): string | undefined {
  if (node.type === "Literal") return typeof node.value === "string" ? node.value : undefined;
  if (node.type !== "TemplateLiteral" || node.expressions.length > 0) return undefined;
  return node.quasis[0]?.value.cooked ?? undefined;
}

/**
 * The file that a specifier of the script `from` names, as the table does: by its path without a
 * `prefix`, else the rest after it. Undefined for any other specifier.
 */
function named(specifier: string, from: string, prefix?: string): string | undefined {
  if (prefix !== undefined)
    return specifier.startsWith(prefix) ? specifier.slice(prefix.length) : undefined;
  return /^\.\.?\//.test(specifier) ? fileAt(specifier, from) : undefined;
}

/** The files that the built script `from` imports statically or exports from, each once. */
export const importsOf = (code: string, from: string, prefix?: string): string[] => [
  ...new Set(
    parsed(code).body.flatMap((statement) =>
      "source" in statement && statement.source
        ? [named(statement.source.value, from, prefix) ?? statement.source.value]
        : [],
    ),
  ),
];

/** What an `import()` names, when that is a literal and nothing else is asked of it. */
const specifierOf = ({ source, options, phase }: ESTree.ImportExpression): string | undefined =>
  options === null && phase === null ? textOf(source) : undefined;

export function pinned(): Plugin {
  return {
    name: "paidia-pinned",
    enforce: "post",
    renderChunk(code, { fileName }) {
      if (basename(fileName) === LOADER) return null;
      new Visitor({
        ImportExpression: (node) => {
          if (specifierOf(node) === undefined)
            this.error(
              `${fileName}: ${code.slice(node.start, node.end)} cannot be pinned: an import() names its module by a literal`,
            );
        },
      }).visit(parsed(code));
      return null;
    },
    generateBundle: {
      order: "post",
      handler(_options, bundle) {
        const files = Object.values(bundle).filter((file) => file.type === "chunk");
        const loaded = switchesLoaded(files);
        if (loaded.length > 0) this.error(loaded.join("\n"));
        const chunks: ChunkTable["chunks"] = {};
        for (const { fileName, code } of files.toSorted((a, b) =>
          a.fileName < b.fileName ? -1 : 1,
        )) {
          const name = fileAt(`../${fileName}`);
          chunks[name] = { hash: sri(code), imports: importsOf(code, name) };
        }
        this.emitFile({
          type: "asset",
          fileName: "element/chunks.json",
          source: `${JSON.stringify({ chunks }, null, 1)}\n`,
        });
      },
    },
  };
}

/**
 * The sandbox switch whose page side the module `id` is part of: a file of `sandbox/<switch>/`, a
 * directory with a `page.ts`, but for `validate.ts`, which `configure()` calls (D119).
 */
function switchOf(id: string | null): string | undefined {
  const [, dir, name] = /^(.*\/packages\/sandbox\/([^/]+))\/(?!validate\.ts$)/.exec(id ?? "") ?? [];
  return dir !== undefined && existsSync(join(dir, "page.ts")) ? name : undefined;
}

/**
 * The files that hold or statically import a module of a switch's page side and are not that
 * switch's own chunk: they would load it for a page that never set the switch. A switch's own
 * chunk is its `page.ts`, by whose name the checks of the sandbox find it.
 */
function switchesLoaded(files: readonly Rolldown.OutputChunk[]): string[] {
  const byName = new Map(files.map((file) => [file.fileName, file]));
  return files.flatMap(({ fileName, facadeModuleId }) => {
    if (switchOf(facadeModuleId) !== undefined && basename(facadeModuleId ?? "") !== "page.ts")
      return `${fileName} is ${facadeModuleId}: the page side of a sandbox switch is loaded as its page.ts (docs/plan.md D119)`;
    const reached = new Set([fileName]);
    for (const name of reached)
      for (const next of byName.get(name)?.imports ?? []) reached.add(next);
    const own = switchOf(facadeModuleId);
    return [...reached]
      .flatMap((name) => byName.get(name)?.moduleIds ?? [])
      .filter((id) => ![undefined, own].includes(switchOf(id)))
      .map(
        (id) =>
          `${fileName} loads ${id}: the page side of a sandbox switch is loaded by its own import() alone, for a page that set it (docs/plan.md D119)`,
      );
  });
}

/**
 * Writes `to` (`cdn/mapped/`) from the built `element/` and `chunks/` in `cdn`: the same scripts side by
 * side, each specifier between them spelled `<prefix><file>`, each `import()` behind the guard, and
 * their own `chunks.json` with `prefix`; then checks it. `loader.js` is copied as it is. A sheet is not
 * copied: no module loads one relative to itself.
 */
export function writeMapped(cdn: string, to: string, prefix: string): ChunkTable {
  const element = join(cdn, "element");
  const { chunks: built } = JSON.parse(
    readFileSync(join(element, "chunks.json"), "utf8"),
  ) as ChunkTable;
  rmSync(to, { recursive: true, force: true });
  mkdirSync(to, { recursive: true });
  const chunks: ChunkTable["chunks"] = {};
  for (const file of Object.keys(built)) {
    const name = basename(file);
    const code = readFileSync(join(element, file), "utf8");
    const text = name === LOADER ? code : mapped(file, code, prefix);
    writeFileSync(join(to, name), text);
    chunks[name] = { hash: sri(text), imports: importsOf(text, name, prefix) };
  }
  const table: ChunkTable = { prefix, chunks };
  writeFileSync(join(to, "chunks.json"), `${JSON.stringify(table, null, 1)}\n`);
  checkPinned(to);
  return table;
}

/** The built script `name` as `cdn/mapped/` holds it. */
function mapped(name: string, code: string, prefix: string): string {
  const program = parsed(code);
  const edits: { start: number; end: number; text: string }[] = [];
  const bare = (specifier: string): string => {
    const file = named(specifier, name);
    if (file === undefined)
      throw new Error(
        `${name} imports ${specifier}: a built file imports the others by their path`,
      );
    return JSON.stringify(prefix + basename(file));
  };
  for (const statement of program.body)
    if ("source" in statement && statement.source) {
      const { start, end, value } = statement.source;
      edits.push({ start, end, text: bare(value) });
    }
  new Visitor({
    ImportExpression: (node) => {
      const specifier = specifierOf(node);
      if (specifier === undefined)
        throw new Error(`${name}: ${code.slice(node.start, node.end)} cannot be pinned`);
      edits.push({ start: node.start, end: node.end, text: guarded(bare(specifier)) });
    },
  }).visit(program);
  let text = code;
  // The last first: an edit moves nothing before it.
  for (const { start, end, text: edit } of edits.toSorted((a, b) => b.start - a.start))
    text = text.slice(0, start) + edit + text.slice(end);
  return name === "define.js" ? text + MODULE_URL : text;
}

/** Whether a name holds the hash of the file's content. */
const HASHED = /-[\w-]{8}\.js$/;

/** The files below `dir`, by their paths from it. */
const below = (dir: string): string[] =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((file) => !file.isDirectory())
    .map((file) => relative(dir, join(file.parentPath, file.name)));

/**
 * Fails when the files in `dir` are not what its `chunks.json` pins: `cdn/mapped/`, or `element/` with the
 * `chunks/` beside it.
 */
export function checkPinned(dir: string): void {
  const table = JSON.parse(readFileSync(join(dir, "chunks.json"), "utf8")) as ChunkTable;
  const { chunks, frames, styles, locales } = table;
  const assets = [frames, styles, locales].flatMap((group) => Object.values(group ?? {}));
  // Its own sheets, and the table, are the only files that are not scripts.
  const isKnown = (path: string) =>
    Object.hasOwn(chunks, path) || path === "chunks.json" || /^[\w-]+\.css$/.test(path);
  const own = below(dir);
  const chunkFiles = table.prefix === undefined ? below(join(dir, CHUNKS)) : [];
  const problems = [...own, ...chunkFiles.map((path) => CHUNKS + path)]
    .filter((path) => !isKnown(path))
    .map((path) => `${path} is not in the chunk table (a file of an earlier build?)`);
  // A browser keeps what is in `chunks/` for a year, and asks for the rest again (docs/plan.md D218).
  if (table.prefix === undefined)
    problems.push(
      ...own.filter((path) => HASHED.test(path)).map((path) => `${path} belongs in chunks/`),
      ...chunkFiles
        .filter((path) => !HASHED.test(path))
        .map((path) => `${CHUNKS}${path} has no hash in its name`),
    );
  for (const [name, { hash, imports }] of Object.entries(chunks)) {
    const bytes = readFileSync(join(dir, name));
    if (sri(bytes) !== hash) problems.push(`${name} differs from its hash in the chunk table`);
    problems.push(...unpinned(name, bytes.toString("utf8"), imports, table));
  }
  for (const { path, hash } of assets)
    if (sri(readFileSync(join(dir, path))) !== hash)
      problems.push(`${path} differs from its hash in the chunk table`);
  if (table.prefix !== undefined) problems.push(...cycles(chunks));
  if (problems.length > 0)
    throw new Error(`the chunk table does not pin ${dir}:\n${problems.join("\n")}`);
}

/**
 * The import cycles among `chunks`' static imports, one line each. The loader refuses a graph with
 * one (D151): it loads a module's imports before its script, so a cycle's back edge would let a
 * module fetch its importer by name, without the hash, before the importer's checked script.
 */
function cycles(chunks: ChunkTable["chunks"]): string[] {
  const found: string[] = [];
  const done = new Set<string>();
  const path: string[] = [];
  const visit = (name: string): void => {
    const at = path.indexOf(name);
    if (at >= 0) {
      found.push(`an import cycle: ${[...path.slice(at), name].join(" -> ")}`);
      return;
    }
    if (done.has(name)) return;
    path.push(name);
    for (const next of Object.hasOwn(chunks, name) ? (chunks[name]?.imports ?? []) : [])
      visit(next);
    path.pop();
    done.add(name);
  };
  for (const name of Object.keys(chunks)) visit(name);
  return found;
}

/**
 * What the script `name`, whose entry lists `imports`, would load that `table` does not pin: a
 * specifier is `<prefix><file>` (a relative path in a table without a prefix), and an `import()` of the
 * mapped directory is behind the guard.
 */
function unpinned(
  name: string,
  code: string,
  imports: readonly string[],
  { chunks, prefix }: ChunkTable,
): string[] {
  const problems: string[] = [];
  const program = parsed(code);
  const fileOf = (specifier: string) => {
    const file = named(specifier, name, prefix);
    return file !== undefined && Object.hasOwn(chunks, file) ? file : undefined;
  };
  for (const statement of program.body) {
    const specifier = "source" in statement ? statement.source?.value : undefined;
    if (specifier === undefined) continue;
    const file = fileOf(specifier);
    if (file === undefined || !imports.includes(file))
      problems.push(`${name} imports ${specifier}, which the chunk table does not list for it`);
  }
  if (name === LOADER) return problems;
  const allowed = new Set<ESTree.ImportExpression>();
  new Visitor({
    // The call is visited before the `import()` inside it.
    CallExpression(call) {
      if (prefix === undefined) return;
      const [then] = call.arguments;
      if (then?.type !== "ArrowFunctionExpression" || then.body.type !== "ImportExpression") return;
      const specifier = specifierOf(then.body);
      if (specifier === undefined || fileOf(specifier) === undefined) return;
      const [form] = parsed(guarded(JSON.stringify(specifier))).body;
      if (
        form?.type === "ExpressionStatement" &&
        isDeepStrictEqual(shape(call), shape(form.expression))
      )
        allowed.add(then.body);
    },
    ImportExpression(node) {
      // Without a prefix, a listed file by its literal and nothing else.
      if (prefix === undefined) {
        const specifier = specifierOf(node);
        if (specifier !== undefined && fileOf(specifier) !== undefined) return;
        problems.push(`${name}: ${code.slice(node.start, node.end)} is not a listed file`);
      } else if (!allowed.has(node))
        problems.push(
          `${name}: ${code.slice(node.start, node.end)} is not a listed file behind the loader's guard`,
        );
    },
  }).visit(program);
  return problems;
}

/** A syntax tree without places and spellings: what two texts of one program share. */
function shape(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(shape);
  if (typeof value !== "object" || value === null) return value;
  const text = textOf(value as ESTree.Node);
  if (text !== undefined) return { text };
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !["start", "end"].includes(key))
      .map(([key, child]) => [key, shape(child)]),
  );
}
