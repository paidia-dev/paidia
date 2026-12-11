/**
 * What a page downloads of the elements (docs/plan.md D108, D131): the brotli size (quality 11)
 * of each module of `modules.ts` in a built `element/` directory, which is what it adds to the
 * modules it needs, and the script of each tested configuration, by phase. A size is reported
 * and fails nothing.
 *
 *   node packages/element/sizes.ts <dir>            print the report, each number with its
 *                                                   change against `docs/sizes.md`
 *   node packages/element/sizes.ts <dir> --write    print it, then record it in `docs/sizes.md`
 *                                                   (D131 says who does, and when); refused while
 *                                                   a golden list names a file that was not built
 *   node packages/element/sizes.ts <dir> --check    print it, then fail when a built file belongs
 *                                                   to no module or a row names a file that was
 *                                                   not built
 *
 * `<dir>` is the `cdn/element` that `build.ts` and then `embed-build.ts` write, with the theme
 * presets in `themes/` beside `cdn/`: `embed.js` lists them. `checks.element-size` has the
 * commands.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { brotliCompressSync, constants } from "node:zlib";
import { importsOf } from "./chunks.ts";
import { CONFIGURATIONS, MODULES, type ModuleSpec } from "./modules.ts";

export const brotli = (bytes: Uint8Array | string): number =>
  brotliCompressSync(bytes, {
    params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: 0 },
  }).length;

/**
 * The built files a row's name stands for: an entry as is, a chunk with its hash. Several
 * chunks may share a name (the bundler names a small re-exporting chunk after its module).
 */
export function filesOf(name: string, built: readonly string[]): string[] {
  if (/\.(js|css)$/.test(name)) return built.includes(name) ? [name] : [];
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const chunk = new RegExp(`^${escaped}-[A-Za-z0-9_-]{8}\\.js$`);
  return built.filter((f) => chunk.test(f));
}

/**
 * A requested path with its hashes as `*`, as the golden lists of the tested configurations name
 * it, so a list survives a change of content (a site's bundler may add its own hash to a chunk's
 * name).
 */
