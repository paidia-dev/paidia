// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * A pane that compares two outputs (docs/plan.md D90): `<paidia-output output="a" compare="b">`
 * draws the line diff of `b` into `a` (an output's id, or `pinned`: the result a reader pinned
 * from `a`), unified or side by side (`layout`). Insertions and deletions carry their sign and
 * the `ins` and `del` tokens, never colour alone. Parts of an output (`run.stdout`, D174) compare
 * their own items, with the same parts of the pinned result or with what `compare` names. A module
 * of its own, loaded with the first such pane; a page that compares nothing never fetches it, nor
 * the line diff (`core/diff.ts`).
 */
import type { LineDiff } from "../core/diff.ts";
import type { OutputSnapshot } from "../data/snapshot.ts";
import type { Item } from "../protocol/index.ts";
import { h, set, setText } from "./dom.ts";
import { useMarksSheet } from "./marks-sheet.ts";
import { type Pane, type PaneOptions, startRegions } from "./pane.ts";

export type CompareLayout = "unified" | "split";

/** One side: an output, or parts of it (D174). */
export interface Side {
  readonly output: string;
  /** Of its items, those compared; without it, all. */
  items?(all: readonly Item[]): readonly Item[];
}

export interface CompareOptions extends Pick<PaneOptions, "pg" | "translator" | "asks" | "chrome"> {
  shown: Side;
  /** What it is compared with: another output, or the same of the pinned result. */
  against: Side | "pinned";
  /** What the page named the two: the heads of the columns. */
  names: string;
  compare: string;
  layout: CompareLayout;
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

/** Gives a snapshot with the items of one side alone: the same object for the same snapshot. */
function cutter({ items }: Side) {
  const cuts = new WeakMap<OutputSnapshot, OutputSnapshot>();
  return (whole: OutputSnapshot): OutputSnapshot => {
    if (!items) return whole;
    const cut = cuts.get(whole) ?? { ...whole, items: [...items(whole.items)] };
    cuts.set(whole, cut);
    return cut;
  };
}

export function createCompare(options: CompareOptions): Pane {
  useMarksSheet();
  const { pg, shown, compare, against } = options;
  const { output } = shown;
  const base = against === "pinned" ? shown : against;
  const [cutNow, cutBase] = [cutter(shown), cutter(base)];
  const releases = [output, ...(against === "pinned" ? [] : [base.output])].map((id) =>
    pg.shown(id),
  );
  let destroyed = false;
  /** What the drawn diff was made from: the two snapshots, by identity. */
  let drawnFor: [OutputSnapshot, OutputSnapshot, CompareLayout] | undefined;
  let asked = 0;

  const status = h("p", { class: "pg-status", part: "status" });
  const body = h("div", { class: "pg-item pg-compare", part: "item-compare" });
  const root = h("div", {
    part: "output",
    role: "group",
    "data-output": output,
    "data-compare": compare,
    "aria-live": "polite",
  });

  const latest = (id: string) => pg.snapshot.outputs[id] ?? pg.output(id);
  /** The two outputs' snapshots, whole. */
  const sides = (): [OutputSnapshot | undefined, OutputSnapshot | undefined] => [
    latest(output),
    against === "pinned" ? pg.snapshot.pinned[output] : latest(base.output),
  ];

  function draw(diff: LineDiff): void {
    const t = options.translator();
    const names: [string, string] = [
      against === "pinned" ? t("comparePinned") : compare,
      options.names,
    ];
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
    regions.draw();
    set(root, "class", `pg-output pg-compare-pane${options.chrome === "none" ? " pg-bare" : ""}`);
    const [wholeNow, wholeBase] = sides();
    const ready = (s: OutputSnapshot | undefined) =>
      !!s && (s.items.length > 0 || s.status === "ok");
    if (!wholeNow || !wholeBase || !ready(wholeNow) || !ready(wholeBase)) {
      drawnFor = undefined;
      asked++;
      body.replaceChildren();
      setText(status, t("compareWaiting"));
      status.hidden = false;
      return;
    }
    const now = cutNow(wholeNow);
    const old = cutBase(wholeBase);
    if (drawnFor && drawnFor[0] === now && drawnFor[1] === old && drawnFor[2] === options.layout)
      return;
    drawnFor = [now, old, options.layout];
    const mine = ++asked;
    void pg
      .feature("diff")
      .then((api) => api.diff(old, now))
      .then(
        (diff) => {
          if (!destroyed && mine === asked) draw(diff);
        },
        () => {},
      );
  }

  root.append(status, body);
  const regions = startRegions(root, options);
  update();
  return {
    root,
    nodes: [root],
    // It says itself that there is nothing to compare, or no difference.
    empty: false,
    update,
    destroy() {
      destroyed = true;
      for (const release of releases) release();
      regions.destroy();
    },
  };
}
