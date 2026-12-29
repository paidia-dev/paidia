// SPDX-License-Identifier: MIT OR Apache-2.0
/// <reference types="vite/client" />
/**
 * The fields an output asks the reader for up front (docs/plan.md D91, D255): a text area for its
 * standard input, a line for its command-line arguments, a radio group or, of many values, a list for each option,
 * and a field for each parameter, by its type, below the code. A region (D140, `regions.ts`): its chunk loads with
 * the playground's first drawing where the page has `inputs`, and it draws the selected output's once the `input` feature holds values
 * for it (D106). The values
 * live in the model (the snapshot's `input` key); typing writes them through the feature, and
 * every run of the output sends them. Where the variant that runs can pause a program for input, the
 * empty stdin field says the program will ask (D177); where it lacks that (D94, D97), a note under
 * the field says to type the input before Run. Parts `input`, `stdin`, `argv`, `option`, `param`,
 * `stdin-note`.
 */
import {
  type OutputDecl,
  type OutputParam,
  PARAM_TEXT,
  type ParamValue,
} from "../protocol/index.ts";
import type { Translator } from "../core/i18n.ts";
import type { InputApi } from "../core/features/input.ts";
import type { InputValues } from "../core/model/types.ts";
import { addDefaultSheet } from "../core/styles.ts";
import { h, set, setText } from "./dom.ts";
import css from "./input-fields.css?raw";
import type { InputFields, RegionView } from "./regions.ts";

let nextId = 0;

/**
 * From this many values on an option is a list that opens. Radios show every choice and take one press, but on a phone eight fill
 * more rows than a short program has lines.
 */
const LISTED = 8;

/** The field of a parameter: `show` writes its value there, unless the reader is about to type another. */
function paramField(
  param: OutputParam,
  id: string,
  set: (value: ParamValue) => void,
): { node: HTMLElement; title: Text; show(value: ParamValue): void } {
  const { type, minimum, maximum, maxLength } = param;
  const title = document.createTextNode("");
  const shared = { id, part: "param", "data-param": param.id };
  if (type === "boolean") {
    const box = h("input", { ...shared, type: "checkbox", onchange: () => set(box.checked) });
    const node = h("div", { class: "pg-field" }, h("label", { class: "pg-choice" }, box, title));
    return {
      node,
      title,
      show: (value) => {
        box.checked = value === true;
      },
    };
  }
  const label = h("label", { class: "pg-field-label", for: id }, title);
  const line = (input: HTMLInputElement) => h("div", { class: "pg-field" }, label, input);
  if (type === "string") {
    const input = h("input", {
      ...shared,
      class: "pg-field-text",
      type: "text",
      maxlength: maxLength ?? PARAM_TEXT.default,
      spellcheck: false,
      autocomplete: "off",
      oninput: () => set(input.value),
    });
    return {
      node: line(input),
      title,
      show: (value) => {
        if (input.value !== value) input.value = String(value);
      },
    };
  }
  let held: ParamValue = param.default;
  /** Whether the field says a number that the parameter takes; while the reader types it may not yet. */
  const right = () => input.value !== "" && input.validity.valid;
  const input = h("input", {
    ...shared,
    class: "pg-field-text",
    type: "number",
    step: type === "integer" ? 1 : "any",
    ...(minimum === undefined ? {} : { min: minimum }),
    ...(maximum === undefined ? {} : { max: maximum }),
    autocomplete: "off",
    oninput: () => {
      if (right()) set(input.valueAsNumber);
    },
    // The reader is done: the nearest number that it takes, or the one that holds.
    onchange: () => {
      if (right()) return;
      const typed = type === "integer" ? Math.round(input.valueAsNumber) : input.valueAsNumber;
      if (!Number.isNaN(typed))
        set(Math.min(Math.max(typed, minimum ?? -Infinity), maximum ?? Infinity));
      input.value = String(held);
    },
  });
  // As wide as its bounds, and three more for a fraction; without both, as a number that is seldom longer.
  const widest = Math.max(...[minimum, maximum].map((bound) => `${bound}`.length));
  const digits = widest + (type === "integer" ? 0 : 3);
  const bounded = minimum !== undefined && maximum !== undefined;
  input.style.setProperty("--_digits", `${bounded ? digits : 8}`);
  return {
    node: line(input),
    title,
    show: (value) => {
      held = value;
      if (input.valueAsNumber === value || (input.matches(":focus") && !right())) return;
      input.value = String(value);
    },
  };
}

