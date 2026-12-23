// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The security switches with their page sides (docs/plan.md D119, D134), for the kernel's
 * `switches.ts` alone.
 *
 * Each `import()` is a chunk the build puts behind the loader's guard, loaded for the values
 * that the switch's `loads` names: a default page loads none but autorun's, at the first
 * playground that carries the mark, and threads', at the first engine with a variant that needs
 * them (`checks.sandbox-default` holds that no chunk imports one statically). The list and its rows are frozen and nothing adds to it at run time.
 */
import { autorun } from "./autorun/validate.ts";
import { canvas } from "./canvas/validate.ts";
import { markup } from "./markup/validate.ts";
import { network } from "./network/validate.ts";
import { renderers } from "./renderers/validate.ts";
import type { Hook, Switch } from "./switch.ts";
import { threads } from "./threads/validate.ts";

const row = <S, H extends Hook>(s: Switch<S, H>): Switch<S, H> => Object.freeze(s);

/** Every switch of `rules.ts`, in its order, with its page side. */
export const SWITCHES = Object.freeze([
  row({ rules: network, load: () => import("./network/page.ts") }),
  row({ rules: renderers, load: () => import("./renderers/page.ts") }),
  row({ rules: autorun, load: () => import("./autorun/page.ts") }),
  row({ rules: markup, load: () => import("./markup/page.ts") }),
  row({ rules: threads, load: () => import("./threads/page.ts") }),
  row({ rules: canvas, load: () => import("./canvas/page.ts") }),
] as const);
