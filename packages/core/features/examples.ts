/**
 * The `examples` feature (docs/plan.md D117): the package's example programs, fetched from its
 * directory the first time they are asked for, checked against the manifest's hashes (D51) and kept. An example that needs more than its code and its
 * input is left out (`core/examples.ts`, D236). A view with an examples menu loads it
 * when the menu opens; a model that never asks never downloads it.
 */
import { type PackageEntry, packageFile } from "../../kernel/index.ts";
import { inputOf, PlaygroundError } from "../../protocol/index.ts";
import { coreFeature } from "../model/core-port.ts";
import type { FeatureHost } from "../model/feature.ts";
import { offeredExamples } from "../examples.ts";

/** One example, whole: put in a playground, it runs as the package's author wrote it. */
export interface Example {
  /** In the playground's language where the package has it (D205). */
  name: string;
  code: string;
  /** What it reads, for every output that takes `stdin` (D236). */
  stdin?: string;
}

/** What `feature("examples")` gives. */
export interface ExamplesApi {
  /**
   * The package's examples that need no files, arguments, hidden parts or tests beside their code; a
   * failed fetch is tried again next time.
   */
  list(): Promise<Example[]>;
}

declare module "../model/feature.ts" {
  interface FeatureApis {
    examples: ExamplesApi;
  }
}

export const examples = coreFeature({
  name: "examples",
  install: (host: FeatureHost): ExamplesApi => {
    /** The examples but for their names, in the manifest's order. */
    let fetched: Promise<Omit<Example, "name">[]> | undefined;
    /** The package that they are of. */
    let from: PackageEntry | undefined;
    return {
      async list() {
        await host.model.ready;
        const { language, packages } = host.model;
        if (!language) throw new PlaygroundError("cancelled", "the playground was disposed");
        // As the page says now: it may have pinned the directory since the last call, and the package is
        // then another. The names stay those of the package that the playground runs.
        const entry = await packages.language(language.id);
        if (from !== entry) [from, fetched] = [entry, undefined];
        fetched ??= (async () => {
          const read = async (file: { path: string; hash?: string | undefined }) =>
            new TextDecoder().decode(await packageFile(entry, file));
          return Promise.all(
            offeredExamples(entry.manifest).map(async (example) => {
              const input = inputOf(example);
              const [code, stdin] = await Promise.all([read(example), input && read(input)]);
              return { code, ...(stdin === undefined ? {} : { stdin }) };
            }),
          );
        })();
        const asked = fetched;
        asked.catch(() => {
          if (fetched === asked) fetched = undefined;
        });
        const found = await asked;
        // The names as they are now: the page may have changed its language since.
        const names = host.model.language?.examples ?? [];
        return found.map((example, i) => ({ name: names[i] ?? "", ...example }));
      },
    };
  },
});
