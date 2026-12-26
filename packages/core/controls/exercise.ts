/**
 * An exercise's controls (docs/plan.md D172, D130): Hint, which opens the next of the page's hints
 * and says how many are left, and Solution, a toggle that opens the page's solution. The view draws
 * them in a row below the code where the page wrote something for them, unless its toolbar names one
 * (`../../view/regions.ts`); a `<paidia-control>` may name them too, and
 * `command="--hint"` presses the first. They load when one is first needed; the press loads the
 * `hints` feature, which the playground has already.
 */
import { noteWords } from "../../data/note-text.ts";
import { tellReader } from "../said.ts";
import type { Control } from "./control.ts";

const hidden = { label: "", hidden: true } as const;

export const hint: Control = {
  name: "hint",
  messages: ["hint", "hintsLeft"],
  state(s, t) {
    if (!s.hints || s.hints.shown.length + s.hints.left === 0) return hidden;
    // With none left it stays, and the view leaves it the focus (`aria-disabled`).
    const { left } = s.hints;
    return { label: t("hint"), detail: t("hintsLeft", { n: left }), disabled: left === 0 };
  },
  async press(pg) {
    const opened = (await pg.feature("hints")).next();
    const { shown = [] } = pg.snapshot.hints ?? {};
    const text = shown.at(-1);
    if (opened && text !== undefined)
      tellReader(pg, "srHint", { n: shown.length, text: noteWords(text) });
  },
};

export const solution: Control = {
  name: "solution",
  messages: ["solution"],
  state(s, t) {
    if (!s.hints?.solution) return hidden;
    return { label: t("solution"), pressed: s.hints.solution.shown };
  },
  async press(pg, _event, s) {
    (await pg.feature("hints")).showSolution(s.hints?.solution?.shown !== true);
  },
};
