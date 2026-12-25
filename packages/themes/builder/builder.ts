/**
 * The theme builder page (docs/plan.md D83): pick a preset, edit its ground, text colour and
 * hues for light and dark, the radius and the code font, see a playground's parts under it,
 * read the contrast of every text colour, and copy the CSS (the same `themeCss` that
 * `paidia theme` writes). Static: no engine, no network, no `style` attribute; the
 * preview takes the theme through one constructed style sheet.
 */
import { colour, editorGrounds, hex, ratio } from "../../core/contrast.ts";
import { HUES } from "../../core/tokens.ts";
import { ALL } from "../../core/tokens-all.ts";
import { type Hues, PRESETS, type Preset, type Scheme } from "../presets.ts";
import { presetValues, resolveAll, themeCss } from "../theme.ts";
import { refusal } from "../values.ts";

const TEXT =
  /^(muted|gutter|error|warning|ok|info|accent|token-(?!variable|punctuation).*|ansi-\d+|red|orange|yellow|green|cyan|blue|purple)$/;
const EDITOR = /^(muted|gutter|token-.*)$/;
const HUE_NAMES = HUES.map((h) => h.name);

const must = <T extends Element>(selector: string): T => {
  const el = document.querySelector<T>(selector);
  if (!el) throw new Error(`no ${selector}`);
  return el;
};

/** A preset with both schemes: `native` becomes its own colours, as grounds for editing. */
function editable(base: Preset): Preset {
  const copy = (s: Scheme): Scheme => ({ ...s, hues: [...s.hues] as Hues });
  if (base.light && base.dark) return { ...base, light: copy(base.light), dark: copy(base.dark) };
  const hues = (dark: boolean) =>
    HUES.map((h) => (dark ? (h.dark ?? h.light) : h.light)) as unknown as Hues;
  return {
    ...base,
    light: { bg: "#ffffff", fg: "#111111", hues: hues(false) },
    dark: { bg: "#121212", fg: "#eeeeee", hues: hues(true) },
  };
}

let preset: Preset = editable(PRESETS[6] as Preset);
let scheme: "light" | "dark" = "light";

const sheet = new CSSStyleSheet();
document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];

const controls = must<HTMLElement>("#controls");
const css = must<HTMLTextAreaElement>("#css");
const report = must<HTMLElement>("#report");
const preview = must<HTMLElement>("#preview");
const errors = must<HTMLElement>("#errors");

/** Rows of colour inputs: one per editable colour, light and dark. */
const inputs = new Map<string, HTMLInputElement>();

function colourRow(label: string, set: (s: Scheme, v: string) => void) {
  const row = document.createElement("div");
  row.className = "row";
  const name = document.createElement("span");
  name.textContent = label;
  row.append(name);
  for (const which of ["light", "dark"] as const) {
    const input = document.createElement("input");
    input.type = "color";
    input.ariaLabel = `${label}, ${which}`;
    input.addEventListener("input", () => {
      set(preset[which] as Scheme, input.value);
      update();
    });
    inputs.set(`${label}/${which}`, input);
    row.append(input);
  }
  controls.append(row);
}

function textRow(label: string, token: string, get: () => string, set: (v: string) => void) {
  const row = document.createElement("label");
  row.className = "row";
  const name = document.createElement("span");
  name.textContent = label;
  const input = document.createElement("input");
  input.type = "text";
  input.name = token;
  input.value = get();
  input.addEventListener("input", () => {
    const why = refusal(token, input.value);
    errors.textContent = why ?? "";
    input.setAttribute("aria-invalid", String(why !== undefined));
    if (why) return;
    set(input.value);
    update();
  });
  inputs.set(token, input);
  row.append(name, input);
  controls.append(row);
}

function build() {
  controls.replaceChildren();
  inputs.clear();
  colourRow("ground", (s, v) => {
    s.bg = v;
  });
  colourRow("text", (s, v) => {
    s.fg = v;
  });
  for (const [i, hue] of HUE_NAMES.entries())
    colourRow(hue, (s, v) => {
      s.hues[i] = v;
    });
  textRow(
    "radius",
    "radius",
    () => preset.radius,
    (v) => {
      preset.radius = v;
    },
  );
  textRow(
    "code font",
    "font-mono",
    () => preset.fontMono ?? "",
    (v) => {
      if (v.trim() === "") delete preset.fontMono;
      else preset.fontMono = v;
    },
  );
  sync();
}

/** The colour inputs show the preset's own (unadjusted) colours. */
function sync() {
  const read: Record<string, (s: Scheme) => string> = {
    ground: (s) => s.bg,
    text: (s) => s.fg,
    ...Object.fromEntries(HUE_NAMES.map((h, i) => [h, (s: Scheme) => s.hues[i] as string])),
  };
  for (const [key, input] of inputs) {
    const [label, which] = key.split("/") as [string, "light" | "dark"];
    const get = read[label];
    if (get && which) input.value = get(preset[which] as Scheme);
  }
}

