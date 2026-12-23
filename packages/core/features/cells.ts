/**
 * The `cells` feature (docs/plan.md D92, D117): a playground with an `id` is a cell of its page,
 * and `dependsOn` names the cells whose documents come before its own. A run puts their code
 * first, in dependency order, each once, in the one document; a change in one marks this one's
 * outputs stale. A cycle, a dependency in another language or an id with no cell fails a run
 * (`dependency-cycle`, `dependency-language`, `dependency-missing`).
 *
 * The cells it builds on are parts of the document before the reader's own, each with who wrote
 * it (D115): the most foreign part decides the engine and what a press admits. A part that ran in
 * this run's environment already, as the `session` feature says (D98), stays in the language
 * server's document and out of the text a run in the session sends (`inSession`). The feature owns
 * `uses` and `usesError` of the snapshot. A playground with an `id` is found by the others
 * without it; the table loads it only for a playground that has a `dependsOn`, so a page with
 * none downloads nothing of it. An editor takes what the dependencies contribute a moment after
 * their last change, and a run at once: the model does that for every contribution.
 */
import { type Cell, CELL, cellOf, cellsOf, chainOf, type Use, usesOf } from "../cells.ts";
import { coreFeature } from "../model/core-port.ts";
import type { FeatureHost } from "../model/feature.ts";
import { textSince } from "../model/since.ts";
import type { CellsKeys } from "../model/types.ts";
import type { Provenance } from "../storage.ts";
import type { SessionApi } from "./session.ts";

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

/**
 * Who wrote `cell`, as the cell or its class says (a model's getter), never what `Object.prototype`
 * holds: a cell that says nothing is foreign (D117).
 */
function provenanceOf(cell: object): Provenance | undefined {
  for (let at: object | null = cell; at !== null && at !== Object.prototype; ) {
    if (Object.hasOwn(at, "provenance")) return (cell as { provenance?: Provenance }).provenance;
    at = Object.getPrototypeOf(at) as object | null;
  }
  return undefined;
}

export const cells = coreFeature({
  name: "cells",
  install: (host: FeatureHost): CellsApi => {
    const model = host.model;
    const registry = host.options().cells ?? cellsOf();
    /** This model as the other cells read it. */
    const self = cellOf(model);
    let offUses: (() => void)[] = [];
    /** What the dependencies contributed when last looked at; a change in it is a change of this cell. */
    let key = "";
    /** The list of cells this one builds on that `watch()` followed. */
    let declared = model.dependsOn;
    let gone = false;
    /**
     * The session feature of this playground, once it is in: it alone knows which cells ran in the
     * environment this run names. Until then no part is left out of a run: each runs whole.
     */
    let session: SessionApi | undefined;
    let asked = false;
    const askSession = (): void => {
      if (asked || host.options().session === undefined) return;
      asked = true;
      void model.feature("session").then(
        (api) => {
          session = api;
        },
        () => {},
      );
    };
    askSession();

    const chain = () => chainOf(self, registry);
    const usesError = (): CellsKeys["usesError"] => {
      const { error } = chain();
      return error && { code: error.code, message: error.message };
    };
    host.slice<CellsKeys>({ uses: [], usesError: undefined }, () => ({
      uses: usesOf(self, registry),
      usesError: usesError(),
    }));

    const contribution = host.document.contribute(() => {
      askSession();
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
            provenance: provenanceOf(c),
            since: textSince(c[CELL]),
            inSession: session?.ran(c) === true,
          })),
      };
    });

    const usesKey = (): string => {
      const doc = host.document.composed();
      return JSON.stringify([
        doc.text.slice(0, doc.usesEnd),
        usesOf(self, registry),
        usesError(),
        doc.provenance,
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
      declared = model.dependsOn;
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

    /**
     * Something this cell builds on changed (or `force`: its list did): when what it contributes
     * to the document differs, the document is composed again, so this cell's outputs are stale,
     * its live outputs follow and an editor takes the new text in place. Nothing runs by itself.
     */
    function changed(force = false): void {
      if (gone) return;
      const next = usesKey();
      if (next === key && !force) return;
      key = next;
      // A new dependency, or one that went, changes what is reachable.
      watch();
      contribution.invalidate();
    }

    watch();
    // `dependsOn` set again: the cells it reaches change.
    const offDeclared = model.subscribe(() => {
      if (model.dependsOn !== declared) changed(true);
    });
    host.onDispose(() => {
      gone = true;
      offDeclared();
      for (const off of offUses) off();
      offUses = [];
    });

    return { uses: () => usesOf(self, registry) };
  },
});
