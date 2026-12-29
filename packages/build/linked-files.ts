/**
 * The files beside a playground's code that other playgrounds of its page make (docs/plan.md D262), for the steps of
 * the build, as the page has them after a press of Run: a program as it is composed, or what an output of it
 * shows, for which that playground runs. `page.ts` says which playground makes a file, and whether it can.
 */
import { composeChain } from "../data/chain.ts";
import { outputFile, outputNamed } from "../data/output-file.ts";
import type { Manifest } from "../protocol/index.ts";
import { PageError } from "./packages.ts";
import {
  type Chain,
  type ElementParts,
  type PagePlayground,
  quoted,
  solvedOf,
  solvedParts,
  type Used,
} from "./page.ts";
import type { Ran } from "./precompute.ts";
import { errorOf } from "./runs.ts";

/** What the files of a page are made with. */
export interface FileMaker {
  chainOf(playground: PagePlayground): Chain;
  /** The manifest of a language; none where the playgrounds have no package for it. */
  manifest(language: string): Promise<Manifest | undefined>;
  /** The run of a playground that produces `output`. Without it a file that is an output keeps the page's own text. */
  run?(
    playground: PagePlayground,
    parts: ElementParts,
    uses: readonly Used[],
    output: string,
  ): Promise<Ran | undefined>;
  /** Whether the page holds what a playground's run shows, before a reader presses anything. */
  holds?(playground: PagePlayground): boolean;
}

/**
 * The parts of `playground`, each file with its text; with `solved`, an exercise that makes one is solved.
 * Rejects with a `PageError` where a file cannot be made.
 */
export async function withFiles(
  playground: PagePlayground,
  by: FileMaker,
  solved = false,
): Promise<ElementParts> {
  const { parts } = playground;
  const chain = by.chainOf(playground);
  if ("failure" in chain) throw new PageError(chain.failure);
  if (chain.makers.size === 0) return parts;
  const files = (parts.files ?? []).map(async (file) => {
    const source = chain.makers.get(file.name);
    const text = source && (await textOf(source, file.output, by, solved));
    if (text === undefined) return file;
    // Until that one ran the page has its own text for the file, and what it shows here is not out of date by it.
    const made = file.output === undefined || by.holds?.(source as PagePlayground);
    return { ...file, text, ...(made ? { made: "new" as const } : {}) };
  });
  return { ...parts, files: await Promise.all(files) };
}

async function textOf(
  source: PagePlayground,
  output: string | undefined,
  by: FileMaker,
  solved: boolean,
): Promise<string | undefined> {
  const chain = by.chainOf(source);
  if ("failure" in chain) throw new PageError(`${source.name}: ${chain.failure}`);
  const uses = solved ? solvedOf(chain) : chain.uses;
  const own = solved ? solvedParts(source) : source.parts;
  const manifest = await by.manifest(chain.language);
  if (output === undefined) {
    const { after: _, ...program } = own;
    return composeChain([...uses.map((used) => used.parts), program], manifest).text;
  }
  if (!manifest || !by.run) return undefined;
  const shown = outputNamed(manifest, output);
  if (!shown) throw new PageError(`${source.name} has no output ${quoted(output)}`);
  const parts = { ...(await withFiles(source, by, solved)), code: own.code };
  const ran = await by.run(source, parts, uses, shown.output);
  const ended = ran?.ended.find((one) => one.output === shown.output);
  if (ended?.status === "ok") return outputFile(shown, ended.items);
  const why = ended?.status ? errorOf(ended) : (ended?.why ?? ran?.failed);
  throw new PageError(`${source.name} gives no file${why === undefined ? "" : `: ${why}`}`);
}
