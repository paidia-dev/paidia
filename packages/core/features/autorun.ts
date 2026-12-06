/**
 * The `autorun` feature (docs/plan.md D109 row 4, D123): a playground the page marked
 * `autorun` runs once by itself, when it is near the viewport, if its text is still what the
 * page's markup said. The facade loads it for a playground whose options carry the mark, and
 * for no other (D107).
 *
 * This is the playground's side: it gathers the facts (the hash of the code, who wrote each
 * part of the document, whether a worker would go to a remote) and starts the run. The rules,
 * the order and the kernel's admission are the autorun switch's (`sandbox/autorun/page.ts`),
 * loaded through the kernel when the site's value is not `"off"`. A refusal shows the ordinary
 * Run and nothing else.
 */
import type { AutorunFacts, By, Connection } from "../../kernel/index.ts";
import { documentHash } from "../../protocol/index.ts";
import { builtin } from "../model/internals.ts";

/** Nothing to call: the feature runs the playground by itself. */
export type AutorunApi = Record<never, never>;

declare module "../model/feature.ts" {
  interface FeatureApis {
    autorun: AutorunApi;
  }
}

export const autorun = /* @__PURE__ */ builtin<AutorunApi>("autorun", (host) => {
  const core = host.core;
  const mark = core.options.autorun;
  if (!mark) return {};
  /** The admission of the run this feature started: only a run it started is weighed again. */
  let current: By | undefined;
  let withdraw: (() => void) | undefined;
  let gone = false;

  const facts = (conn?: Connection | undefined): AutorunFacts => ({
    hash: documentHash(host.model.code),
    originalHash: mark.hash,
    provenances: core.provenances(),
    remote: ((conn ?? core.connection())?.remoteWorkers.length ?? 0) > 0,
  });

  void core.autorun().then(
    (gate) => {
      if (!gate || gone) return;
      // After the stored text and the share link are read, the facts are the ones that count.
      core.engine({
        held: (conn, _kind, by) => by === current && !gate.permits(facts(conn)),
      });
      withdraw = gate.enlist({
        near: mark.near,
        facts,
        start: async (by) => {
          current = by;
          try {
            await host.model.run(undefined, { by });
          } finally {
            current = undefined;
          }
        },
      });
    },
    () => {},
  );

  host.onDispose(() => {
    gone = true;
    withdraw?.();
  });
  return {};
});
