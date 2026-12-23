/**
 * Check (docs/plan.md D193, D130): runs the page's tests of an exercise, and nothing else. It is for
 * the outputs that answer them (`tests` in their declaration), which Run leaves out. The stock toolbar
 * has it beside Run on a playground with tests; a toolbar, a `<paidia-control>` and
 * `command="--check"` name it.
 *
 * It is there while the page has tests, until the package is loaded and has no output for them. Like
 * Run it may be pressed before: the press waits for the package, and the kernel admits no foreign text
 * that came meanwhile (D115). It is a run like another: a remote it needs asks the reader first.
 */
import type { Control } from "./control.ts";

const LOADING = ["loading", "starting"];

export const check: Control = {
  name: "check",
  starts: true,
  messages: ["check"],
  state(s, t) {
    const answers = s.language?.outputs.some((o) => o.tests);
    if (!s.tests || (s.state.package === "loaded" && !answers)) return { label: "", hidden: true };
    const busy = s.state.running.length > 0 || LOADING.includes(s.state.engine);
    return { label: t("check"), disabled: busy, busy, act: "run" };
  },
  async press(pg, event) {
    await pg.ready;
    const ids = pg.outputs.filter((o) => o.tests).map((o) => o.id);
    if (pg.tests && ids.length > 0) await pg.run(ids, { by: event ?? "site" });
  },
};
