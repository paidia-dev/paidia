// SPDX-License-Identifier: MIT OR Apache-2.0
/// <reference types="vite/client" />
/**
 * The fields an output asks the reader for up front (docs/plan.md D91): a text area for its
 * standard input, a line for its command-line arguments and a radio group for each option,
 * below the code. A region (D140, `regions.ts`): its chunk loads for the selected output once it
 * `takes` input or declares `options` and the `input` feature holds values for it. The values
 * live in the model (the snapshot's `input` key); typing writes them through the feature, and
 * every run of the output sends them. Where the variant that runs can pause a program for input, the
 * empty stdin field says the program will ask (D177); where it lacks that (D94, D97), a note under
 * the field says to type the input before Run. Parts `input`, `stdin`, `argv`, `option`,
 * `stdin-note`.
 */
import type { OutputDecl } from "../protocol/index.ts";
import type { Translator } from "../core/i18n.ts";
import type { InputApi } from "../core/features/input.ts";
import type { InputValues } from "../core/model/types.ts";
import { addDefaultSheet } from "../core/styles.ts";
import { h, set, setText } from "./dom.ts";
import css from "./input-fields.css?raw";
import type { InputFields, RegionView } from "./regions.ts";

let nextId = 0;

/** The fields of `decl`, as the page asked for them (`kinds`); `set` gives the feature a field's value. */
function build(
  decl: OutputDecl,
  kinds: readonly string[],
  set: (next: Partial<InputValues>) => void,
): { nodes: Node[]; update(shown: InputFields, t: Translator): void } {
  const uid = `pg-input-${++nextId}`;
  let values: InputValues | undefined;

  const field = (label: HTMLElement, control: HTMLElement, ...more: HTMLElement[]) =>
    h("div", { class: "pg-field" }, label, control, ...more);
  /** Under the stdin field, where this browser runs a variant that cannot pause a program for input (D97). */
  const cannotPause = h("p", { class: "pg-field-note", part: "stdin-note" });

  const stdinLabel = h("label", { class: "pg-field-label", for: `${uid}-stdin` });
  const stdin = h("textarea", {
    id: `${uid}-stdin`,
    class: "pg-field-text",
    part: "stdin",
    rows: 3,
    maxlength: 262_144,
    spellcheck: false,
    autocomplete: "off",
    oninput: () => set({ stdin: stdin.value }),
  });
  const argvLabel = h("label", { class: "pg-field-label", for: `${uid}-argv` });
  const argv = h("input", {
    id: `${uid}-argv`,
    class: "pg-field-text",
    part: "argv",
    type: "text",
    maxlength: 1024,
    spellcheck: false,
    autocomplete: "off",
    oninput: () => set({ argv: argv.value }),
  });

  /** One radio group per option, its inputs by value id. */
  const groups = (decl.options ?? []).map((option) => {
    const legend = h("legend", { class: "pg-field-label" });
    const radios = option.values.map((value) => {
      const radio = h("input", {
        type: "radio",
        name: `${uid}-${option.id}`,
        value: value.id,
        onchange: () => {
          if (radio.checked) set({ options: { ...values?.options, [option.id]: value.id } });
        },
      });
      const title = document.createTextNode("");
      return {
        radio,
        id: value.id,
        title,
        label: h("label", { class: "pg-choice" }, radio, title, " "),
      };
    });
    const node = h(
      "fieldset",
      { class: "pg-field", part: "option", "data-option": option.id },
      legend,
      h("div", undefined, ...radios.map((r) => r.label)),
    );
    return { option, legend, radios, node };
  });

  const nodes = [
    kinds.includes("stdin") && decl.takes?.includes("stdin")
      ? field(stdinLabel, stdin, cannotPause)
      : undefined,
    kinds.includes("argv") && decl.takes?.includes("argv") ? field(argvLabel, argv) : undefined,
    ...(kinds.includes("options") ? groups.map((g) => g.node) : []),
  ].filter((n) => n !== undefined);

  function update({ decl: now, values: v, cannotPause: cannot }: InputFields, t: Translator): void {
    values = v;
    setText(stdinLabel, t("inputStdin"));
    setText(argvLabel, t("inputArgv"));
    cannotPause.hidden = !cannot;
    setText(cannotPause, t("inputCannotPause"));
    stdin.placeholder = v.asks ? t("inputAsks") : "";
    // A field the reader is typing in keeps its text and caret.
    if (stdin.value !== v.stdin) stdin.value = v.stdin;
    if (argv.value !== v.argv) argv.value = v.argv;
    for (const g of groups) {
      const chosen = v.options[g.option.id] ?? g.option.default ?? g.option.values[0]?.id;
      // The titles follow the page's language (D205); the fields stay, with the reader's focus.
      const option = now.options?.find((o) => o.id === g.option.id);
      setText(g.legend, option?.title ?? "");
      for (const r of g.radios) {
        r.radio.checked = r.id === chosen;
        setText(r.title, option?.values.find((value) => value.id === r.id)?.title ?? "");
      }
    }
  }
  return { nodes, update };
}

/** The fields' layout; the rest of the look is the page's. */

/**
 * The selected output's fields: the group (`.pg-input`, part `input`) holds the fields the page
 * asked for and the output declares. They are made again when the output changes and read the
 * model's values otherwise.
 */
export const view: RegionView<InputFields> = (host, ctx) => {
  addDefaultSheet(css);
  const container = h("div", { class: "pg-input", part: "input", role: "group" });
  // The region shows only once the feature holds values: its API is there before any typing.
  let input: InputApi | undefined;
  void ctx.feature("input").then(
    (api) => {
      input = api;
    },
    () => {},
  );
  let was: { id: string; update: ReturnType<typeof build>["update"] } | undefined;
  return {
    update(value) {
      if (!value) return;
      const { decl, values } = value;
      if (was?.id !== decl.id) {
        const made = build(decl, values.kinds, (next) => input?.set(decl.id, next));
        container.replaceChildren(...made.nodes);
        was = { id: decl.id, update: made.update };
        if (made.nodes.length > 0) {
          if (!container.parentNode) host.append(container);
        } else container.remove();
      }
      set(container, "aria-label", value.several ? decl.title : ctx.translator("inputStdin"));
      was.update(value, ctx.translator);
    },
    destroy() {
      container.remove();
    },
  };
};
