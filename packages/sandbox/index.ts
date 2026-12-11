// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The security switches with their page sides (docs/plan.md D119, D134), for the kernel's
 * `switches.ts` alone.
 *
 * Each `import()` is a chunk the build puts behind the loader's guard, loaded for the values
 * that the switch's `loads` names: a default page loads none but autorun's, at the first
 * playground that carries the mark (`checks.sandbox-default` holds that no chunk imports one
 * statically). The list and its rows are frozen and nothing adds to it at run time.
 */
import { autorun } from "./autorun/validate.ts";
import { markup } from "./markup/validate.ts";
import { network } from "./network/validate.ts";
import { renderers } from "./renderers/validate.ts";
import type { Hook, Switch } from "./switch.ts";

/** The autorun page side gives its rules alone; the list gives them the name of their hook. */
const autorunSide = { load: () => import("./autorun/page.ts") };

const row = <S, H extends Hook>(s: Switch<S, H>): Switch<S, H> => Object.freeze(s);

/** Every switch of `rules.ts`, in its order, with its page side. */
export const SWITCHES = Object.freeze([
  row({ rules: network, load: () => import("./network/page.ts") }),
  row({ rules: renderers, load: () => import("./renderers/page.ts") }),
  row({
    rules: autorun,
    load: async () => {
      const { page } = await autorunSide.load();
      return { page: async (_value, host) => ({ autorun: await page("marked", host) }) };
    },
  }),
  row({ rules: markup, load: () => import("./markup/page.ts") }),
] as const);
