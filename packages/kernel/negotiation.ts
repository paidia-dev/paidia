/**
 * What the host tells a worker at `initialize` (docs/plan.md D84, docs/protocol.md
 * §4.1): the host features something serves now. The kernel names them; page code lists none
 * (D141). The session adds the language the page shows its interface in (LSP's `locale`). No
 * DOM and no editor.
 */
import { type Infer, type METHOD, PROTOCOL_VERSION } from "../protocol/index.ts";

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