/**
 * The fields of `decl`: `nodes` gives those the page asks for (`kinds`), the same ones at each call;
 * `set` gives the feature a field's value.
 */
function build(
  decl: OutputDecl,
  set: (next: Partial<InputValues>) => void,
): { nodes(kinds: readonly string[]): Node[]; update(shown: InputFields, t: Translator): void } {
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

  /** The field of each option, with the nodes of its titles, the values' in their order. */
  const groups = (decl.options ?? []).map((option) => {
    const id = `${uid}-${option.id}`;
    const choose = (value: string) => set({ options: { ...values?.options, [option.id]: value } });
    const outer = { class: "pg-field", part: "option", "data-option": option.id };
    if (option.values.length >= LISTED) {
      const name = h("label", { class: "pg-field-label", for: id });
      const titles = option.values.map((value) => h("option", { value: value.id }));
      const list = h(
        "select",
        { id, class: "pg-field-text pg-field-list", onchange: () => choose(list.value) },
        ...titles,
      );
      const show = (chosen: string | undefined) => {
        if (chosen !== undefined && list.value !== chosen) list.value = chosen;
      };
      return { option, name, titles, show, node: h("div", outer, name, list) };
    }
    const name = h("legend", { class: "pg-field-label" });
    const titles = option.values.map(() => document.createTextNode(""));
    const radios = option.values.map((value) => {
      const radio = h("input", {
        type: "radio",
        name: id,
        value: value.id,
        onchange: () => {
          if (radio.checked) choose(value.id);
        },
      });
      return radio;
    });
    const labels = radios.map((radio, i) =>
      h("label", { class: "pg-choice" }, radio, titles[i], " "),
    );
    const show = (chosen: string | undefined) => {
      for (const radio of radios) radio.checked = radio.value === chosen;
    };
    return {
      option,
      name,
      titles,
      show,
      node: h("fieldset", outer, name, h("div", undefined, ...labels)),
    };
  });

  const params = (decl.params ?? []).map((param) => ({
    id: param.id,
    ...paramField(param, `${uid}-param-${param.id}`, (value) =>
      set({ params: { [param.id]: value } }),
    ),
  }));

  const stdinField = field(stdinLabel, stdin, cannotPause);
  const argvField = field(argvLabel, argv);
  const shows = (kinds: readonly string[], kind: "stdin" | "argv") =>
    kinds.includes(kind) && decl.takes?.includes(kind) === true;
  const nodes = (kinds: readonly string[]): Node[] => [
    ...(shows(kinds, "stdin") ? [stdinField] : []),
    ...(shows(kinds, "argv") ? [argvField] : []),
    ...(kinds.includes("options") ? [...groups, ...params].map((field) => field.node) : []),
  ];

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
      setText(g.name, option?.title ?? "");
      g.option.values.forEach(({ id }, i) => {
        const title = g.titles[i];
        if (title) setText(title, option?.values.find((value) => value.id === id)?.title ?? "");
      });
      g.show(chosen);
    }
    for (const p of params) {
      const param = now.params?.find((one) => one.id === p.id);
      setText(p.title, param?.title ?? "");
      p.show(v.params[p.id] ?? param?.default ?? "");
    }
  }
  return { nodes, update };
}

/** The fields' layout; the rest of the look is the page's. */

/**
 * The selected output's fields: the group (`.pg-input`, part `input`) holds the fields the page
 * asked for and the output declares. They are made again when the output changes, and read the
 * model's values otherwise. When the page asks for other kinds, a field that stays is not moved: the
 * reader may be typing in it.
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
  let was: ({ id: string; kinds?: string } & ReturnType<typeof build>) | undefined;
  return {
    update(value) {
      if (!value) return;
      const { decl, values } = value;
      const kinds = values.kinds.join(" ");
      if (was?.id !== decl.id) {
        was = { id: decl.id, ...build(decl, (next) => input?.set(decl.id, next)) };
        container.replaceChildren();
      }
      if (was.kinds !== kinds) {
        was.kinds = kinds;
        const nodes = was.nodes(values.kinds);
        for (const child of [...container.childNodes]) if (!nodes.includes(child)) child.remove();
        // What stayed is in order already: only what comes is put in, before the next that stayed.
        let next = container.firstChild;
        for (const node of nodes)
          if (node === next) next = next.nextSibling;
          else container.insertBefore(node, next);
        if (nodes.length > 0) {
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
