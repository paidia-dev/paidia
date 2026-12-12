// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * A pane that compares two outputs (docs/plan.md D90): `<paidia-output output="a" compare="b">`
 * draws the line diff of `b` into `a` (an output's id, or `pinned`: the result a reader pinned
 * from `a`), unified or side by side (`layout`). Insertions and deletions carry their sign and
 * the `ins` and `del` tokens, never colour alone. A module of its own, loaded with the first
 * such pane; a page that compares nothing never fetches it, nor the line diff (`core/diff.ts`).
 */
import type { LineDiff } from "../core/diff.ts";
import type { Playground } from "../core/facade.ts";
import type { Translator } from "../core/i18n.ts";
import type { OutputSnapshot } from "../data/snapshot.ts";
import { h, set, setText } from "./dom.ts";
import { useMarksSheet } from "./marks-sheet.ts";
import type { Pane } from "./pane.ts";

export type CompareLayout = "unified" | "split";

export interface CompareOptions {
  pg: Playground;
  output: string;
  /** An output's id, or `pinned`. */
  compare: string;
  layout: CompareLayout;
  translator(): Translator;
  chrome?: "full" | "none";
}

const SIGN = { same: " ", ins: "+", del: "-" } as const;
const TAG = { same: "span", ins: "ins", del: "del" } as const;

/** One cell of a row: a line of text with its sign, or nothing. */
function cell(line: LineDiffLine | undefined, className: string) {
  if (!line) return h("div", { class: `pg-diff-line ${className} pg-diff-empty` });
  return h(
    "div",
    { class: `pg-diff-line pg-diff-${line.kind} ${className}` },
    h("span", { class: "pg-diff-sign", "aria-hidden": "true" }, SIGN[line.kind]),
    h(TAG[line.kind], undefined, line.text === "" ? "​" : line.text),
  );
}
type LineDiffLine = LineDiff["lines"][number];

/** Rows of two columns: kept lines on both sides, a run of changes with deletions left and insertions right. */
function splitRows(
  lines: LineDiff["lines"],
): [LineDiffLine | undefined, LineDiffLine | undefined][] {
  const rows: [LineDiffLine | undefined, LineDiffLine | undefined][] = [];
  let del: LineDiffLine[] = [];
  let ins: LineDiffLine[] = [];
  const flush = () => {
    for (let i = 0; i < Math.max(del.length, ins.length); i++) rows.push([del[i], ins[i]]);
    del = [];
    ins = [];
  };
  for (const line of lines) {
    if (line.kind === "del") del.push(line);
    else if (line.kind === "ins") ins.push(line);
    else {
      flush();
      rows.push([line, line]);
    }
  }
  flush();
  return rows;
}

export function createCompare(options: CompareOptions): Pane {
  useMarksSheet();
  const { pg, output, compare } = options;
  const releases = [pg.follow(output), ...(compare === "pinned" ? [] : [pg.follow(compare)])];
  let destroyed = false;
  /** What the drawn diff was made from: the two snapshots, by identity. */
  let drawnFor: [OutputSnapshot, OutputSnapshot, CompareLayout] | undefined;
  let asked = 0;

  const status = h("p", { class: "pg-status", part: "status" });
  const body = h("div", { class: "pg-item pg-compare", part: "item-compare" });
  const root = h("div", {
    part: "output",
    "data-output": output,
    "data-compare": compare,
    "aria-live": "polite",
  });

  const sides = (): [OutputSnapshot | undefined, OutputSnapshot | undefined] => [
    pg.snapshot.outputs[output] ?? pg.output(output),
    compare === "pinned"
      ? pg.snapshot.pinned[output]
      : (pg.snapshot.outputs[compare] ?? pg.output(compare)),
  ];

  function draw(diff: LineDiff): void {
    const t = options.translator();
    const names: [string, string] = [compare === "pinned" ? t("comparePinned") : compare, output];
    set(body, "data-layout", options.layout);
    if (options.layout === "split") {
      body.replaceChildren(
        h(
          "div",
          { class: "pg-diff-row pg-diff-head" },
          h("div", { class: "pg-diff-name" }, names[0]),
          h("div", { class: "pg-diff-name" }, names[1]),
        ),
        ...splitRows(diff.lines).map(([a, b]) =>
          h("div", { class: "pg-diff-row" }, cell(a, "pg-diff-old"), cell(b, "pg-diff-new")),
        ),
      );
    } else
      body.replaceChildren(
        ...diff.lines.map((line) => h("div", { class: "pg-diff-row" }, cell(line, "pg-diff-one"))),
      );
    const same = diff.inserted === 0 && diff.deleted === 0;
    setText(status, same ? t("compareNone") : "");
    status.hidden = !same;
  }

  function update(): void {
    if (destroyed) return;
    const t = options.translator();
    set(root, "class", `pg-output pg-compare-pane${options.chrome === "none" ? " pg-bare" : ""}`);
    const [now, base] = sides();
    const ready = (s: OutputSnapshot | undefined) =>
      !!s && (s.items.length > 0 || s.status === "ok");
    if (!now || !base || !ready(now) || !ready(base)) {
      drawnFor = undefined;
      asked++;
      body.replaceChildren();
      setText(status, t("compareWaiting"));
      status.hidden = false;
      return;
    }
    if (drawnFor && drawnFor[0] === now && drawnFor[1] === base && drawnFor[2] === options.layout)
      return;
    drawnFor = [now, base, options.layout];
    const mine = ++asked;
    void pg
      .feature("diff")
      .then((api) => api.diff(base, now))
      .then(
        (diff) => {
          if (!destroyed && mine === asked) draw(diff);
        },
        () => {},
      );
  }

  root.append(status, body);
  update();
  return {
    root,
    nodes: [root],
    update,
    destroy() {
      destroyed = true;
      for (const release of releases) release();
    },
  };
}
