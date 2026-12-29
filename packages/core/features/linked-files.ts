/**
 * The `linked-files` feature (docs/plan.md D262): a file beside the code that another playground of the page
 * makes, named by its `id`. The file is that playground's program, as the reader has it (a stylesheet beside a
 * page), or with `output` what an output of it shows (a query's rows beside the program that reads them).
 *
 * - **The text.** A program is what a run of it evaluates, without the hidden text after it and the files beside it. An
 *   output counts once its run ended well (`outputFile`); its last good text stays while a later run
 *   goes on or failed. Until there is one, the page's own text for the file stands.
 * - **Whose it is.** The file is as foreign as what it is made of (D115), so a program from a link is foreign
 *   here too, whatever this playground's own code is. An output is never the site's: what the reader typed into
 *   that one's fields may be in it.
 * - **The run.** A playground whose output is a file here runs first, by the same press, unless what it shows is of
 *   its program as it is (`runNeeded`). If there is no result then, this run fails (`dependency-failed`). Nothing of it runs for an
 *   output that follows the code, or a foreign document, whose reader pressed for what they saw. An autorun, which
 *   is wholly the site's, is not for a playground with such a file.
 * - **The others.** The `cells` feature watches and names the playgrounds (`watchSources`), and the `notes`
 *   feature contributes the files and shows them (`madeFiles`), with the page's own.
 */
import { composeChain, dependencyOrder } from "../../data/chain.ts";
import { checkFiles, type SiblingFile } from "../../data/notes.ts";
import { outputFile, outputNamed } from "../../data/output-file.ts";
import { until } from "../../data/until.ts";
import { isAutorun } from "../../kernel/index.ts";
import { type Item, PlaygroundError } from "../../protocol/index.ts";
import type { Shown } from "../../protocol/parts.ts";
import { type Cell, cellOf, cellsOf, chainOf } from "../cells.ts";
import type { Model } from "../facade.ts";
import { type MadeFiles, madeFiles } from "../made-files.ts";
import { type CorePort, coreFeature } from "../model/core-port.ts";
import type { FeatureHost } from "../model/feature.ts";
import { sourceOf, textSince } from "../model/source.ts";
import { OtherProgram } from "../pressed-for.ts";
import type { Provenance } from "../storage.ts";
import { cells, hasResult, provenanceOf, watchSources } from "./cells.ts";
import { runNeeded } from "./needed.ts";

/** What `feature("linked-files")` gives: nothing to call, the files are the snapshot's `files`. */
export type LinkedFilesApi = Record<never, never>;

declare module "../model/feature.ts" {
  interface FeatureApis {
    "linked-files": LinkedFilesApi;
  }
}

/** A file as the page names it, with the playground that makes it. */
type Link = SiblingFile & { readonly from: string };

/** What a file is now: its part of the document, and what it was made of. */
interface Made {
  readonly part: NonNullable<ReturnType<MadeFiles>>;
  readonly source: Cell;
  readonly items?: readonly Item[] | undefined;
}

/** The ids of the playgrounds that a playground runs first, by the cell it is: what a cycle is found by. */
const runsFirst = new WeakMap<Cell, () => string[]>();

/** The most foreign of those who wrote the cells: one that does not say is foreign (D117). */
function writerOf(chain: readonly Cell[]): Provenance {
  const writers = chain.map(provenanceOf);
  if (writers.some((by) => by === undefined || by === "foreign")) return "foreign";
  return writers.includes("reader") ? "reader" : "site";
}

