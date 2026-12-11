/**
 * What makes a built `element/` directory safe to load from another origin (docs/plan.md D88,
 * D135): a plugin of the elements' build and a check of the files it wrote.
 *
 * **The plugin**, `pinned()`:
 *
 * - puts each `import()` behind the loader's guard, so a lazy chunk is checked before it is
 *   fetched: `import("./x.js")` becomes `guarded("./x.js")` below. Without a loader on the page
 *   there is no guard, and the import is as it was. It runs before the minifier and before the
 *   bundler fills in the hashes of file names, and it fails the build for an `import()` of
 *   anything but a literal;
 * - gives `define.js` its own address (`paidiaModuleUrl`): the loader refuses one that ran from
 *   another directory than the table's, where its lazy imports would be in no table;
 * - writes `chunks.json` (`ChunkTable`) from the scripts as they ship: the SHA-384 of each, a
 *   Subresource Integrity value, and the files it imports statically. `loader.ts` loads the
 *   graph by it, and `embed.js` holds the same table, so the page's one `integrity` on that script
 *   pins all;
 * - fails the build when a page that leaves the sandbox alone would load the page side of one of
 *   its switches, and when anything but that side's `page.ts` is loaded by itself (D119).
 *
 * **The check**, `checkPinned()`, is the last step of a build. It reads the files back from disk, as
 * they ship, and fails for a file that is neither in the table nor a sheet, at any depth, for a
 * script whose bytes are not those of its hash, for a static import its entry leaves out, and for
 * an `import()` that is not behind the guard. `loader.js` alone imports by itself: it checks each
 * file first.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join, relative } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { type ESTree, type Plugin, parseAst, type Rolldown, Visitor } from "vite";
import { type ChunkTable, GUARD, sri } from "./chunks.ts";

const LOADER = "loader.js";

/** What `define.js` gains. */
const MODULE_URL = "\nexport const paidiaModuleUrl = import.meta.url;\n";

/** The one form of a lazy import in a built file: `literal` is its specifier, in quotes. */
const guarded = (literal: string): string =>
  `Promise.resolve(globalThis[Symbol.for("${GUARD}")]?.(${literal}, import.meta.url)).then(() => import(${literal}))`;

/** The text of a string literal, in any of JavaScript's quotes (the minifier writes a template). */
function textOf(node: ESTree.Node): string | undefined {
  if (node.type === "Literal") return typeof node.value === "string" ? node.value : undefined;
  if (node.type !== "TemplateLiteral" || node.expressions.length > 0) return undefined;
  return node.quasis[0]?.value.cooked ?? undefined;
}

/** The files a built script imports statically or exports from, each once. */
export const importsOf = (code: string): string[] => [
  ...new Set(
    parseAst(code).body.flatMap((statement) =>
      "source" in statement && statement.source ? [statement.source.value.slice("./".length)] : [],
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
      if (fileName === LOADER) return null;
      const lazy: ESTree.ImportExpression[] = [];
      new Visitor({ ImportExpression: (node) => void lazy.push(node) }).visit(parseAst(code));
      let text = fileName === "define.js" ? code + MODULE_URL : code;
      // The last first: an edit moves nothing before it.
      for (const node of lazy.reverse()) {
        const { start, end, source } = node;
        if (specifierOf(node) === undefined)
          this.error(
            `${fileName}: ${code.slice(start, end)} cannot be pinned: an import() names its module by a literal`,
          );
        const literal = code.slice(source.start, source.end);
        text = text.slice(0, start) + guarded(literal) + text.slice(end);
      }
      return { code: text, map: null };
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
        ))
          chunks[fileName] = { hash: sri(code), imports: importsOf(code) };
        this.emitFile({
          type: "asset",
          fileName: "chunks.json",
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

/** Fails when the files in `dir` are not what its `chunks.json` pins. */
export function checkPinned(dir: string): void {
  const table = JSON.parse(readFileSync(join(dir, "chunks.json"), "utf8")) as ChunkTable;
  const { chunks, ...assets } = table;
  // Its own sheets, and the table, are the only files that are not scripts.
  const isKnown = (path: string) =>
    Object.hasOwn(chunks, path) || path === "chunks.json" || /^[\w-]+\.css$/.test(path);
  const problems = readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((file) => !file.isDirectory())
    .map((file) => relative(dir, join(file.parentPath, file.name)))
    .filter((path) => !isKnown(path))
    .map((path) => `${path} is not in the chunk table (a file of an earlier build?)`);
  for (const [name, { hash, imports }] of Object.entries(chunks)) {
    const bytes = readFileSync(join(dir, name));
    if (sri(bytes) !== hash) problems.push(`${name} differs from its hash in the chunk table`);
    problems.push(...unpinned(name, bytes.toString("utf8"), imports, chunks));
  }
  for (const { path, hash } of Object.values(assets).flatMap((group) => Object.values(group)))
    if (sri(readFileSync(join(dir, path))) !== hash)
      problems.push(`${path} differs from its hash in the chunk table`);
  if (problems.length > 0)
    throw new Error(`the chunk table does not pin ${dir}:\n${problems.join("\n")}`);
}

/** What the script `name`, whose entry lists `imports`, would load that `chunks` does not pin. */
function unpinned(
  name: string,
  code: string,
  imports: readonly string[],
  chunks: ChunkTable["chunks"],
): string[] {
  const problems: string[] = [];
  const program = parseAst(code);
  const isListed = (specifier: string) =>
    specifier.startsWith("./") && Object.hasOwn(chunks, specifier.slice(2));
  for (const statement of program.body) {
    const specifier = "source" in statement ? statement.source?.value : undefined;
    if (specifier === undefined) continue;
    if (!isListed(specifier) || !imports.includes(specifier.slice(2)))
      problems.push(`${name} imports ${specifier}, which the chunk table does not list for it`);
  }
  if (name === LOADER) return problems;
  const behindGuard = new Set<ESTree.ImportExpression>();
  new Visitor({
    // The call is visited before the `import()` inside it.
    CallExpression(call) {
      const [then] = call.arguments;
      if (then?.type !== "ArrowFunctionExpression" || then.body.type !== "ImportExpression") return;
      const specifier = specifierOf(then.body);
      if (specifier === undefined || !isListed(specifier)) return;
      const [form] = parseAst(guarded(JSON.stringify(specifier))).body;
      if (
        form?.type === "ExpressionStatement" &&
        isDeepStrictEqual(shape(call), shape(form.expression))
      )
        behindGuard.add(then.body);
    },
    ImportExpression(node) {
      if (!behindGuard.has(node))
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
