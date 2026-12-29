/**
 * The mark control (docs/plan.md D261): a phrase of the text that points at the code. The places are
 * the `markers` of its `<paidia-control>`, in the notation of `<paidia-playground markers>`. They are
 * marked while the reader points at the phrase; a press scrolls to the first and keeps the mark, until it
 * is pressed again or another phrase of the playground is. The `marks` feature does the marking, so the
 * outputs mark their parts too.
 *
 * It says the line that a press goes to, as the reader sees it numbered. Once an edit has taken away
 * what it points at, it cannot be pressed until the code is back.
 */
import { placesOf } from "../features/marks.places.ts";
import type { Model } from "../facade.ts";
import type { Control, ControlSnapshot } from "./control.ts";

/** The phrases of each playground that the reader points at now, the last one last: the pointer may be on one, the focus on another. */
const pointed = new WeakMap<Model, string[]>();

const places = ({ markers, original, code }: ControlSnapshot) =>
  markers === undefined ? [] : placesOf(markers, original, code);

export const mark: Control = {
  name: "mark",
  messages: ["goToLine"],
  state(s, t) {
    if (s.markers === undefined) return { label: "", hidden: true };
    const [first] = places(s);
    // Not hidden: the words stay in their sentence.
    if (!first) return { label: s.markers, disabled: true, pressed: false };
    // The lines of the prelude have numbers too, once the page shows it (D197).
    const before = s.fixed.prelude?.text.split("\n").length ?? 0;
    const label = t("goToLine", { line: before + first.line + 1 });
    return { label, description: label, pressed: s.markedAs === s.markers };
  },
  async point(pg, on, { markers }) {
    if (markers === undefined) return;
    const now = pointed.get(pg) ?? [];
    const own = [...now, markers];
    if (on) now.push(markers);
    else now.splice(now.lastIndexOf(markers), 1);
    pointed.set(pg, now);
    const marks = await pg.feature("marks");
    // What an output links meanwhile, such as the word that a sound says, is not a phrase's to take away.
    if (on || own.includes(pg.snapshot.linkedAs ?? "")) marks.link(now.at(-1) ?? null);
  },
  async press(pg, _event, s) {
    if (places(s).length === 0) return;
    const marks = await pg.feature("marks");
    const kept = s.markedAs === s.markers;
    // The press that takes the mark away takes what it points at with it: it would look as if nothing happened.
    if (kept) marks.link(null);
    marks.mark(kept ? null : (s.markers ?? null), { scroll: "always" });
  },
};
