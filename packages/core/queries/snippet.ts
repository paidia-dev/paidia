/**
 * An LSP snippet, read into its text and the places where the reader goes on (docs/plan.md D207): the
 * grammar of LSP 3.17 ("Snippet Syntax", under `textDocument/completion`), which 3.18 leaves as it is.
 * A package's server is untrusted: a snippet is read in one pass, its places and what its defaults
 * add are bounded, and the expression of a transform is never run. No DOM, no CodeMirror.
 */

/** A piece of the text: its offsets, and where it starts and ends among all starts and ends of pieces. */
export interface Span {
  readonly from: number;
  readonly to: number;
  /** Tells a piece inside another from one beside it, which the offsets of empty ones cannot. */
  readonly open: number;
  readonly close: number;
}

/** A place where the reader goes on. */
export interface Place {
  /** Its pieces, which hold one text: the first is where the cursor goes, the others repeat it. */
  readonly spans: readonly [Span, ...Span[]];
  /** The texts the server lets the reader choose from. */
  readonly choices?: readonly string[];
}

export interface Snippet {
  /** What goes in, with each place's default. */
  text: string;
  /**
   * The places in the order the reader visits them; the cursor ends at the last. None if that is the
   * end of the text and there is no other.
   */
  places: readonly Place[];
  /** The first place or default that never closes, as it is written: it stays in the text. */
  unclosed?: string;
}

/** The most places of a snippet, a repeated one counted each time. */
export const MAX_PLACES = 100;
/** The most characters that the defaults of repeated places may add to a snippet. */
export const MAX_REPEATED = 10_000;

/** The variables LSP defines. This host sets none of them. */
const VARIABLES: ReadonlySet<string> = new Set([
  "TM_SELECTED_TEXT",
  "TM_CURRENT_LINE",
  "TM_CURRENT_WORD",
  "TM_LINE_INDEX",
  "TM_LINE_NUMBER",
  "TM_FILENAME",
  "TM_FILENAME_BASE",
  "TM_DIRECTORY",
  "TM_FILEPATH",
]);

/**
 * What is not plain text in a snippet. In order: an escaped character, a choice, a variable with a
 * transform, the start of a placeholder or of a variable's default, a tab stop, a variable, and the
 * end of what was started. No part can match the same text in two ways, so a long snippet is read
 * in one pass.
 */
const SNIPPET = new RegExp(
  [
    String.raw`\\(?<escaped>[$}\\])`,
    String.raw`\$\{(?<chosen>\d+)\|(?<choices>(?:\\.|[^\\,|])*(?:,(?:\\.|[^\\,|])*)*)\|\}`,
    String.raw`\$\{[A-Z_a-z]\w*/(?:\\.|[^\\/])*/(?:\\.|\$\{\d+:/\w+\}|[^\\/])*/\w*\}`,
    String.raw`(?<start>\$\{(?<started>\d+|[A-Z_a-z]\w*):)`,
    String.raw`\$(?:(?<stop>\d+)|\{(?<stopped>\d+)\})`,
    String.raw`\$(?:(?<bare>[A-Z_a-z]\w*)|\{(?<braced>[A-Z_a-z]\w*)\})`,
    String.raw`(?<end>\})`,
  ].join("|"),
  "gs",
);

/** How text goes in at a place of the document. */
export type Lines = (text: string) => string;

/** As it is, with `\n` for each line break. */
export const asIs: Lines = (text) => text.replace(/\r\n?/g, "\n");

/**
 * With the further lines indented as the line it goes into (LSP's `adjustIndentation`): `base` is what
 * that line starts with, and each tab at the start of a further line is an indent `unit`.
 */
export const indented =
  (base: string, unit: string): Lines =>
  (text) =>
    text.replace(/(?:\r\n?|\n)(\t*)/g, (_, tabs: string) => `\n${base}${unit.repeat(tabs.length)}`);

/** A place as it is read: its parts of the text, from `first` up to `last`. */
interface Read {
  readonly key: string;
  readonly open: number;
  close: number;
  readonly first: number;
  last: number;
  readonly choices?: readonly string[];
}

