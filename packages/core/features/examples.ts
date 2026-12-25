/**
 * The `examples` feature (docs/plan.md D117): the package's example programs, fetched from its
 * directory the first time they are asked for and kept. An example that needs more than its code and its
 * input is left out (`core/examples.ts`, D236). A view with an examples menu loads it
 * when the menu opens; a model that never asks never downloads it.
 */
import { PlaygroundError } from "../../protocol/index.ts";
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
    return {
      async list() {
        fetched ??= host.model.ready.then(async () => {
          const l = host.package();
          if (!l) throw new PlaygroundError("cancelled", "the playground was disposed");
          const read = async (path: string) => {
            const url = new URL(path, l.base);
            const response = await fetch(url);
            if (!response.ok)
              throw new PlaygroundError("network", `${path}: HTTP ${response.status}`, {
                url: url.href,
              });
            return response.text();
          };
          return Promise.all(
            offeredExamples(l.manifest).map(async ({ path, stdin }) => {
              const [code, input] = await Promise.all([path, stdin].map((p) => p && read(p)));
              return { code: code ?? "", ...(input === undefined ? {} : { stdin: input }) };
            }),
          );
        });
        fetched.catch(() => {
          fetched = undefined;
        });
        const found = await fetched;
        // The names as they are now: the page may have changed its language since.
        const names = host.model.language?.examples ?? [];
        return found.map((example, i) => ({ name: names[i] ?? "", ...example }));
      },
    };
  },
});
