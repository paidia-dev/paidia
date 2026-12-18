/**
 * The hidden lines of the `plain` and `none` rungs (docs/plan.md D152): what `CodeLines.hide()`
 * keeps, by offsets in the code, so that the lines follow an edit around them. The field and the
 * static code ask which lines are hidden now and what number the reader sees for a line; the
 * static code's `CodeLines` are made here of the lines a page hands to `attach()`.
 */
import { diffText, type TextChange } from "../changes.ts";
import type { CodeLines } from "../model/feature.ts";
import type { StaticLines } from "../model/types.ts";

/** A hidden run of lines: `from` is where its first line starts, `to` where its last ends (before the line break). */
interface Span {
  from: number;
  to: number;
}

/** Where each line of `text` starts. */
export function lineStarts(text: string): number[] {
  const starts = [0];
  for (let at = text.indexOf("\n"); at >= 0; at = text.indexOf("\n", at + 1)) starts.push(at + 1);
  return starts;
}

/**
 * Whether a change of `c.from` to `c.to` (in the text before it) reaches `span` or the line breaks
 * around it: a deletion of one of their characters (the break before is at `from - 1`, the one
 * after at `to`), an insertion inside the lines. The `notes` feature asks it too (D96).
 */
export const reaches = (c: Pick<TextChange, "from" | "to">, span: Span): boolean =>
  c.to > c.from ? c.from <= span.to && c.to >= span.from : c.from >= span.from && c.from <= span.to;

/** Where `at` is after `changes`, for a place no change reaches. */
function mapped(at: number, changes: readonly TextChange[]): number {
  let shift = 0;
  for (const c of changes) {
    if (c.from >= at) break;
    shift += c.insert.length - (c.to - c.from);
  }
  return at + shift;
}

export class HiddenLines {
  readonly #spans = new Set<Span>();

  get size(): number {
    return this.#spans.size;
  }

  /** Hides lines `from` to `to` of `text` (both included, clamped); the disposer shows them again. */
  add(text: string, from: number, to: number): () => boolean {
    const starts = lineStarts(text);
    const first = Math.max(0, Math.trunc(from));
    const last = Math.min(starts.length - 1, Math.trunc(to));
    if (!(first <= last)) return () => false;
    const end = starts[last + 1];
    const span = { from: starts[first] as number, to: end === undefined ? text.length : end - 1 };
    this.#spans.add(span);
    return () => this.#spans.delete(span);
  }

  /** Whether one of `changes` reaches a hidden line or the line breaks around it. */
  reached(changes: readonly TextChange[]): boolean {
    return [...this.#spans].some((s) => changes.some((c) => reaches(c, s)));
  }

  /** The lines follow `changes` (against the text before them); lines a change reaches are shown again. */
  map(changes: readonly TextChange[]): void {
    for (const span of [...this.#spans]) {
      if (changes.some((c) => reaches(c, span))) this.#spans.delete(span);
      else {
        span.from = mapped(span.from, changes);
        span.to = mapped(span.to, changes);
      }
    }
  }

  /** The numbers of the hidden lines of `text`. */
  lines(text: string): Set<number> {
    const hidden = new Set<number>();
    if (this.#spans.size === 0) return hidden;
    const starts = lineStarts(text);
    starts.forEach((start, line) => {
      for (const s of this.#spans) if (start >= s.from && start <= s.to) hidden.add(line);
    });
    return hidden;
  }
}

/** The number the reader sees for `line`: counted from 1 over the lines shown; none for a hidden one or one past the end. */
export function shownNumber(
  hidden: ReadonlySet<number>,
  count: number,
  line: number,
): number | undefined {
  if (!Number.isInteger(line) || line < 0 || line >= count || hidden.has(line)) return undefined;
  let n = 0;
  for (let i = 0; i <= line; i++) if (!hidden.has(i)) n++;
  return n;
}

/**
 * The `CodeLines` of the static code a page shows on `none` (D152), made of its `StaticLines` and
 * the code they draw: a hidden line's element gets `hidden`, again at each drawing; the hidden
 * lines follow the code's changes.
 */
export function staticCodeLines(
  shown: StaticLines,
  code: () => string,
): CodeLines & { destroy(): void } {
  const hidden = new HiddenLines();
  const listeners = new Set<() => void>();
  let text = code();
  /** The hidden lines follow the code as it is now. */
  const sync = (): string => {
    const now = code();
    if (now !== text) hidden.map(diffText(text, now));
    text = now;
    return now;
  };
  const apply = () => {
    const off = hidden.lines(sync());
    for (const [line, element] of shown.elements().entries()) element.hidden = off.has(line);
  };
  const stop = shown.onDraw(() => {
    apply();
    for (const listener of [...listeners]) listener();
  });
  return {
    elements: () => shown.elements(),
    hide: (from, to) => {
      const show = hidden.add(sync(), from, to);
      apply();
      return () => {
        if (show()) apply();
      };
    },
    number: (line) => {
      const now = sync();
      return shownNumber(hidden.lines(now), lineStarts(now).length, line);
    },
    onChange: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    // The static code is read as it is drawn: what a part draws on it is read with it.
    describe: () => () => {},
    destroy: () => {
      stop();
      listeners.clear();
    },
  };
}
