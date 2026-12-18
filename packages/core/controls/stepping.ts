/**
 * The controls of stepping (docs/plan.md D95, D130): Step back, Step and Step to cursor, for a
 * language that checks a proof or program in steps. They load when a toolbar, a
 * `<paidia-control>`, a `command` button or their key first names one.
 *
 * - A site names them for a package that steps; they are not in the stock toolbar. Each can be
 *   pressed once the package is loaded and its engine is not loading. Once the package is loaded
 *   and its manifest declares no steps, they are not there (`hidden`), as Format is without a
 *   server: the manifest says it, so none is drawn and then taken away.
 * - Each names the act `activate`: a step checks the document, so a foreign document steps only on
 *   the reader's own press of the button (D115). The outputs that follow the cursor are a run:
 *   on a foreign document the reader presses Run for them. Their keys (`Alt-p`, `Alt-n`,
 *   `Alt-Enter`) press them on every rung, only where the package steps (elsewhere they stay the
 *   editor's), and a key is not the reader's act.
 * - A press does nothing on a playground without the `steps` feature (its package declares no
 *   steps), as on one from `createModel()` that has not installed it: no feature is loaded and no
 *   engine started for it. A step that fails moves nothing.
 */
import type { MessageKey } from "../i18n.ts";
import type { Control } from "./control.ts";
import type { StepTo } from "../features/steps.ts";
import type { PlaygroundCore } from "../facade.ts";

const LOADING = ["loading", "starting"];

function stepControl(
  name: string,
  message: MessageKey,
  to: (pg: PlaygroundCore) => StepTo,
): Control {
  return {
    name,
    messages: [message],
    state: (s, t) =>
      s.state.package === "loaded" && s.steps === false
        ? { label: "", hidden: true }
        : {
            label: t(message),
            disabled: s.state.package !== "loaded" || LOADING.includes(s.state.engine),
            act: "activate",
          },
    async press(pg, event) {
      // The feature's keys are in the snapshot once it is in: a package that declares steps.
      if (pg.snapshot.checking === undefined) return;
      try {
        await (await pg.feature("steps")).step(to(pg), { by: event ?? "host" });
      } catch {
        // A refused or failed step moves nothing; the checked code says where it is.
      }
    },
  };
}

export const stepBack = stepControl("step-back", "stepBack", () => "previous");
export const step = stepControl("step", "step", () => "next");
export const stepTo = stepControl("step-to", "stepTo", (pg) => pg.selection.to);
