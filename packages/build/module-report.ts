// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The module report (docs/plan.md D124): which modules of the elements (`modules.ts`) a
 * playground of a package downloads, by phase, with each one's brotli size from the built
 * `element/` and `chunks/`. `paidia site` and `paidia check` print it (`--modules`, `--json`).
 *
 * What the package declares decides the item views (one per kind its outputs list), the pane of its
 * groups (D174) and the language-server modules (a worker that serves `lsp`). The editor rung, the
 * features and the parts a page asks for and the site's own views are the page's: the report lists
 * the default page, the `basic` editor included, and names what it left out.
 */
import { MODULES, type Phase } from "../element/modules.ts";
import { measure } from "../element/sizes.ts";
import type { KnownKind, Manifest } from "../protocol/index.ts";

/** What of a manifest decides the modules. */
type Deciding = Pick<Manifest, "outputs" | "groups" | "workers">;

/**
 * The module that draws each kind of the protocol, none for text the pane draws itself (its tags
 * take `view-tags`, which no manifest says). A kind of a package's own is drawn by `view-frame`.
 */
const VIEW_OF: Record<KnownKind, string | undefined> = {
  "text/plain": undefined,
  "text/x-ansi": undefined,
  "application/vnd.playground.code+json": "view-code",
  "application/vnd.playground.tree+json": "view-rare",
  "application/vnd.playground.graph+json": "view-graph",
  "application/vnd.playground.table+json": "view-rare",
  "application/vnd.playground.diagnostics+json": "view-diagnostics",
  "application/vnd.playground.goals+json": "view-goals",
  "application/vnd.playground.verdicts+json": "view-rare",
  "application/vnd.playground.file+json": "view-file",
  "application/vnd.playground.canvas+json": "view-canvas",
  "application/mathml+xml": "view-formula",
  "application/vnd.playground.state+json": "view-state",
  "application/vnd.playground.trace+json": "view-trace",
  "audio/wav": "view-sound",
  "image/svg+xml": "view-svg",
  "image/png": "view-image",
  "image/jpeg": "view-image",
  "image/webp": "view-image",
  "text/html": "view-frame",
};

/** What every playground of the default page loads, by module name. */
const PAGE = ["define", "static-sheet", "playground", "pane", "editor-basic", "highlighter"];

export interface ReportedModule {
  name: string;
  phase: Phase;
  /** Brotli bytes it adds to the modules before it. */
  bytes: number;
}

export interface ModuleReport {
  /** The package's id, or undefined for the default page alone. */
  package?: string;
  modules: ReportedModule[];
  /** The sum of the modules loaded with the page (phase `parse`). */
  parseBytes: number;
  /** The sum of all of them. */
  totalBytes: number;
}

/** The modules of `modules.ts` that a playground of `manifest` loads, in load order. */
export function moduleNames(manifest?: Deciding): string[] {
  const names = new Set<string>(PAGE);
  for (const { kinds, parts = [] } of manifest?.outputs ?? []) {
    for (const kind of kinds) {
      const view = Object.hasOwn(VIEW_OF, kind) ? VIEW_OF[kind as KnownKind] : "view-frame";
      if (view) names.add(view);
    }
    for (const { view } of parts)
      if (view) names.add(`view-${view}` satisfies keyof typeof MODULES);
  }
  if (manifest?.groups?.length) names.add("arranged");
  if (manifest?.workers.some((w) => w.serves.includes("lsp")))
    for (const name of ["lsp", "editor-lsp"]) names.add(name);
  const all = new Set<string>();
  const add = (name: string) => {
    if (all.has(name)) return;
    all.add(name);
    for (const need of MODULES[name as keyof typeof MODULES]?.needs ?? []) add(need);
  };
  for (const name of names) add(name);
  const order = (name: string) => [...Object.keys(MODULES)].indexOf(name);
  return [...all].sort((a, b) => order(a) - order(b));
}

/** The report for one package (or, with no manifest, the default page) over the elements in `dir` (`measure`). */
export function moduleReport(
  dir: string,
  manifest?: Deciding & Pick<Manifest, "id">,
): ModuleReport {
  const sizes = measure(dir).modules;
  const modules = moduleNames(manifest).flatMap((name) => {
    const spec = MODULES[name as keyof typeof MODULES];
    const size = sizes[name];
    return spec && size ? [{ name, phase: spec.loads as Phase, bytes: size.size }] : [];
  });
  return {
    ...(manifest ? { package: manifest.id } : {}),
    modules,
    parseBytes: modules.filter((m) => m.phase === "parse").reduce((n, m) => n + m.bytes, 0),
    totalBytes: modules.reduce((n, m) => n + m.bytes, 0),
  };
}

/** One report as lines of text: a module to a line, then the sums. */
export function formatReport(report: ModuleReport): string {
  const kB = (n: number) => `${(n / 1000).toFixed(1)} kB`;
  return [
    `modules a playground of ${report.package ?? "the default page"} loads (brotli, each beyond the ones before it)`,
    ...report.modules.map((m) => `  ${m.phase.padEnd(7)} ${m.name.padEnd(18)} ${kB(m.bytes)}`),
    `  with the page: ${kB(report.parseBytes)}; in all: ${kB(report.totalBytes)}`,
  ].join("\n");
}
