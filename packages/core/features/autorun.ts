/**
 * The `autorun` feature (docs/plan.md D109 row 4, D123): a playground the page marked
 * `autorun` runs once by itself, when it is near the viewport, if its text is still what the
 * page's markup said. The table loads it for a playground whose options carry the mark, and for
 * no other (D107).
 *
 * This is the playground's side: it enlists the playground with the core's port, which loads the
 * autorun switch's rules (`sandbox/autorun/page.ts`) through the kernel when the site's value is
 * not `"off"` and gives them the model's facts (the hash of the code, who wrote each part of the
 * document), and it starts the run. The rules, the order and the kernel's admission are the
 * switch's; on the site's remote the kernel sends the admitted text and no other, without asking
 * the reader. The run is wholly the page's: it names the page's own `stdin` and `argv`, and the
 * model sends nothing else with it, whatever the reader typed or chose in the fields while it
 * waited. A refusal shows the ordinary Run and nothing else.
 */
import type { By } from "../../kernel/index.ts";
import { splitArgv } from "../argv.ts";
import { type CorePort, coreFeature } from "../model/core-port.ts";
import type { FeatureHost } from "../model/feature.ts";

/** Nothing to call: the feature runs the playground by itself. */
export type AutorunApi = Record<never, never>;

declare module "../model/feature.ts" {
  interface FeatureApis {
    autorun: AutorunApi;
  }
}

export const autorun = coreFeature({
  name: "autorun",
  install: (host: FeatureHost, core: CorePort): AutorunApi => {
    const mark = host.options().autorun;
    if (!mark) return {};
    /** The admission of the run this feature started: only a run it started is weighed again. */
    let current: By | undefined;
    let withdraw: (() => void) | undefined;
    let gone = false;

    void core.autorun(mark.hash).then(
      (gate) => {
        if (!gate || gone) return;
        // After the stored text and the share link are read, the facts are the ones that count.
        core.hold(({ by }) => by === current && !gate.permits());
        withdraw = gate.enlist(mark.near, async (by) => {
          current = by;
          try {
            // The page's own input, as a press on the untouched page would send it (D91).
            const { stdin, argv = "" } = host.options();
            await host.model.run(undefined, {
              by,
              argv: splitArgv(argv),
              ...(stdin ? { stdin } : {}),
            });
          } finally {
            current = undefined;
          }
        });
      },
      () => {},
    );

    host.onDispose(() => {
      gone = true;
      withdraw?.();
    });
    return {};
  },
});
