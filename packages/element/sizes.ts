/**
 * What a page downloads of the elements (docs/plan.md D108, D131): the brotli size (quality 11)
 * of each module of `modules.ts` in the built `element/` and `chunks/`, which is what it adds to the
 * modules it needs, and the script of each tested configuration, by phase. A size is reported
 * and fails nothing.
 *
 *   node packages/element/sizes.ts <dir>            print the report, each number with its
 *                                                   change against `docs/sizes.md`
 *   node packages/element/sizes.ts <dir> --write    print it, then record it in `docs/sizes.md`
 *                                                   (D131 says who does, and when); refused while
 *                                                   a golden list names a file that was not built
 *   node packages/element/sizes.ts <dir> --check <graph>   print it, then fail when a module that
 *                                                   an `import()` loads has no row or a row no
 *                                                   built file, or for a need of a module a
 *                                                   tested page fetches that the build and the
 *                                                   tested pages do not bear out; `<graph>` is
 *                                                   the bundler's account of the build
 *                                                   (`build.ts <dir> <graph>`)
 *
 * `<dir>` is the `cdn/` that `build.ts` and then `embed-build.ts` write, with the theme
 * presets in `themes/` beside it: `embed.js` lists them. A page that loads the files from the
 * CDN fetches `mapped/`'s copies, measured from there when `packages/build/npm-mapped.ts`
 * wrote them into `<dir>`. `checks.element-size` has the commands.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, posix } from "node:path";
import { brotliCompressSync, constants } from "node:zlib";
import {
  CHUNKS,
  type ChunkTable,
  chunkName,
  closure,
  type Graph,
  isEntry,
  needsOf,
} from "./chunks.ts";
import { CONFIGURATIONS, MODULES, type ModuleSpec } from "./modules.ts";

export const brotli = (bytes: Uint8Array | string): number =>
  brotliCompressSync(bytes, {
    params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: 0 },
  }).length;

/**
 * The built file a row stands for: its `file`, or the chunk named after its entry, with its hash.
 * The build fails when two chunks have one name.
 */
export function fileOf({ entry, file }: ModuleSpec, built: readonly string[]): string | undefined {
  if (file !== undefined) return built.find((f) => f === file);
  const prefix = `${CHUNKS}${chunkName(entry)}-`;
  return built.find(
    (f) => f.startsWith(prefix) && /^[A-Za-z0-9_-]{8}\.js$/.test(f.slice(prefix.length)),
  );
}

/** A path under which a tested page fetches a file of the directory. */
const IN_DIRECTORY = /^\/(element|chunks|paidia\/cdn)\//;

/**
 * A requested path with its hashes as `*`, as the golden lists of the tested configurations name
 * it, so a list survives a change of content. A site's bundler may add its own hash to a chunk's
 * name; a file of the directory has one, and the rest of its name stays whatever its length
 * (`view-diagnostics-*.js`).
 */
