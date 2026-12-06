/**
 * What a page downloads for the elements (docs/plan.md D69, D108): the brotli size
 * (quality 11) of each module of `modules.ts` in a built `element/` directory, which
 * is what it adds to the modules it needs.
 *
 *   node packages/element/sizes.ts <dir>            print each module's size and budget
 *   node packages/element/sizes.ts <dir> --check    fail when a module exceeds its budget,
 *                                                   a built file belongs to no module, or a
 *                                                   row names a file that was not built
 *   node packages/element/sizes.ts <dir> --budgets  print each module's ceiling by the rule
 *                                                   of `modules.ts` (`ceiling`)
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { brotliCompressSync, constants } from "node:zlib";
import { importsOf } from "./chunks.ts";
import { MODULES, type ModuleSpec } from "./modules.ts";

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

/** The ceiling for a measured size: 2 % above it, rounded up to 100 B (`modules.ts`). */
export const ceiling = (size: number): number => Math.ceil((size * 1.02) / 100) * 100;

export function measure(dir: string, modules: Record<string, ModuleSpec> = ALL): Report {
  const built = readdirSync(dir).filter((n) => /\.(js|css)$/.test(n));
  if (existsSync(join(dir, "..", "embed.js"))) built.push("../embed.js");
  const files: Record<string, number> = {};
  const source: Record<string, string> = {};
  for (const name of built) {
    const bytes = readFileSync(join(dir, name));
    files[name] = brotli(bytes);
    if (name.endsWith(".js")) source[name] = bytes.toString("utf8");
  }
  const closure = (start: string, seen: Set<string>): Set<string> => {
    if (seen.has(start) || files[start] === undefined) return seen;
    seen.add(start);
    for (const next of importsOf(source[start] ?? "").static) closure(next.slice(2), seen);
    return seen;
  };
  const named = (names: readonly string[]) =>
    names.flatMap((n) => filesOf(n, built));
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
      for (const f of named(modules[need]?.files ?? [])) closure(f, before);
    const own = new Set<string>();
    for (const f of named(spec.files)) closure(f, own);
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

/** What `--check` finds wrong: a module over budget, a file no module claims, a row with no file. */
export function problems(report: Report, modules: Record<string, ModuleSpec> = ALL): string[] {
  const found: string[] = [];
  for (const [name, { size, missing }] of Object.entries(report.modules)) {
    const budget = modules[name]?.budget ?? 0;
    if (size > budget) found.push(`${name}: ${size} B > ${budget} B`);
    for (const file of missing) found.push(`${name}: no built file for ${file}`);
  }
  for (const file of report.unclaimed) found.push(`${file}: no module of modules.ts claims it`);
  return found;
}

if (import.meta.main) {
  const [dir, flag] = process.argv.slice(2);
  if (!dir) {
    console.error("usage: sizes.ts <dir> [--check]");
    process.exit(2);
  }
  const report = measure(dir);
  const kB = (n: number) => `${(n / 1000).toFixed(1)} kB`;
  for (const [name, { size, files }] of Object.entries(report.modules))
    console.log(
      flag === "--budgets"
        ? `${name}: ${ceiling(size)}`
        : `${name}: ${kB(size)} of ${kB(ALL[name]?.budget ?? 0)}  (${files.join(" ")})`,
    );
  if (flag === "--check") {
    const found = problems(report);
    if (found.length > 0) {
      console.error(found.join("\n"));
      process.exit(1);
    }
  }
}
