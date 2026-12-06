// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The registry of the switches' page sides (docs/plan.md D119): an id and a lazy import of
 * its `page.ts`. Only the kernel imports this file. Every `import()` here is a chunk the
 * build puts behind the loader's guard, loaded at the first engine of a page whose value for
 * the switch is not the default; a default page reaches none of them
 * (`checks.sandbox-default`). The validators are not here: `kernel/config.ts` imports each
 * `validate.ts` directly.
 */
import type { PageHooks, PageHost } from "./switch.ts";

export const PAGES = {
  network: async (settings: readonly string[], host: PageHost): Promise<PageHooks> =>
    (await import("./network/page.ts")).page(settings, host),
  renderers: async (settings: "package" | readonly string[]): Promise<PageHooks> =>
    (await import("./renderers/page.ts")).page(settings),
} as const;

export type { FrameOpener, PageHooks, PageHost } from "./switch.ts";
