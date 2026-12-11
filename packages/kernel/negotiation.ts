/**
 * What the host tells a worker at `initialize` (docs/plan.md D84, docs/protocol.md
 * §4.1): the features it understands. The session adds the language the page shows its
 * interface in (LSP's `locale`). No DOM and no editor.
 */
import { type Infer, METHOD, type Method, PROTOCOL_VERSION } from "../protocol/index.ts";

/**
 * The features this host can name: those a worker's method needs. A connection names one only
 * while something serves its method (`naming`). Besides them the host sends and takes only what
 * version 1 had, plus what outputs and the manifest declare (`takes`, `options`, `follow`,
 * `project`, `l10n`).
 */
export const HOST_FEATURES_NAMED: readonly string[] = Object.freeze([
  ...new Set(
    Object.values<Method>(METHOD).flatMap(({ feature }) =>
      feature?.side === "host" ? [feature.name] : [],
    ),
  ),
]);

type Initialize = Infer<typeof METHOD.initialize.params>;

/**
 * `initialize`'s parameters with the host features that are `served` now, in place of any the page
 * listed: a worker that was told of a feature may use it. Without the playground's capability and
 * with nothing served they stay as they are.
 */
export function naming(params: Initialize, served: readonly string[]): Initialize {
  const { capabilities = {} } = params;
  const { experimental = {} } = capabilities;
  const { playground } = experimental;
  if (!playground && served.length === 0) return params;
  return {
    ...params,
    capabilities: {
      ...capabilities,
      experimental: {
        ...experimental,
        playground: {
          version: PROTOCOL_VERSION,
          kinds: [],
          ...playground,
          features: [...served],
        },
      },
    },
  };
}