export function normalisePath(path: string): string {
  return path
    .replace(
      IN_DIRECTORY.test(path) ? /-[A-Za-z0-9_-]{8}\.js$/ : /(-[A-Za-z0-9_-]{8})+\.js$/,
      "-*.js",
    )
    .replace(/\/[0-9a-f]{12}\.html$/, "/*.html")
    .replace(/\/([a-z0-9-]+)\.[0-9a-f]{12}\//, "/$1.*/")
    .replace(/\/[0-9a-f]{64}(\.\w+)$/, "/*$1");
}

export interface ModuleSize {
  /** Brotli bytes beyond its needs. */
  size: number;
  /** The files that make it up: its own and the static imports its needs do not load. */
  files: string[];
  /** The built file its row stands for: none when it was not built. */
  own?: string;
}

export interface Report {
  /**
   * Brotli bytes of every file by its path from `element/`: those there and in `../chunks/`, and
   * where there are any the scripts of `cdn/` a row names (`../embed.js`, `../embed-frame.js`,
   * `../embed-page.js`, `../pack.js`) and those of `../mapped/`, which only a page's sizes count.
   */
  files: Record<string, number>;
  modules: Record<string, ModuleSize>;
  /** Built files no module claims. */
  unclaimed: string[];
}

const ALL = MODULES as Record<string, ModuleSpec>;

/** The package whose pages the report measures: its outputs are text, so no item view loads. */
const PACKAGE = "echo";

/** The sizes of the elements in `dir`, which holds `element/` and `chunks/`: the package's `cdn/`, or a built directory. */
export function measure(
  dir: string,
  modules: Record<string, ModuleSpec> = ALL,
  sizeOf: (bytes: Buffer) => number = brotli,
): Report {
  const element = join(dir, "element");
  const within = (path: string) =>
    existsSync(join(element, path))
      ? readdirSync(join(element, path))
          .filter((n) => /\.(js|css)$/.test(n))
          .map((n) => path + n)
      : [];
  const built = [...within(""), ...within(CHUNKS)];
  // The scripts of `cdn/` itself that a row names (`embed.js`, the framed embed's).
  for (const { file } of Object.values(modules))
    if (file?.startsWith("../") && existsSync(join(element, file))) built.push(file);
  const files = Object.fromEntries(
    [...built, ...within("../mapped/")].map((n) => [n, sizeOf(readFileSync(join(element, n)))]),
  );
  const { chunks } = JSON.parse(readFileSync(join(element, "chunks.json"), "utf8")) as ChunkTable;
  const report: Report = { files, modules: {}, unclaimed: [] };
  const claimed = new Set<string>();
  for (const [name, spec] of Object.entries(modules)) {
    const before = new Set<string>();
    for (const need of needsOf(name, modules)) {
      const file = fileOf(modules[need] as ModuleSpec, built);
      if (file !== undefined) closure(file, chunks, before);
    }
    const own = fileOf(spec, built);
    const all = own === undefined ? [] : [...closure(own, chunks)];
    const mine = all.filter((f) => !before.has(f)).sort();
    for (const f of mine) claimed.add(f);
    report.modules[name] = {
      size: mine.reduce((total, f) => total + (files[f] ?? 0), 0),
      files: mine,
      ...(own !== undefined ? { own } : {}),
    };
  }
  report.unclaimed = built.filter((f) => !claimed.has(f)).sort();
  return report;
}

/**
 * What `--check` fails for: a module the source loads by `import()` that no row names, a row with
 * no built file that holds its entry, a file no row reaches. Never a size.
 */
export function problems(
  report: Report,
  graph: Graph,
  modules: Record<string, ModuleSpec> = ALL,
): string[] {
  const found: string[] = [];
  const rows = Object.entries(modules);
  for (const [file, { entries }] of Object.entries(graph))
    for (const module of entries)
      if (!rows.some(([, { entry }]) => isEntry(module, entry)))
        found.push(`${module} (in ${file}): no row of modules.ts names it`);
  for (const [name, { entry }] of rows) {
    const own = report.modules[name]?.own;
    // A sheet and the scripts of `cdn/` are no part of the bundler's graph.
    const holds =
      own !== undefined && (graph[own]?.modules.some((module) => isEntry(module, entry)) ?? true);
    if (!holds) found.push(`${name}: no built file for ${entry}`);
  }
  for (const file of report.unclaimed) found.push(`${file}: no row of modules.ts reaches it`);
  return found;
}

/** The paths a tested page fetched, by phase in the order they came: one package's lists of a golden file. */
export type Fetched = Readonly<Record<string, readonly string[]>>;

/**
 * The needs of `modules` that the build and the tested pages do not bear out (D108, D135). A need
 * says that what it names has loaded whenever the module comes, and the build puts what the two
 * share in the need's files. It is borne out when the need's own files import the module's (by
 * `import()`, then at any depth; its own files are those its needs do not load, as `measure`
 * counts them), when the module's file imports all the need brings, or when a
 * tested page fetches the need in an earlier phase than the module. A tested page that fetches the
 * module and has not fetched the need by then refutes it. A module comes with its file; a need has
 * come with its file, or, for an export no page fetches (`controls.js`), with the files that file
 * imports. A module that no tested page fetches is not judged. A page's phases count in the order
 * its list has them: Run may come before Edit.
 */
export function unborneNeeds(
  graph: Graph,
  pages: Readonly<Record<string, Fetched>>,
  modules: Record<string, ModuleSpec> = ALL,
): string[] {
  const built = Object.keys(graph);
  const fileAt = new Map(
    built.flatMap((file) =>
      servedAt(file).map((path): [string, string] => [normalisePath(path), file]),
    ),
  );
  const seen = Object.entries(pages).map(([page, phases]) => {
    const at = new Map<string, number>();
    Object.values(phases).forEach((paths, when) => {
      for (const path of paths) {
        const file = fileAt.get(path);
        if (file !== undefined && !at.has(file)) at.set(file, when);
      }
    });
    return { page, at };
  });
  const anywhere = new Set(seen.flatMap(({ at }) => [...at.keys()]));
  const brings = ({ file }: ModuleSpec, own: string): string[] =>
    anywhere.has(own) || file === undefined
      ? [own]
      : [...closure(own, graph)].filter((each) => each !== own);
  /** The phase by which a page has all of `files`, or -1. */
  const comes = (at: ReadonlyMap<string, number>, files: readonly string[]): number =>
    files.length > 0 && files.every((file) => at.has(file))
      ? Math.max(...files.map((file) => at.get(file) as number))
      : -1;
  const reaches = (from: string, to: string, done = new Set<string>()): boolean => {
    if (from === to) return true;
    if (done.has(from)) return false;
    done.add(from);
    const { imports = [], lazy = [] } = graph[from] ?? {};
    return [...imports, ...lazy].some((next) => reaches(next, to, done));
  };
  /**
   * Whether the files `name` loads beyond its needs import `to` with `import()`, then at any depth
   * through files its needs do not load.
   */
  const loads = (name: string, file: string, to: string): boolean => {
    const before = new Set<string>();
    for (const need of needsOf(name, modules)) {
      const theirs = fileOf(modules[need] as ModuleSpec, built);
      if (theirs !== undefined) closure(theirs, graph, before);
    }
    const mine = [...closure(file, graph)].filter((each) => !before.has(each));
    const done = new Set([...before, ...mine]);
    return mine.some((each) => (graph[each]?.lazy ?? []).some((next) => reaches(next, to, done)));
  };
  const found: string[] = [];
  for (const [name, spec] of Object.entries(modules)) {
    const own = fileOf(spec, built);
    if (own === undefined) continue;
    if (!anywhere.has(own)) continue;
    const statically = closure(own, graph);
    for (const need of spec.needs) {
      const needs = modules[need] as ModuleSpec;
      const needed = fileOf(needs, built);
      if (needed === undefined) continue;
      const theirs = brings(needs, needed);
      let borne = loads(need, needed, own) || theirs.every((file) => statically.has(file));
      for (const { page, at } of seen) {
        const when = comes(at, [own]);
        if (when < 0) continue;
        const before = comes(at, theirs);
        if (before < 0 || before > when)
          found.push(`${name} needs ${need}: ${page} fetches ${name} and has not fetched ${need}`);
        else if (before < when) borne = true;
      }
      if (!borne)
        found.push(
          `${name} needs ${need}: neither file imports the other, and no tested page fetches ${need} in an earlier phase`,
        );
    }
  }
  return found;
}

/** The script of the directory that a page fetches. */
export interface PageSizes {
  /** Brotli bytes, by phase. */
  phases: Record<string, number>;
  /** Paths of the directory that the page's list names and no built file has: not counted. */
  missing: string[];
}

/** Where the tested pages find a file: on the site, or on the CDN, which alone has the scripts of `cdn/`. */
const servedAt = (file: string): string[] =>
  ["/element", "/paidia/cdn/element"]
    .slice(file.startsWith("../") && !file.startsWith(CHUNKS) ? 1 : 0)
    .map((element) => posix.join(element, file));

/**
 * Each page's script by phase, from the paths it fetched and the sizes `measure` found. Undefined
 * for a page with script from elsewhere than the directory: a bundler wrote it, with the elements
 * inside.
 */
export function configurationSizes(
  files: Report["files"],
  pages: Readonly<Record<string, Fetched | undefined>>,
): Record<string, PageSizes | undefined> {
  const scripts = Object.keys(files).filter((name) => name.endsWith(".js"));
  const listed = new Map(
    scripts.flatMap((file) =>
      servedAt(file).map((path): [string, string] => [normalisePath(path), file]),
    ),
  );
  const sizes = (page: Fetched): PageSizes | undefined => {
    const result: PageSizes = { phases: {}, missing: [] };
    const loaded = new Set<string>();
    for (const [phase, paths] of Object.entries(page)) {
      // A blob is a file of the language package: its worker's script, not the page's.
      const names = paths.filter((path) => path.endsWith(".js") && !path.includes("/blobs/"));
      if (!names.every((path) => IN_DIRECTORY.test(path))) return undefined;
      result.missing.push(...names.filter((path) => !listed.has(path)));
      let bytes = 0;
      for (const file of names.flatMap((path) => listed.get(path) ?? [])) {
        if (!loaded.has(file)) bytes += files[file] ?? 0;
        loaded.add(file);
      }
      result.phases[phase] = bytes;
    }
    return result;
  };
  return Object.fromEntries(
    Object.entries(pages).map(([name, page]) => [name, page && sizes(page)]),
  );
}

const total = ({ phases }: PageSizes): number =>
  Object.values(phases).reduce((sum, bytes) => sum + bytes, 0);

/** `docs/sizes.md`: the report without its changes, the same for the same build and lists. */
export function sizesMarkdown(
  report: Report,
  configurations: Readonly<Record<string, PageSizes | undefined>>,
): string {
  const phases = [
    ...new Set(Object.values(configurations).flatMap((page) => Object.keys(page?.phases ?? {}))),
  ];
  const row = (cells: readonly (string | number)[]) => `| ${cells.join(" | ")} |`;
  return [
    "# Sizes",
    "",
    "What a page downloads of the elements, in brotli bytes (quality 11), as last recorded by",
    "`node packages/element/sizes.ts <dir> --write` (do not edit it by hand). Without",
    "`--write` the command prints the same numbers for a build, each with its change against this",
    "file. No check fails for a size: [`docs/plan.md`](plan.md) D131.",
    "",
    "## Tested configurations",
    "",
    `The elements' script that each page of [\`modules.md\`](modules.md#tested-configurations)`,
    `fetches in each phase, with the package \`${PACKAGE}\`. The files are those of`,
    "`tests/golden/configurations/`. A page with no number has its script written by a bundler,",
    "with the elements inside; the `configurations` test prints its bytes.",
    "",
    row(["Configuration", ...phases, "total"]),
    `|---|${"---:|".repeat(phases.length + 1)}`,
    ...Object.entries(configurations).map(([name, page]) =>
      row([`\`${name}\``, ...phases.map((p) => page?.phases[p] ?? "–"), page ? total(page) : "–"]),
    ),
    "",
    "## Modules",
    "",
    "What each module of [`modules.md`](modules.md#every-module) adds to the modules it needs.",
    "",
    row(["Module", "bytes"]),
    "|---|---:|",
    ...Object.entries(report.modules).map(([name, { size }]) => row([`\`${name}\``, size])),
    "",
  ].join("\n");
}

/** The numbers of a recorded report, by row and column (`run total`, `define bytes`). */
function numbersOf(markdown: string): Map<string, number> {
  const numbers = new Map<string, number>();
  let columns: string[] = [];
  for (const line of markdown.split("\n")) {
    if (!line.startsWith("| ")) continue;
    const cells = line.slice(2, -2).split(" | ");
    const name = /^`(.+)`$/.exec(cells[0] ?? "")?.[1];
    if (name === undefined) columns = cells;
    else
      for (const [i, cell] of cells.entries())
        if (/^\d+$/.test(cell)) numbers.set(`${name} ${columns[i]}`, Number(cell));
  }
  return numbers;
}

/** The report as lines of text, each number with its change against `recorded` (`docs/sizes.md`). */
export function sizesText(
  report: Report,
  configurations: Readonly<Record<string, PageSizes | undefined>>,
  recorded?: string,
): string {
  const before = recorded === undefined ? undefined : numbersOf(recorded);
  const number = (bytes: number, name: string, column: string) => {
    const was = before?.get(`${name} ${column}`);
    if (before === undefined) return `${bytes} B`;
    if (was === undefined) return `${bytes} B (new)`;
    if (was === bytes) return `${bytes} B (unchanged)`;
    const sign = bytes > was ? "+" : "-";
    const by = Math.abs(bytes - was);
    const share = was > 0 ? `, ${sign}${((100 * by) / was).toFixed(1)} %` : "";
    return `${bytes} B (${sign}${by} B${share})`;
  };
  return [
    ...Object.entries(configurations).flatMap(([name, sizes]) => {
      if (!sizes)
        return `configuration ${name}: its script is not in this directory; the \`configurations\` test prints its bytes`;
      const page = `configuration ${name}, ${PACKAGE}`;
      return [
        ...sizes.missing.map((path) => `${page}: no built file for ${path}, not counted`),
        ...Object.entries(sizes.phases).map(
          ([phase, bytes]) => `${page}, ${phase}: ${number(bytes, name, phase)}`,
        ),
        `${page}: ${number(total(sizes), name, "total")}`,
      ];
    }),
    ...Object.entries(report.modules).map(([name, { size, files }]) =>
      `module ${name}: ${number(size, name, "bytes")}  ${files.join(" ")}`.trimEnd(),
    ),
  ].join("\n");
}

if (import.meta.main) {
  const [dir, flag, graph] = process.argv.slice(2);
  if (!dir || !(flag === undefined || flag === "--write" || (flag === "--check" && graph))) {
    console.error("usage: sizes.ts <dir> [--write | --check <graph>]");
    process.exit(2);
  }
  const root = join(import.meta.dirname, "..", "..");
  const golden = join(root, "tests", "golden", "configurations");
  const record = join(root, "docs", "sizes.md");
  const report = measure(dir);
  const configurations = configurationSizes(
    report.files,
    Object.fromEntries(
      Object.keys(CONFIGURATIONS).map((name) => [
        name,
        (JSON.parse(readFileSync(join(golden, `${name}.json`), "utf8")) as Record<string, Fetched>)[
          PACKAGE
        ],
      ]),
    ),
  );
  const recorded = existsSync(record) ? readFileSync(record, "utf8") : undefined;
  console.log(sizesText(report, configurations, recorded));
  if (flag === "--write") {
    if (Object.values(configurations).some((page) => page && page.missing.length > 0)) {
      console.error("not recorded: a golden list names a file that was not built");
      process.exit(1);
    }
    writeFileSync(record, sizesMarkdown(report, configurations));
  }
  if (graph) {
    const built = JSON.parse(readFileSync(graph, "utf8")) as Graph;
    const pages = Object.fromEntries(
      Object.keys(CONFIGURATIONS).flatMap((name) =>
        Object.entries(
          JSON.parse(readFileSync(join(golden, `${name}.json`), "utf8")) as Record<string, Fetched>,
        ).map(([language, fetched]): [string, Fetched] => [`${name}, ${language}`, fetched]),
      ),
    );
    const found = [...problems(report, built), ...unborneNeeds(built, pages)];
    if (found.length > 0) {
      console.error(found.join("\n"));
      process.exit(1);
    }
  }
}
