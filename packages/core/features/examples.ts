/**
 * The `examples` feature (docs/plan.md D117): the package's example programs, fetched from its
 * directory the first time they are asked for and kept. A view with an examples menu loads it
 * when the menu opens; a model that never asks never downloads it.
 */
import { PlaygroundError } from "../../protocol/index.ts";
import { coreFeature } from "../model/core-port.ts";
import type { FeatureHost } from "../model/feature.ts";

/** One example: its name in the manifest and its code. */
export interface Example {
  name: string;
  code: string;
}

/** What `feature("examples")` gives, and the facade's `examples()` calls. */
export interface ExamplesApi {
  /** The package's examples; a failed fetch is tried again next time. */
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
    let fetched: Promise<Example[]> | undefined;
    return {
      list() {
        fetched ??= host.model.ready.then(async () => {
          const l = host.package();
          if (!l) throw new PlaygroundError("cancelled", "the playground was disposed");
          return Promise.all(
            l.manifest.examples.map(async (e) => {
              const url = new URL(e.path, l.base);
              const response = await fetch(url);
              if (!response.ok)
                throw new PlaygroundError("network", `${e.path}: HTTP ${response.status}`, {
                  url: url.href,
                });
              return { name: e.name, code: await response.text() };
            }),
          );
        });
        fetched.catch(() => {
          fetched = undefined;
        });
        return fetched;
      },
    };
  },
});
