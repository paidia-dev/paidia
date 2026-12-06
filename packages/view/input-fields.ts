// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The fields an output asks the reader for up front (docs/plan.md D91): a text area for its
 * standard input, a line for its command-line arguments and a radio group for each option,
 * below the code. A lazy chunk: the playground view loads it only for an output that `takes`
 * input or declares `options`, once the `input` feature holds values for it. The values live in
 * the model (the snapshot's `input` key); typing writes them through the feature, and every run
 * of the output sends them. Parts `input`, `stdin`, `argv`, `option`.
 */
import type { OutputDecl } from "../protocol/index.ts";
import type { Playground } from "../core/facade.ts";
import type { Translator } from "../core/i18n.ts";
import type { InputApi } from "../core/features/input.ts";
import type { InputValues } from "../core/model/types.ts";
import { sheetOf } from "../core/styles.ts";
import { h, set, setText } from "./dom.ts";

let nextId = 0;

/** The fields of `decl`, which the playground's `input` feature holds values for. */
function build(
  pg: Playground,
  decl: OutputDecl,
  translator: () => Translator,
): { nodes: Node[]; update(): void } {
  const uid = `pg-input-${++nextId}`;
  const kinds = pg.snapshot.input[decl.id]?.kinds ?? [];
  const values = () => pg.snapshot.input[decl.id];
  /** What a field writes: through the feature, which keeps the values (it is in, or no field is). */
  const set = (next: Partial<InputValues>) =>
    (pg as unknown as { installed(name: "input"): InputApi | undefined })
      .installed("input")
      ?.set(decl.id, next);

  const field = (label: HTMLElement, control: HTMLElement) =>
    h("div", { class: "pg-field" }, label, control);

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
    const legend = h("legend", { class: "pg-field-label" }, option.title);
    const radios = option.values.map((value) => {
      const radio = h("input", {
        type: "radio",
        name: `${uid}-${option.id}`,
        value: value.id,
        onchange: () => {
          if (radio.checked) set({ options: { ...values()?.options, [option.id]: value.id } });
        },
      });
      return {
        radio,
        id: value.id,
        label: h("label", { class: "pg-segment" }, radio, value.title, " "),
      };
    });
    const node = h(
      "fieldset",
      { class: "pg-field", part: "option", "data-option": option.id },
      legend,
      h("div", undefined, ...radios.map((r) => r.label)),
    );
    return { option, radios, node };
  });

  const nodes = [
    kinds.includes("stdin") && decl.takes?.includes("stdin") ? field(stdinLabel, stdin) : undefined,
    kinds.includes("argv") && decl.takes?.includes("argv") ? field(argvLabel, argv) : undefined,
    ...(kinds.includes("options") ? groups.map((g) => g.node) : []),
  ].filter((n) => n !== undefined);

  function update(): void {
    const v = values();
    if (!v) return;
    const t = translator();
    setText(stdinLabel, t("inputStdin"));
    setText(argvLabel, t("inputArgv"));
    // A field the reader is typing in keeps its text and caret.
    if (stdin.value !== v.stdin) stdin.value = v.stdin;
    if (argv.value !== v.argv) argv.value = v.argv;
    for (const g of groups) {
      const chosen = v.options[g.option.id] ?? g.option.default ?? g.option.values[0]?.id;
      for (const r of g.radios) r.radio.checked = r.id === chosen;
    }
  }
  update();

  return { nodes, update };
}

/** The fields' layout, adopted by the root they are in; the rest of the look is the page's. */
const LAYOUT = `.pg-input { display: flex; flex-wrap: wrap; gap: var(--pg-space-2, var(--pgd-space-2));
  padding: var(--pg-space-2, var(--pgd-space-2)) var(--pg-pad, var(--pgd-pad)); }
.pg-field { flex: 1 1 14em; margin: 0; padding: 0; border: 0; }
.pg-field-text { box-sizing: border-box; width: 100%; font: inherit; }`;
let layout: CSSStyleSheet | undefined;

/**
 * The playground's fields: a function that, called at every update of the view with the selected
 * output, gives the group (`.pg-input`, part `input`) filled with the fields the page asked for
 * (`kinds`) and the output declares, or nothing when there are none. It makes the fields when
 * the output changed and reads the model again otherwise. `root` is where the view draws: the
 * layout sheet goes to its root, unless the host is `unstyled`.
 */
export function mount(
  pg: Playground,
  translator: () => Translator,
  root: Node,
): (output: string | undefined) => HTMLElement | undefined {
  const container = h("div", { class: "pg-input", part: "input", role: "group" });
  let was: { id: string; update(): void; shown: boolean } | undefined;
  return (output) => {
    const decl = pg.outputs.find((o) => o.id === output);
    if (!decl) {
      if (was) container.replaceChildren();
      was = undefined;
      return undefined;
    }
    if (was?.id !== decl.id) {
      const made = build(pg, decl, translator);
      container.replaceChildren(...made.nodes);
      set(container, "aria-label", decl.title);
      was = { id: decl.id, update: made.update, shown: made.nodes.length > 0 };
      const sheets = root.getRootNode() as Document | ShadowRoot;
      layout ??= sheetOf(LAYOUT);
      if (was.shown && !(sheets as ShadowRoot).host?.hasAttribute("unstyled"))
        if (!sheets.adoptedStyleSheets.includes(layout))
          sheets.adoptedStyleSheets = [...sheets.adoptedStyleSheets, layout];
    }
    was.update();
    return was.shown ? container : undefined;
  };
}