export const linkedFiles = coreFeature({
  name: "linked-files",
  needs: [cells],
  install: (host: FeatureHost, core: CorePort): LinkedFilesApi => {
    const model = host.model;
    const registry = host.options().cells ?? cellsOf();
    const self = cellOf(model);
    let links: Link[] = [];
    let made = new Map<string, Made>();
    /** How many runs of this playground wait for one that makes a file. */
    let waiting = 0;

    const read = (): void => {
      links = checkFiles(host.options().files).filter((file): file is Link => !!file.from);
    };
    read();
    runsFirst.set(self, () => links.flatMap(({ from, output }) => (output ? [from] : [])));

    /** The playground that makes a file, and what of it the file is; none where the page has none of that `id`. */
    const madeBy = ({ from, output }: Link) => {
      const source = registry.get(from);
      const asks = source && sourceOf(source);
      if (!asks) return undefined;
      const shows = source as Cell & Model;
      return { source: shows, asks, shown: output ? outputNamed(shows, output) : undefined };
    };

    /** Has the playground of `link` give its output, for a run of this one that asks `check` and ends with `signal`. */
    async function produce(link: Link, check: () => void, signal: AbortSignal): Promise<void> {
      // Before its package is loaded its outputs are not known.
      await until(signal, madeBy(link)?.source.ready.catch(() => {}) ?? Promise.resolve());
      let by = madeBy(link);
      if (by?.shown && hasResult(by.source, by.shown.output)) return;
      check();
      // A press on a foreign document was for the program that the reader saw, with the file as it was.
      if (by?.shown && host.document.composed().provenance !== "foreign") {
        await runNeeded(by.source, [by.shown.output], check, signal).catch((error: unknown) => {
          if (error instanceof OtherProgram) throw error;
        });
        // The page may have made it anew since.
        by = madeBy(link);
        const result = by?.shown && by.source.snapshot.outputs[by.shown.output];
        if (result?.status === "ok" && !result.earlier) return;
      }
      throw new PlaygroundError(
        "dependency-failed",
        `the file ${JSON.stringify(link.name)} waits for a result of the playground ${JSON.stringify(link.from)}`,
      );
    }

    function make(link: Link, before: Made | undefined): Made | undefined {
      const by = madeBy(link);
      if (!by) return undefined;
      const { source, asks, shown } = by;
      const chain = chainOf(source, registry).cells;
      const provenance = writerOf(chain);
      if (!link.output) {
        const parts = chain.map(({ setup, prelude, code }) => ({ setup, prelude, code }));
        const { text } = composeChain(parts, asks.rules());
        const since = Math.max(...chain.map(textSince));
        return { source, part: { text, provenance, since, made: "new" } };
      }
      const last = before?.source === source ? before : undefined;
      const { snapshot } = source;
      const result = shown && snapshot.outputs[shown.output];
      // A run that goes on, or that failed, leaves the file as the last good one made it.
      if (result?.status !== "ok" || result.earlier)
        return last && { ...last, part: { ...last.part, made: "old" } };
      const { items } = result;
      const text = last?.items === items ? last.part.text : outputFile(shown as Shown, items);
      const foreign = result.foreign || source.foreign || provenance === "foreign";
      const whose = foreign ? "foreign" : "reader";
      const same = last?.part.text === text && last.part.provenance === whose;
      return {
        source,
        items,
        part: {
          text,
          provenance: whose,
          since: same ? last.part.since : performance.now(),
          made: snapshot.state.stale.includes(result.output) ? "old" : "new",
        },
      };
    }

    function error(): PlaygroundError | undefined {
      for (const link of links) {
        const { name, from, output } = link;
        const by = madeBy(link);
        const of = `the file ${JSON.stringify(name)} is made by ${JSON.stringify(from)}`;
        if (!by)
          return new PlaygroundError(
            "dependency-missing",
            `${of}, and no playground here has this id`,
          );
        if (output && !by.shown && by.source.outputs.length > 0)
          return new PlaygroundError(
            "dependency-missing",
            `${of}, which has no output ${JSON.stringify(output)}`,
          );
        const { error } = chainOf(by.source, registry);
        if (error) return error;
      }
      const order = dependencyOrder<Cell>(
        self,
        (cell) =>
          [...cell.dependsOn, ...(runsFirst.get(cell)?.() ?? [])].flatMap(
            (name) => (typeof name === "string" ? registry.get(name) : cellOf(name as never)) ?? [],
          ),
        { name: (cell) => cell.id ?? cell.label ?? "this playground" },
      );
      return "failure" in order
        ? new PlaygroundError(order.failure.code, order.failure.message)
        : undefined;
    }

    madeFiles.set(model, ({ name }) => made.get(name)?.part);
    const moved = watchSources(model, {
      ids: () => links.map(({ from }) => from),
      error,
      made() {
        const before = made;
        made = new Map(
          links.flatMap((link) => {
            const now = make(link, before.get(link.name));
            return now ? [[link.name, now] as const] : [];
          }),
        );
        return links.some(({ name }) => {
          const [now, was] = [made.get(name)?.part, before.get(name)?.part];
          return (
            now?.text !== was?.text ||
            now?.provenance !== was?.provenance ||
            now?.made !== was?.made
          );
        });
      },
      current: () =>
        waiting === 0 &&
        links.every((link) => {
          const by = madeBy(link);
          return by !== undefined && (!link.output || hasResult(by.source, by.shown?.output));
        }),
    });
    host.onOptions((changed) => {
      if (!changed.has("files")) return;
      read();
      moved();
    });

    core.hold(({ by }) => isAutorun(by) && links.some(({ output }) => output));
    core.beforeRun(async (kind, check, signal) => {
      if (kind === "auto") return;
      waiting++;
      try {
        for (const link of links) if (link.output) await produce(link, check, signal);
        // The files are the new ones before what follows the code hears that nothing is waited for (`live`).
        moved();
      } finally {
        waiting--;
      }
    });
    host.onDispose(() => {
      madeFiles.delete(model);
    });
    return {};
  },
});