/** What was started and has not ended. */
interface Started {
  /** Its place in the parts, and how it was written. */
  readonly part: number;
  readonly written: string;
  /** None for the default of a variable LSP defines, and for a place inside one of its own number. */
  readonly place: Read | undefined;
  /** How many places were read before it. */
  readonly before: number;
}

/** The texts of a choice, from what is between its bars. */
function choicesIn(written: string): string[] {
  const texts: string[] = [];
  for (const [, text = "", comma] of written.matchAll(/((?:\\.|[^\\,])*)(,|$)/gs)) {
    texts.push(text.replace(/\\([$}\\,|])/g, "$1"));
    if (comma === "") break;
  }
  return texts;
}

/** `0` is last; the others go by number, then the unknown variables as they come. */
function rank(key: string): number {
  if (key === "0") return Number.POSITIVE_INFINITY;
  return /^\d/.test(key) ? Number(key) : Number.MAX_VALUE;
}
const byRank = ([a]: readonly [string, unknown], [b]: readonly [string, unknown]) =>
  rank(a) === rank(b) ? 0 : rank(a) - rank(b);

/**
 * Reads a snippet; `lines` says how its text goes in. A placeholder is its text, also one inside
 * another, a choice its first text, a tab stop nothing. A place whose number comes twice holds its
 * first default each time. A variable is its default; with none, one that LSP defines is empty, as it is
 * not set, and an unknown one is a place with its name. (LSP does not say which comes first for an
 * unknown one with a default; VS Code inserts the default.) A transform inserts nothing: its expression
 * is the server's, and an untrusted one can run forever even on the empty text it would get. What the
 * grammar does not have stays as it is written. With no `$0` the cursor ends at the end of the text, as
 * LSP says. A snippet over a bound is its text alone.
 */
export function readSnippet(snippet: string, lines: Lines = asIs): Snippet {
  return read(snippet, lines, MAX_PLACES) ?? (read(snippet, lines, 0) as Snippet);
}

