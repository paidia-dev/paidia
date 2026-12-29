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
 *
 * The playgrounds that make a file beside the code (D262) are watched, named and weighed with the cells; what they
 * give is the `linked-files` feature's (`watchSources`). An output that `live` names, and that the reader ran, runs
 * again once everything that changed under it has its result (`CorePort.follow`).
 */
import { type Cell, CELL, cellOf, cellsOf, chainOf, type Use, usesOf } from "../cells.ts";
import type { Model } from "../facade.ts";
import { type CorePort, coreFeature } from "../model/core-port.ts";
import type { FeatureHost } from "../model/feature.ts";
import { sourceOf, textSince } from "../model/source.ts";
import type { CellsKeys } from "../model/types.ts";
import type { PlaygroundError } from "../../protocol/index.ts";
import { runOutputs } from "../runs.ts";
import type { Provenance } from "../storage.ts";
import type { SessionApi } from "./session.ts";

/** What `feature("cells")` gives. */
export interface CellsApi {
  /** The cells this one builds on, and the playgrounds that make a file beside its code, that exist now, in the order named. */
  uses(): readonly Use[];
}

declare module "../model/feature.ts" {
  interface FeatureApis {
    cells: CellsApi;
  }
}

/**
 * Who wrote `cell`, as the cell or its class says (a model's getter), never what `Object.prototype`
 * holds: a cell that says nothing is foreign (D117). So is one in a foreign package, whoever wrote its code: an example of
 * that package may be in it, which the site and the reader know nothing of.
 */
export function provenanceOf(cell: Cell): Provenance | undefined {
  if (sourceOf(cell[CELL])?.foreignPackage()) return "foreign";
  for (let at: object | null = cell; at !== null && at !== Object.prototype; ) {
    if (Object.hasOwn(at, "provenance")) return (cell as { provenance?: Provenance }).provenance;
    at = Object.getPrototypeOf(at) as object | null;
  }
  return undefined;
}

/**
 * Whether what `cell` shows is the result of its program as it is: of the output named, else of each that its Run
 * gives. A program that nobody runs, such as a stylesheet, has none to wait for.
 */
export function hasResult(cell: object, output?: string): boolean {
  const { outputs, snapshot } = cell as Model;
  const runs = runOutputs(outputs).filter((o) => o.triggers.includes("run"));
  return (output ? [output] : runs.map((o) => o.id)).every((name) => {
    const shown = snapshot.outputs[name];
    return shown?.status === "ok" && !shown.earlier && !snapshot.state.stale.includes(name);
  });
}

/** The playgrounds that make files beside this one's code, as the `linked-files` feature knows them (D262). */
export interface FileSources {
  /** Their ids, in the page's order. */
  ids(): readonly string[];
  /** Why one of the files cannot be made. */
  error(): PlaygroundError | undefined;
  /** Makes the files again: whether one is another than before. */
  made(): boolean;
  /** Whether each playground has its result, and no run of this one waits for it. */
  current(): boolean;
}

const watchers = new WeakMap<object, (sources: FileSources) => () => void>();

/** Has the `cells` feature of `model` watch these. The function returned says that something about them changed. */
export const watchSources = (model: object, sources: FileSources): (() => void) =>
  watchers.get(model)?.(sources) ?? (() => {});

export const cells = coreFeature({
  name: "cells",
  install: (host: FeatureHost, core: CorePort): CellsApi => {
    const model = host.model;
    const registry = host.options().cells ?? cellsOf();
    /** This model as the other cells read it. */
    const self = cellOf(model);
    let offUses: (() => void)[] = [];
    /** What the dependencies contributed when last looked at; a change in it is a change of this cell. */
    let key = "";
    /** Whether everything this one is built on has its result. */
    let settled = false;
    let sources: FileSources | undefined;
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
    /** Why a run cannot be: the cells do not join, or a file cannot be made. */
    const problem = (): PlaygroundError | undefined => chain().error ?? sources?.error();
    const usesError = (): CellsKeys["usesError"] => {
      const error = problem();
      return error && { code: error.code, message: error.message };
    };
    /** What this one names itself: the cells it builds on, then the playgrounds that make its files. */
    const named = () => [...self.dependsOn, ...(sources?.ids() ?? [])];
    const uses = () => usesOf(named(), registry);
    host.slice<CellsKeys>({ uses: [], usesError: undefined }, () => ({
      uses: uses(),
      usesError: usesError(),
    }));
    const isSettled = (): boolean =>
      (sources?.current() ?? true) && chain().cells.every((c) => c === self || hasResult(c));

    const contribution = host.document.contribute(() => {
      askSession();
      const { cells: found } = chain();
      const error = problem();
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
      return JSON.stringify([doc.text.slice(0, doc.usesEnd), uses(), usesError(), doc.provenance]);
    };

    /**
     * Every cell this one reaches through `dependsOn` and through what makes its files, whether or not the
     * chain is valid, to hear of changes in each, and the page's cells, to hear of an id that comes later.
     */
    function watch(): void {
      for (const off of offUses) off();
      offUses = [];
      if (gone) return;
      const seen = new Set<Cell>([self]);
      const hear = (names: Cell["dependsOn"]): void => {
        for (const name of names) {
          const found = typeof name === "string" ? registry.get(name) : name[CELL];
          if (!found || seen.has(found)) continue;
          seen.add(found);
          offUses.push((found as unknown as Model).subscribe(() => changed()));
          hear(found.dependsOn);
        }
      };
      hear(named());
      offUses.push(registry.subscribe(() => changed()));
      key = usesKey();
      settled = isSettled();
    }

    /**
     * Something this cell builds on changed (or `force`: its list did): when what it contributes
     * to the document differs, the document is composed again, so this cell's outputs are stale,
     * its live outputs follow and an editor takes the new text in place. Nothing else runs by itself, but
     * for an output that `live` names and the reader ran, once all of it has its result.
     */
    function changed(force = false): void {
      if (gone) return;
      const made = sources?.made();
      const was = settled;
      if (made || force || usesKey() !== key) {
        // A new dependency, or one that went, changes what is reachable.
        watch();
        contribution.invalidate();
      } else {
        settled = isSettled();
        if (settled === was) return;
      }
      if (settled && !problem()) core.follow();
    }
    watchers.set(model, (its) => {
      sources = its;
      changed(true);
      return () => changed(true);
    });

    watch();
    host.onOptions((options) => {
      if (options.has("dependsOn")) changed(true);
    });
    host.onDispose(() => {
      gone = true;
      for (const off of offUses) off();
      offUses = [];
    });

    return { uses };
  },
});