export function normalisePath(path: string): string {
  return path
    .replace(/(-[A-Za-z0-9_-]{8})+\.js$/, "-*.js")
    .replace(/\/[0-9a-f]{12}\.html$/, "/*.html")
    .replace(/\/([a-z0-9-]+)\.[0-9a-f]{12}\//, "/$1.*/")
    .replace(/\/[0-9a-f]{64}(\.\w+)$/, "/*$1");
}

export interface ModuleSize {
  /** Brotli bytes beyond its needs. */
  size: number;
  /** The files that make it up: its own and the static imports its needs do not load. */
  files: string[];
  /** Row names with no built file. */
  missing: string[];
}

export interface Report {
  /** Brotli bytes of every file in the directory (and `../embed.js` when there). */
  files: Record<string, number>;
  modules: Record<string, ModuleSize>;
  /** Built files no module claims. */
  unclaimed: string[];
}

const ALL = MODULES as Record<string, ModuleSpec>;

/** The package whose pages the report measures: its outputs are text, so no item view loads. */
const PACKAGE = "echo";

/** The files each of `names` imports statically (none for a sheet). */
function importsIn(dir: string, names: readonly string[]): Record<string, string[]> {
  return Object.fromEntries(
    names.map((name) => [
      name,
      name.endsWith(".js")
        ? importsOf(readFileSync(join(dir, name), "utf8")).static.map((path) => path.slice(2))
        : [],
    ]),
  );
}

/** Adds `start` and every file it imports statically, at any depth, to `seen`. */
function closure(start: string, imports: Record<string, string[]>, seen: Set<string>): Set<string> {
  const next = imports[start];
  if (seen.has(start) || next === undefined) return seen;
  seen.add(start);
  for (const name of next) closure(name, imports, seen);
  return seen;
}

export function measure(dir: string, modules: Record<string, ModuleSpec> = ALL): Report {
  const built = readdirSync(dir).filter((n) => /\.(js|css)$/.test(n));
  if (existsSync(join(dir, "..", "embed.js"))) built.push("../embed.js");
  const files = Object.fromEntries(built.map((n) => [n, brotli(readFileSync(join(dir, n)))]));
  const imports = importsIn(dir, built);
  const named = (names: readonly string[]) => names.flatMap((n) => filesOf(n, built));
  const needed = (name: string, seen = new Set<string>()): Set<string> => {
    for (const need of modules[name]?.needs ?? [])
      if (!seen.has(need)) {
        seen.add(need);
        needed(need, seen);
      }
    return seen;
  };
  const report: Report = { files, modules: {}, unclaimed: [] };
  const claimed = new Set<string>();
  for (const [name, spec] of Object.entries(modules)) {
    const before = new Set<string>();
    for (const need of needed(name))
      for (const f of named(modules[need]?.files ?? [])) closure(f, imports, before);
    const own = new Set<string>();
    for (const f of named(spec.files)) closure(f, imports, own);
    const mine = [...own].filter((f) => !before.has(f)).sort();
    for (const f of mine) claimed.add(f);
    report.modules[name] = {
      size: mine.reduce((total, f) => total + (files[f] ?? 0), 0),
      files: mine,
      missing: spec.files.filter((n) => filesOf(n, built).length === 0),
    };
  }
  report.unclaimed = built.filter((f) => !claimed.has(f)).sort();
  return report;
}

/** What `--check` fails for: a file no module claims, a row with no file. Never a size. */
export function problems(report: Report): string[] {
  const found: string[] = [];
  for (const [name, { missing }] of Object.entries(report.modules))
    for (const file of missing) found.push(`${name}: no built file for ${file}`);
  for (const file of report.unclaimed) found.push(`${file}: no module of modules.ts claims it`);
  return found;
}

/** The paths a tested page fetched, by phase: one package's lists of a golden file. */
export type Fetched = Readonly<Record<string, readonly string[]>>;

/** The script of the directory that a page fetches. */
export interface PageSizes {
  /** Brotli bytes, by phase. */
  phases: Record<string, number>;
  /** Paths of the directory that the page's list names and no built file has: not counted. */
  missing: string[];
}

/** A path under which a tested page fetches a file of the directory. */
const IN_DIRECTORY = /^\/(element|paidia\/cdn)\//;

/** Where the tested pages find a file of the directory: on the site, or on the CDN. */
const servedAt = (file: string): string[] =>
  file === "../embed.js"
    ? ["/paidia/cdn/embed.js"]
    : [`/element/${file}`, `/paidia/cdn/element/${file}`];

/**
 * Each page's script by phase, from the paths it fetched and the sizes `measure` found. A path
 * that several built files share (`/element/controls-*.js`) stands for those that the phase's
 * other files import, or for all of them when none does. Undefined for a page with script from
 * elsewhere than the directory: a bundler wrote it, with the elements inside.
 */
export function configurationSizes(
  dir: string,
  files: Report["files"],
  pages: Readonly<Record<string, Fetched | undefined>>,
): Record<string, PageSizes | undefined> {
  const scripts = Object.keys(files).filter((name) => name.endsWith(".js"));
  const imports = importsIn(dir, scripts);
  const listed = new Map<string, string[]>();
  for (const file of scripts)
    for (const path of servedAt(file).map(normalisePath))
      listed.set(path, [...(listed.get(path) ?? []), file]);
  const sizes = (page: Fetched): PageSizes | undefined => {
    const result: PageSizes = { phases: {}, missing: [] };
    const loaded = new Set<string>();
    for (const [phase, paths] of Object.entries(page)) {
      // A blob is a file of the language package: its worker's script, not the page's.
      const names = paths.filter((path) => path.endsWith(".js") && !path.includes("/blobs/"));
      if (!names.every((path) => IN_DIRECTORY.test(path))) return undefined;
      result.missing.push(...names.filter((path) => !listed.has(path)));
      const found = names.map((path) => listed.get(path) ?? []);
      const reached = new Set<string>();
      for (const [file, ...others] of found)
        if (file !== undefined && others.length === 0) closure(file, imports, reached);
      const fetched = found.flatMap((candidates) => {
        const imported = candidates.filter((file) => reached.has(file));
        return imported.length > 0 ? imported : candidates;
      });
      let bytes = 0;
      for (const file of fetched) {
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
    "`node packages/element/sizes.ts <element-dir> --write` (do not edit it by hand). Without",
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
  const [dir, flag] = process.argv.slice(2);
  if (!dir || (flag !== undefined && flag !== "--check" && flag !== "--write")) {
    console.error("usage: sizes.ts <dir> [--check | --write]");
    process.exit(2);
  }
  const root = join(import.meta.dirname, "..", "..");
  const golden = join(root, "tests", "golden", "configurations");
  const record = join(root, "docs", "sizes.md");
  const report = measure(dir);
  const configurations = configurationSizes(
    dir,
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
  if (flag === "--check") {
    const found = problems(report);
    if (found.length > 0) {
      console.error(found.join("\n"));
      process.exit(1);
    }
  }
}
