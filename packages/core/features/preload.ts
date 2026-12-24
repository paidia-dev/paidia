/**
 * The `preload` feature (docs/plan.md D175): a playground whose site wants its language ready
 * ahead of the reader waits for its turn in the page's queue (`./preload.queue.ts`), and in its
 * turn asks the model for it (`CorePort.prepare`), where the kernel's rules hold.
 *
 * The table loads it only where the option or the site's default asks for it.
 */
import { type PreloadStage, preloads } from "../../data/preload.ts";
import { settings } from "../../kernel/index.ts";
import { type CorePort, coreFeature } from "../model/core-port.ts";
import type { FeatureHost } from "../model/feature.ts";
import { enlist, left } from "./preload.queue.ts";

/** What `feature("preload")` gives: nothing, the playground's turn comes by itself. */
export type PreloadApi = Record<never, never>;

declare module "../model/feature.ts" {
  interface FeatureApis {
    preload: PreloadApi;
  }
}

/** The most memory of a device that is spared an engine that waits, in GB. */
const SMALL_GB = 4;

/**
 * What to make ready on this device. Not every one has the memory of a running language to spare
 * (D175's table), and a phone's browser ends a page that takes too much; the page cannot tell. So
 * the setting downloads the files alone on a device with little memory (Safari and Firefox do not
 * say how much) and on one with a touch screen alone, whatever memory it says. A script's
 * `pg.preload("engine")` is not asked.
 */
function fitting(stage: PreloadStage): PreloadStage {
  const { deviceMemory = Infinity } = globalThis.navigator as { deviceMemory?: number };
  const small = deviceMemory <= SMALL_GB || !matchMedia("(any-pointer: fine)").matches;
  return small ? "files" : stage;
}

export const preload = coreFeature({
  name: "preload",
  install: (host: FeatureHost, core: CorePort): PreloadApi => {
    const { element: given } = host.options();
    const element = typeof Element !== "undefined" && given instanceof Element ? given : undefined;
    const there = () => element?.isConnected !== false;
    let withdraw: (() => void) | undefined;
    const follow = () => {
      withdraw?.();
      const stage = preloads(host.options().preload, settings().defaults.preload);
      withdraw =
        stage &&
        enlist({
          element,
          turn: async () => (there() ? core.prepare(fitting(stage)) : { ready: false }),
        });
    };
    follow();
    host.onOptions((changed) => {
      if (changed.has("preload")) follow();
    });
    let was = there();
    const off = host.model.subscribe(() => {
      const is = there();
      if (was && !is) left();
      was = is;
    });
    host.onDispose(() => {
      off();
      withdraw?.();
    });
    return {};
  },
});