/** Reads a snippet with at most `most` places, none for 0; undefined if it is over a bound. */
function read(snippet: string, lines: Lines, most: number): Snippet | undefined {
  const parts: string[] = [];
  const started: Started[] = [];
  const places: Read[] = [];
  /** The place that gives each number its text: the first with a default. */
  const leads = new Map<string, Read>();
  /** The numbers of the places being read. */
  const inside = new Set<string>();
  let order = 0;
  let at = 0;

  /** A place that starts here; none inside one of the same number, whose text it is a part of. */
  const place = (name: string, choices?: readonly string[]): Read | undefined => {
    const key = /^\d/.test(name) ? String(Number(name)) : name;
    if (most === 0 || places.length > most || inside.has(key)) return undefined;
    const made: Read = {
      key,
      open: order++,
      close: -1,
      first: parts.length,
      last: parts.length,
      ...(choices ? { choices } : {}),
    };
    places.push(made);
    return made;
  };
  const close = (made: Read | undefined) => {
    if (!made) return;
    made.close = order++;
    made.last = parts.length;
  };
  /** A place that has its text: it gives it to the others, or takes theirs if one had it before. */
  const filled = (made: Read | undefined, before: number) => {
    if (!made) return;
    if (!leads.has(made.key)) {
      leads.set(made.key, made);
      return;
    }
    // Its own default goes, with the places in it.
    for (const gone of places.splice(before + 1))
      if (leads.get(gone.key) === gone) leads.delete(gone.key);
    parts.length = made.first;
    parts.push("");
    made.last = parts.length;
  };

  for (const found of snippet.matchAll(SNIPPET)) {
    const g = found.groups ?? {};
    parts.push(lines(snippet.slice(at, found.index)));
    at = found.index + found[0].length;
    if (places.length > most) return undefined;
    const name = g["bare"] ?? g["braced"];
    const stop = g["stop"] ?? g["stopped"];
    if (g["escaped"] !== undefined) parts.push(g["escaped"]);
    else if (g["choices"] !== undefined) {
      const texts = choicesIn(g["choices"]);
      const before = places.length;
      const made = place(g["chosen"] as string, texts);
      parts.push(texts[0] ?? "");
      close(made);
      filled(made, before);
    } else if (g["start"] !== undefined) {
      const of = g["started"] as string;
      const before = places.length;
      const made = VARIABLES.has(of) ? undefined : place(of);
      if (made) inside.add(made.key);
      started.push({ part: parts.length, written: g["start"], place: made, before });
      parts.push("");
    } else if (stop !== undefined) {
      const made = place(stop);
      parts.push("");
      close(made);
    } else if (name !== undefined) {
      const known = VARIABLES.has(name);
      const before = places.length;
      const made = known ? undefined : place(name);
      parts.push(known ? "" : name);
      close(made);
      filled(made, before);
    } else if (g["end"] !== undefined) {
      const ended = started.pop();
      if (!ended) parts.push("}");
      else if (ended.place) {
        inside.delete(ended.place.key);
        close(ended.place);
        filled(ended.place, ended.before);
      }
    }
  }
  if (places.length > most) return undefined;
  parts.push(lines(snippet.slice(at)));
  for (const { part, written } of started) parts[part] = written;
  const unclosed = started[0] ? { unclosed: started[0].written } : {};

  const byKey = new Map<string, Read[]>();
  for (const p of places) if (p.close >= 0) byKey.set(p.key, [...(byKey.get(p.key) ?? []), p]);
  /** The parts that repeat another place's text, and whose. */
  const repeats = new Map<number, Read>();
  for (const [key, all] of byKey) {
    const lead = leads.get(key) ?? (all[0] as Read);
    const others = all.filter((p) => p !== lead);
    byKey.set(key, [lead, ...others]);
    for (const p of others) repeats.set(p.first, p);
  }
  /** The texts of the places, those they repeat in them. */
  const texts = new Map<string, string>();
  /** The parts whose text is being made. */
  const making: number[] = [];
  let repeated = 0;
  const repeat = (part: number) => {
    const p = repeats.get(part);
    if (!p || repeated > MAX_REPEATED) return;
    repeats.delete(part);
    making.push(part);
    const all = byKey.get(p.key) as Read[];
    const { first, last } = all[0] as Read;
    if (making.some((i) => first <= i && i < last)) {
      // It would hold itself: it is no place.
      byKey.set(
        p.key,
        all.filter((other) => other !== p),
      );
    } else {
      if (!texts.has(p.key)) {
        for (let i = first; i < last; i++) repeat(i);
        texts.set(p.key, parts.slice(first, last).join(""));
      }
      const text = texts.get(p.key) as string;
      repeated += text.length;
      parts[part] = text;
    }
    making.pop();
  };
  for (const part of [...repeats.keys()]) repeat(part);
  if (repeated > MAX_REPEATED) return undefined;

  /** Where each part starts in the text. */
  const starts = [0];
  for (const part of parts) starts.push((starts.at(-1) as number) + part.length);
  const text = parts.join("");
  if (most === 0) return { text, places: [], ...unclosed };
  const out = [...byKey].sort(byRank).map(([, all]): Place => {
    const spans = all.map(({ first, last, open, close }) => ({
      from: starts[first] as number,
      to: starts[last] as number,
      open,
      close,
    }));
    const choices = all[0]?.choices;
    return { spans: spans as [Span, ...Span[]], ...(choices ? { choices } : {}) };
  });
  if (!byKey.has("0"))
    out.push({ spans: [{ from: text.length, to: text.length, open: order, close: order + 1 }] });
  // The last place is the reader's end: one more at the same point is none to them.
  const end = pointOf(out.at(-1));
  if (end !== undefined && pointOf(out.at(-2)) === end) out.pop();
  return { text, places: out.length === 1 && end === text.length ? [] : out, ...unclosed };
}

/** Where a place is that is only a point, with nothing to choose and nothing to repeat. */
function pointOf(place: Place | undefined): number | undefined {
  const [{ from, to }, ...others] = place?.spans ?? [{ from: 0, to: 1 }];
  return from === to && others.length === 0 && !place?.choices ? from : undefined;
}