function update() {
  const values = presetValues(preset);
  const text = themeCss(values);
  sheet.replaceSync(text);
  css.value = text;
  preview.dataset["scheme"] = scheme;
  // Contrast of every text colour on the editor's grounds, in both schemes.
  const lines: string[] = [];
  for (const which of ["light", "dark"] as const) {
    const all = resolveAll(values, which);
    const fg = hex(all["fg"] as string);
    const hues = HUE_NAMES.map((name) => hex(all[name] as string));
    const grounds = editorGrounds(hex(all["bg"] as string), fg, hues);
    const rows: { name: string; r: number }[] = [];
    for (const t of ALL) {
      if (!TEXT.test(t.name)) continue;
      for (const g of EDITOR.test(t.name) ? grounds : [grounds[0]]) {
        const c = colour(all[t.name] as string, fg, g);
        if (c) rows.push({ name: t.name, r: ratio(c, g) });
      }
    }
    rows.sort((a, b) => a.r - b.r);
    const worst = rows[0];
    const low = rows.filter((x) => x.r < preset.target).length;
    lines.push(
      `${which}: ${rows.length} colours, lowest ${worst ? `${worst.name} ${worst.r.toFixed(2)}` : "none"}:1, ${
        low === 0 ? `all reach ${preset.target}:1` : `${low} below ${preset.target}:1`
      }`,
    );
  }
  report.textContent = lines.join("\n");
}

/** The preview: a playground's parts as the stylesheet draws them, with fixture content. */
function fill() {
  const el = (tag: string, cls: string, text?: string) => {
    const e = document.createElement(tag);
    e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const span = (cls: string, text: string) => el("span", cls, text);
  const pg = preview;
  const toolbar = el("div", "pg-toolbar");
  const run = el("button", "pg-button pg-run", "Run");
  run.setAttribute("type", "button");
  toolbar.append(el("span", "pg-language", "lambda"), run);
  const code = el("pre", "pg-code pg-static");
  const body = el("code", "");
  // The checked code of a language that checks in steps (D95): the tokens on its tint.
  const checked = el("span", "pg-checked");
  checked.append(
    span("pg-t-keyword", "let "),
    span("pg-t-function", "apply"),
    span("pg-t-punctuation", " = "),
    span("pg-t-keyword", "fun "),
    span("pg-t-parameter", "f"),
    span("pg-t-punctuation", " -> "),
    span("pg-t-type", "Int"),
    span("pg-t-punctuation", " "),
    span("pg-t-string", '"text"'),
    span("pg-t-punctuation", " "),
    span("pg-t-constant", "42\n"),
  );
  body.append(
    span("pg-t-comment", "-- a fixture, not a language\n"),
    checked,
    span("pg-t-inserted", "+ added\n"),
    span("pg-t-deleted", "- removed\n"),
    span("pg-t-changed", "~ changed"),
  );
  code.append(body);
  const items = el("div", "pg-output");
  const out = el("div", "pg-item", "plain output\n");
  const ansi = el("div", "pg-item");
  for (let i = 1; i <= 6; i++) ansi.append(span(`pg-ansi-fg-${i}`, `ansi ${i} `));
  for (let i = 9; i <= 14; i++) ansi.append(span(`pg-ansi-fg-${i}`, `bright ${i} `));
  const err = el("div", "pg-item pg-stderr", "an error on stderr");
  const table = el("table", "pg-item pg-item-table");
  const head = el("tr", "");
  for (const h of ["name", "value"]) head.append(el("th", "", h));
  const row = el("tr", "");
  for (const h of ["x", "1"]) row.append(el("td", "", h));
  table.append(head, row);
  const diagnostics = el("ul", "pg-item pg-item-diagnostics");
  diagnostics.append(
    el("li", "pg-severity-error", "error: unbound name"),
    el("li", "pg-severity-warning", "warning: unused"),
  );
  const verdicts = el("ul", "pg-item pg-item-verdicts");
  verdicts.append(
    el("li", "pg-ok", "passed"),
    el("li", "pg-fail", "failed"),
    el("li", "pg-skip", "skipped"),
  );
  items.append(out, ansi, err, table, diagnostics, verdicts);
  pg.replaceChildren(toolbar, code, items);
}

/** A row of buttons, one pressed. (Not a `select`: WebKit reports it against a strict style policy.) */
function choices(selector: string, names: string[], current: string, pick: (name: string) => void) {
  const group = must<HTMLElement>(selector);
  for (const name of names) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = name;
    button.dataset["name"] = name;
    button.setAttribute("aria-pressed", String(name === current));
    button.addEventListener("click", () => {
      for (const b of group.querySelectorAll("button"))
        b.setAttribute("aria-pressed", String(b === button));
      pick(name);
    });
    group.append(button);
  }
}
choices(
  "#preset",
  PRESETS.map((p) => p.name),
  preset.name,
  (name) => {
    const chosen = PRESETS.find((p) => p.name === name);
    if (!chosen) return;
    preset = editable(chosen);
    errors.textContent = "";
    build();
    update();
  },
);
choices("#scheme", ["light", "dark"], scheme, (name) => {
  scheme = name === "dark" ? "dark" : "light";
  update();
});
must<HTMLButtonElement>("#copy").addEventListener("click", () => {
  navigator.clipboard?.writeText(css.value).catch(() => css.select());
});

fill();
build();
update();
document.documentElement.dataset["ready"] = "";
