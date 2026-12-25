/**
 * The `checks` feature (docs/plan.md D193): what the page's tests came to, over every output of the
 * package that answers them (`tests` in its declaration), as `snapshot.checks` and the state `passed`.
 * It counts what those outputs show, on the code as it is, so an edit takes both back, and so do other
 * tests. A result a page seeded counts as one of the reader's.
 *
 * It is what the reader's own browser says: good for a mark on the page, no proof to a server.
 *
 * The table loads it for a playground with tests whose package answers them; no other fetches it.
 */
import type { Checks } from "../../data/snapshot.ts";
import type { KindData } from "../../protocol/index.ts";
import { tallyOf, VERDICTS_KIND } from "../../protocol/outputs.ts";
import { coreFeature } from "../model/core-port.ts";
import type { FeatureHost } from "../model/feature.ts";
import type { ChecksKeys } from "../model/types.ts";

/** Nothing to call: the feature fills a key of the snapshot. */
export type ChecksApi = Record<never, never>;

declare module "../model/feature.ts" {
  interface FeatureApis {
    checks: ChecksApi;
  }
}

export const checks = coreFeature({
  name: "checks",
  install: (host: FeatureHost): ChecksApi => {
    const { model } = host;
    const now = (): Checks | undefined => {
      const outputs = model.tests ? model.outputs.filter((o) => o.tests) : [];
      if (outputs.length === 0) return undefined;
      const { stale } = model.state;
      let [ok, passed, total] = [true, 0, 0];
      for (const { id } of outputs) {
        const { status, items } = model.output(id);
        // Not run yet, running, stopped or given up: no answer to count.
        if ((status !== "ok" && status !== "error") || stale.includes(id)) return undefined;
        const verdicts = items.flatMap((item) =>
          item.kind === VERDICTS_KIND ? (item.data as KindData<typeof VERDICTS_KIND>) : [],
        );
        const tally = tallyOf(verdicts);
        // An output that has no verdict, or skipped each test, has not seen one pass.
        ok &&= status === "ok" && tally.total > 0;
        passed += tally.passed;
        total += tally.total;
      }
      return { ok: ok && passed === total, passed, total };
    };
    host.slice<ChecksKeys>({ checks: undefined }, () => ({ checks: now() }));
    host.state("passed", () => now()?.ok === true);
    return {};
  },
});
