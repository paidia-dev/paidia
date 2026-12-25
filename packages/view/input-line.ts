// SPDX-License-Identifier: MIT OR Apache-2.0
/// <reference types="vite/client" />
/**
 * The line a running program asks the reader for (docs/plan.md D97): the prompt, a text field and
 * an "End of input" button, below the output, from the program's first request until its run is
 * over. Enter sends the line; Ctrl+D or the button sends the end of input. What the reader sends
 * before the program asks again waits, in order, as in a terminal; the answered prompt is hidden
 * meanwhile, in its place. A region (D140, `regions.ts`): its chunk loads the
 * first time a program asks and no listener cancelled `playground-ask`, so a page whose programs
 * never ask fetches none of it. The text goes to the program through the `input-live` feature's
 * `answer()` and nowhere else: the field never autofills, and nothing stores or shares it. Focus
 * moves to the field only when the line opens, only if the reader's own press started the run
 * (`asking.focus`), and only while the focus is still in this playground or on nothing: a program
 * that asks again later never takes it from where the reader went (D115). As the line goes, the focus in it
 * goes back to what had it before (`focus.ts`). Where a page has `<paidia-output>` elements, the line
 * is in the one whose Run was pressed (D174). The playground's live region says the program waits.
 * When the run's hold is spent, a note says its time limit runs while it waits. In a package with
 * more than one output, the field's label also names the output that asks, around the prompt as
 * `inputFrom` places it: the line is drawn under whichever output is selected (D147). Parts `ask`,
 * `ask-prompt` (the prompt alone), `ask-line`, `ask-end`, `ask-note`.
 */
import type { InputLiveApi } from "../core/features/input-live.ts";
import type { Asking } from "../core/model/types.ts";
import type { InputResult } from "../protocol/index.ts";
import { addDefaultSheet } from "../core/styles.ts";
import { buttonNames, h, set, setText } from "./dom.ts";
import { returnFocus } from "./focus.ts";
import css from "./input-line.css?raw";
import type { AskedLine, RegionView } from "./regions.ts";

let nextId = 0;

/** The longest line the field takes: within the 64 KiB in UTF-8 an answer may be. */
const LINE_MAX = 16_384;

/** The id of the playground that an element of these shows; "" for any other element. */
const playgroundOf = (el: Element): string =>
  el.localName === "paidia-playground"
    ? el.id
    : ["paidia-control", "paidia-output"].includes(el.localName)
      ? (el.getAttribute("for") ?? "")
      : "";

/**
 * The focus is in the element that holds `el`, on another that shows the same playground (a
 * control, an output's pane, the playground itself), or on nothing. The element is the host of the
 * shadow root `el` is in, or the view's root (`.pg`) in a page's own DOM.
 */
function focusHere(el: Element): boolean {
  const active = document.activeElement;
  if (active === null || active === document.body) return true;
  const root = el.getRootNode();
  const here = root instanceof ShadowRoot ? root.host : el.closest(".pg");
  if (here === null) return false;
  if (here === active || here.contains(active)) return true;
  const id = playgroundOf(here);
  return id !== "" && playgroundOf(active) === id;
}

export const view: RegionView<AskedLine> = (host, ctx) => {
  addDefaultSheet(css);
  const uid = `pg-ask-${++nextId}`;
  // The region shows once the feature asks: its API is there before the reader can type.
  let input: InputLiveApi | undefined;
  void ctx.feature("input-live").then(
    (api) => {
      input = api;
      flush();
    },
    () => {},
  );
  let shown: Asking | undefined;
  /** What the reader sent before the program asked for it, in order: one answers each request. */
  let ahead: InputResult[] = [];
  const flush = () => {
    if (shown && ahead[0] && input?.answer(ahead[0], shown.run)) ahead.shift();
  };
  const send = (answer: InputResult) => {
    ahead.push(answer);
    line.value = "";
    flush();
  };
  // Live: the focus does not move at a later request, so a screen reader is told its prompt.
  const prompt = h("span", { class: "pg-ask-prompt", part: "ask-prompt", "aria-live": "polite" });
  // The words `inputFrom` puts before and after the prompt: the output that asks.
  const before = document.createTextNode("");
  const after = document.createTextNode("");
  const label = h("label", { class: "pg-ask-label", for: `${uid}-line` }, before, prompt, after);
  const line = h("input", {
    id: `${uid}-line`,
    class: "pg-field-text pg-ask-line",
    part: "ask-line",
    type: "text",
    maxlength: LINE_MAX,
    autocomplete: "off",
    spellcheck: false,
    onkeydown: (event: KeyboardEvent) => {
      if (event.isComposing) return;
      if (event.key === "Enter") {
        event.preventDefault();
        send({ text: line.value });
      } else if (event.key === "d" && event.ctrlKey && !event.altKey && !event.metaKey) {
        event.preventDefault();
        send({ eof: true });
      }
    },
  });
  const end = h("button", {
    type: "button",
    ...buttonNames("ask-end"),
    onclick: () => send({ eof: true }),
  });
  const note = h("p", { class: "pg-ask-note", part: "ask-note", role: "status" });
  const group = h("div", { class: "pg-ask", part: "ask", role: "group" }, label, line, end);
  host.append(group);
  returnFocus(group);
  /** The prompt; around it the title of the output that asks, if it has one to tell. */
  function labelFor({ asking, title }: AskedLine): void {
    const t = ctx.translator;
    setText(prompt, asking.prompt === "" ? t("inputStdin") : asking.prompt);
    // The translation places the prompt: a mark no title holds stands for it, and splits the words.
    const mark = "\u0000";
    const words = title === undefined ? mark : t("inputFrom", { output: title, prompt: mark });
    const at = words.indexOf(mark);
    setText(before, at < 0 ? words : words.slice(0, at));
    setText(after, at < 0 ? "" : words.slice(at + mark.length));
  }
  return {
    update(asked) {
      if (!asked) {
        // The run ended: what the reader typed for it goes with it.
        shown = undefined;
        ahead = [];
        line.value = "";
        return;
      }
      const t = ctx.translator;
      const { asking, waits } = asked;
      if (shown && shown.run !== asking.run) {
        ahead = [];
        line.value = "";
      }
      labelFor(asked);
      setText(end, t("inputEnd"));
      set(group, "aria-label", t(waits ? "inputWaiting" : "inputStdin"));
      group.toggleAttribute("data-waits", waits);
      if (asking.timed) {
        setText(note, t("inputTimed"));
        if (!note.parentNode) group.append(note);
      } else note.remove();
      const opened = shown?.run !== asking.run;
      shown = asking;
      // After this drawing: the answer changes what is drawn.
      if (waits) queueMicrotask(flush);
      // The reader's own press began the run: the field takes the focus once the line is placed,
      // unless the reader has gone elsewhere since.
      if (opened && asking.focus)
        queueMicrotask(() => {
          if (focusHere(host)) line.focus();
        });
    },
    destroy() {
      group.remove();
    },
  };
};
