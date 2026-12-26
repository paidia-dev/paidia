/**
 * Check (docs/plan.md D193, D130): runs the page's tests of an exercise, and nothing else. It is for
 * the outputs that answer them (`tests` in their declaration), which Run leaves out. The stock toolbar
 * has it beside Run on a playground with tests; a toolbar, a `<paidia-control>` and
 * `command="--check"` name it.
 *
 * It is there while the page has tests, until the package is loaded and has no output for them. Like
 * Run it may be pressed before: the press waits for the package, and the kernel admits no foreign text
 * that came meanwhile (D115). It is a run like another: a remote it needs asks the reader first, and
 * before the first press it names the download, as Run does.
 */
import { downloadOf } from "./builtin.ts";
import { packageCame } from "../model/model.ts";
import type { Control } from "./control.ts";

const LOADING = ["loading", "starting"];

export const check: Control = {
  name: "check",
  starts: true,
  messages: ["check", "downloadSize", "downloadWords"],
  state(s, t) {
    const answers = s.language?.outputs.some((o) => o.tests);
    if (!s.tests || (s.state.package === "loaded" && !answers)) return { label: "", hidden: true };
    const busy =
      s.state.waiting === true || s.state.running.length > 0 || LOADING.includes(s.state.engine);
    const label = t("check");
    return { label, disabled: busy, busy, act: "run", ...downloadOf(s, t, label) };
  },
  async press(pg, event) {
    const by = event ?? "site";
    // Which outputs answer the tests, only the package says.
    if (!(await packageCame(pg))) return;
    const ids = pg.outputs.filter((o) => o.tests).map((o) => o.id);
    if (pg.tests && ids.length > 0) await pg.run(ids, { by });
  },
};
