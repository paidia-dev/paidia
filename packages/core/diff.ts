// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * A line diff (docs/plan.md D90): Myers' O(ND) shortest edit script over the lines of two texts,
 * no dependency. The common start and end are cut off first, so a small change in a long output
 * costs the change; past `limit` edits the middle is shown as wholly replaced, which keeps the
 * work and the memory bounded on any input.
 */

export type DiffKind = "same" | "ins" | "del";

/** One line of the result: `a` is its line number in the first text, `b` in the second (from 1). */
export interface DiffLine {
  kind: DiffKind;
  text: string;
  a?: number;
  b?: number;
}

export interface LineDiff {
  readonly lines: readonly DiffLine[];
  readonly inserted: number;
  readonly deleted: number;
}

/** The most edits Myers' search follows before the middle is taken as replaced. */
export const DIFF_LIMIT = 1500;

/** The edit script of `a` into `b`, or undefined when it needs more than `limit` edits. */
function search(a: readonly string[], b: readonly string[], limit: number): DiffKind[] | undefined {
  const n = a.length;
  const m = b.length;
  const max = Math.min(n + m, limit);
  const off = max + 1;
  const v = new Int32Array(2 * max + 3);
  // `trace[d]` holds the furthest x of each diagonal before step d, for the diagonals -d-1 … d+1.
  const trace: Int32Array[] = [];
  let found = -1;
  for (let d = 0; d <= max && found < 0; d++) {
    trace.push(v.slice(off - d - 1, off + d + 2));
    for (let k = -d; k <= d; k += 2) {
      const down = k === -d || (k !== d && (v[off + k - 1] as number) < (v[off + k + 1] as number));
      let x = down ? (v[off + k + 1] as number) : (v[off + k - 1] as number) + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) {
        x++;
        y++;
      }
      v[off + k] = x;
      if (x >= n && y >= m) {
        found = d;
        break;
      }
    }
  }
  if (found < 0) return undefined;
  // Back from the end: each step is a run of kept lines, then one insertion or deletion.
  const script: DiffKind[] = [];
  let x = n;
  let y = m;
  for (let d = found; d >= 0; d--) {
    const t = trace[d] as Int32Array;
    const at = (k: number) => t[k + d + 1] as number;
    const k = x - y;
    const down = k === -d || (k !== d && at(k - 1) < at(k + 1));
    const px = d === 0 ? 0 : down ? at(k + 1) : at(k - 1);
    const py = d === 0 ? 0 : px - (down ? k + 1 : k - 1);
    while (x > (d === 0 ? 0 : px + (down ? 0 : 1)) && y > (d === 0 ? 0 : py + (down ? 1 : 0))) {
      script.push("same");
      x--;
      y--;
    }
    if (d === 0) break;
    script.push(down ? "ins" : "del");
    x = px;
    y = py;
  }
  return script.reverse();
}

/** The lines of `a` and `b` as one script: kept lines, deletions and insertions, deletions first in a run. */
export function diffLines(
  a: readonly string[],
  b: readonly string[],
  limit = DIFF_LIMIT,
): LineDiff {
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (
    tail < a.length - head &&
    tail < b.length - head &&
    a[a.length - 1 - tail] === b[b.length - 1 - tail]
  )
    tail++;
  const midA = a.slice(head, a.length - tail);
  const midB = b.slice(head, b.length - tail);
  const script = search(midA, midB, limit) ?? [
    ...midA.map((): DiffKind => "del"),
    ...midB.map((): DiffKind => "ins"),
  ];
  const lines: DiffLine[] = [];
  let i = 0;
  let j = 0;
  let inserted = 0;
  let deleted = 0;
  for (; i < head; i++, j++) lines.push({ kind: "same", text: a[i] as string, a: i + 1, b: j + 1 });
  // Deletions before insertions inside a run of changes, as a unified diff shows them.
  const pending: DiffLine[] = [];
  const flush = () => {
    lines.push(
      ...pending.filter((l) => l.kind === "del"),
      ...pending.filter((l) => l.kind === "ins"),
    );
    pending.length = 0;
  };
  for (const kind of script) {
    if (kind === "same") {
      flush();
      lines.push({ kind, text: a[i] as string, a: i + 1, b: j + 1 });
      i++;
      j++;
    } else if (kind === "del") {
      pending.push({ kind, text: a[i] as string, a: ++i });
      deleted++;
    } else {
      pending.push({ kind, text: b[j] as string, b: ++j });
      inserted++;
    }
  }
  flush();
  for (let r = 0; r < tail; r++, i++, j++)
    lines.push({ kind: "same", text: a[i] as string, a: i + 1, b: j + 1 });
  return { lines, inserted, deleted };
}

/** The diff of two texts, by lines (a final line feed is not a line). */
export function diffText(a: string, b: string, limit?: number): LineDiff {
  const split = (text: string) => {
    const lines = text.split("\n");
    if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
    return lines;
  };
  return diffLines(split(a), split(b), limit);
}
