/**
 * The `cells` feature (docs/plan.md D92, D117): a playground with an `id` is a cell of its page,
 * and `dependsOn` names the cells whose documents come before its own. A run puts their code
 * first, in dependency order, each once, in the one document; a change in one marks this one's
 * outputs stale. A cycle, a dependency in another language or an id with no cell fails a run
 * (`dependency-cycle`, `dependency-language`, `dependency-missing`).
 *
 * The cells it builds on are parts of the document before the reader's own, each with who wrote
 * it (D115): the most foreign part decides the engine and what a press admits. The feature owns
 * `uses` and `usesError` of the snapshot. A playground with an `id` is found by the others
 * without it; the facade loads it only for a playground that has a `dependsOn`, so a page with
 * none downloads nothing of it.
 */
import { type Cell, CELL, cellsOf, chainOf, type Use, usesOf } from "../cells.ts";
import { builtin } from "../model/internals.ts";
import { textSince } from "../model/since.ts";
import type { CellsKeys } from "../model/types.ts";
import type { Provenance } from "../storage.ts";

/** How long after a dependency's last change an editor that shows it is updated; a run does not wait. */
const QUIET_MS = 300;

/** What `feature("cells")` gives. */
export interface CellsApi {
  /** The cells this one builds on that exist now, in the order named. */
  uses(): readonly Use[];
}

declare module "../model/feature.ts" {
  interface FeatureApis {
    cells: CellsApi;
  }
}

export const cells = /* @__PURE__ */ builtin<CellsApi>("cells", (host) => {
  const core = host.core;
  const registry = core.options.cells ?? cellsOf();
  /** This model as the other cells read it. */
  const self = host.model[CELL];
  let offUses: (() => void)[] = [];
  /** What the dependencies contributed when last looked at; a change in it is a change of this cell. */
  let key = "";
  let timer: ReturnType<typeof setTimeout> | undefined;
  let gone = false;

  const chain = () => chainOf(self, registry);
  const usesError = (): CellsKeys["usesError"] => {
    const { error } = chain();
    return error && { code: error.code, message: error.message };
  };
  host.slice<CellsKeys>({ uses: [], usesError: undefined }, () => ({
    uses: usesOf(self, registry),
    usesError: usesError(),
  }));

  host.document.contribute(() => {
    const { cells: found, error } = chain();
    if (error) return { error };
    return {
      before: found
        .filter((c) => c !== self)
        .map((c) => ({
          name: c.id ?? c.label ?? "cell",
          setup: c.setup,
          prelude: c.prelude,
          code: c.code,
          provenance: (c as unknown as { provenance?: Provenance }).provenance,
          since: textSince(c[CELL]),
        })),
    };
  });

  const usesKey = (): string => {
    const doc = core.document();
    return JSON.stringify([
      doc.text.slice(0, doc.usesEnd),
      usesOf(self, registry),
      usesError(),
      core.trust(),
    ]);
  };

  /**
   * Every cell this one reaches through `dependsOn`, whether or not the chain is valid, to hear
   * of changes in each (a change in a dependency's own dependencies reaches it through them),
   * and the page's cells, to hear of an id that comes later.
   */
  function watch(): void {
    for (const off of offUses) off();
    offUses = [];
    if (gone) return;
    const seen = new Set<Cell>([self]);
    const queue: Cell[] = [self];
    while (queue.length > 0) {
      const cell = queue.shift() as Cell;
      for (const dep of cell.dependsOn) {
        const found = typeof dep === "string" ? registry.get(dep) : dep[CELL];
        if (!found || seen.has(found)) continue;
        seen.add(found);
        queue.push(found);
        offUses.push(
          (found as unknown as { subscribe(listener: () => void): () => void }).subscribe(() =>
            changed(),
          ),
        );
      }
    }
    offUses.push(registry.subscribe(() => changed()));
    key = usesKey();
  }

  /** The editor takes the dependencies' text in place. */
  const place = () => core.editor()?.setPrefix(core.prefix() ?? {});

  /**
   * Something this cell builds on changed (or `force`: its list did): when what it contributes to
   * the document differs, this cell's outputs are stale, its live outputs follow, and an editor
   * takes the new text in place (a moment after the last change: it holds the dependencies' text).
   * Nothing runs by itself.
   */
  function changed(force = false): void {
    if (gone) return;
    const next = usesKey();
    if (next === key && !force) return;
    key = next;
    // A new dependency, or one that went, changes what is reachable.
    watch();
    clearTimeout(timer);
    timer = undefined;
    if (core.editor())
      timer = setTimeout(() => {
        timer = undefined;
        place();
        core.refresh();
      }, QUIET_MS);
    // A dependency that turned foreign (or stopped being) moves the cell to the engine it calls for.
    core.placeEngine();
    core.scheduleLive();
    void core.syncDocument().catch(() => {});
    core.refresh();
  }

  watch();
  core.engine({
    declared() {
      watch();
      changed(true);
    },
    // A dependency changed a moment ago: the editor holds its text, and the server reads the
    // document from the editor, so the editor takes the new text in place before a run (D92).
    beforeRun() {
      if (timer === undefined) return;
      clearTimeout(timer);
      timer = undefined;
      place();
    },
  });
  host.onDispose(() => {
    gone = true;
    clearTimeout(timer);
    for (const off of offUses) off();
    offUses = [];
  });
  // The document gained the dependencies' parts: what it is made of changed.
  core.touched();

  return { uses: () => usesOf(self, registry) };
});
