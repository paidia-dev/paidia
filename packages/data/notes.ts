// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The notation of notes in code (docs/plan.md D96, docs/fences.md "Notes"): directives written in
 * a language's own line comment (the manifest's `editor.comments.line`) that a build answers and
 * an editor keeps.
 *
 * | Directive | Means |
 * |---|---|
 * | `^?` | the hover at the caret, on the line above |
 * | `^\|` | the completions at the caret (five), on the line above |
 * | `^^^` | highlight that many columns of the line above |
 * | `@note: <text>` | the author's note on the line above (D206); the `@note:` lines that follow are more of it |
 * | `---cut---`, `---cut-before---` | what is above is the setup: compiled, folded (D242) |
 * | `---cut-after---` | what is below is hidden text after the code |
 * | `---cut-start---` ... `---cut-end---` | a hidden span: part of the code, not shown |
 * | `@filename: <path>` | starts another file; the last file is the reader's, the earlier ones are siblings |
 * | `@noErrors` | errors are expected |
 * | `@errors: <codes>` | exactly these diagnostic codes are expected |
 *
 * A directive line is not part of the code. Notes belong to the last file. Pure: no DOM, no I/O,
 * bounded work on any input (`NOTES_LIMITS`).
 *
 * `//!` is no mark of a note: it is a doc comment in Rust and Zig, as `#!` starts a script.
 */
import { isFilePath, pathClash, type Range, range } from "../protocol/outputs.ts";
import {
  array,
  type Schema,
  object,
  oneOf,
  optional,
  string,
  validate,
} from "../protocol/schema.ts";
import type { ShownPart } from "./attributes.ts";

/**
 * What a note a page carries is: a hover, completions or a highlight the code asks for, a `hidden`
 * span of the code, what the build `expect`s of the diagnostics, or a `note` its author wrote on a
 * line (D206).
 */
export type NoteKind = "hover" | "completion" | "highlight" | "hidden" | "expect" | "note";

/**
 * One note asked for: a place in the code (a line and a UTF-16 column from 0) and, for a highlight
 * and an author's note, its length. An author's note has its text, Markdown, and is on its whole
 * line, without the blanks around it.
 */
export interface NoteRequest {
  kind: "hover" | "completion" | "highlight" | "note";
  line: number;
  character: number;
  length?: number;
  text?: string;
  /** The line is one of this part's, not of the code: the text after it (D197). */
  part?: ShownPart;
}

/** A file beside the reader's code. */
export interface SiblingFile {
  /** Its path, relative, as the package sees it. */
  name: string;
  /** With `from`: what the file holds until the other playground gives it a text, and where there is no script. */
  text: string;
  /** The `id` of a playground on the page: the file is that one's program (D262). */
  from?: string | undefined;
  /** An output of that playground, or a part of one (`run`, `run.stdout`): the file is what it shows instead. */
  output?: string | undefined;
}

/** A text read for its notes. */
export interface Notation {
  /** The files before the last, in order. */
  files: SiblingFile[];
  /** What a cut hides above the code. */
  setup?: string;
  /** The reader's code (the last file), without directive lines; hidden spans are in it. */
  code: string;
  /** What `---cut-after---` hides below the code. */
  after?: string;
  /** Hidden spans, as offsets in `code`, in order. */
  spans: { from: number; to: number }[];
  /** The notes, in the order of the code, then those in `after`; lines count `code`, or `after`. */
  notes: NoteRequest[];
  /** `@noErrors`. */
  noErrors: boolean;
  /** `@errors`: the codes the build expects. */
  errors?: string[];
}

/** A directive the notation refuses; `line` counts the source from 1. */
export class NotationError extends Error {
  readonly line: number;
  constructor(message: string, line: number) {
    super(message);
    this.name = "NotationError";
    this.line = line;
  }
}

/** The most files, notes, spans and codes one text may hold. */
export const NOTES_LIMITS: Readonly<{
  files: number;
  notes: number;
  spans: number;
  codes: number;
}> = Object.freeze({ files: 16, notes: 256, spans: 64, codes: 64 });

/** The longest text of a note a page carries. */
const TEXT_MAX = 20_000;

/** The length of `lines` joined by line feeds. */
const joinedLength = (lines: readonly string[]) =>
  lines.reduce((n, l) => n + l.length, 0) + Math.max(0, lines.length - 1);

const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A line `@note: <text>` in `comment`; its group is the text. */
const noteLine = (comment: string) =>
  new RegExp(`^[ \\t]*${escapeRegex(comment)}[ \\t]*@note:(.*)$`);

/** Adds the text of the `@note:` line at `here` of the source to the note on the last of `lines`. */
function addNote(notes: NoteRequest[], lines: readonly string[], given: string, here: number) {
  const line = lines.length - 1;
  const own = lines[line];
  if (own === undefined) throw new NotationError("a note with no line above it", here);
  if (own.trim() === "") throw new NotationError("a note under an empty line", here);
  // The blank after the colon is not the text's; the others are, as Markdown reads them.
  const text = given.replace(/^[ \t]/, "").trimEnd();
  const open = notes.find((n) => n.kind === "note" && n.line === line);
  if (open) open.text = `${open.text}\n${text}`;
  else {
    if (text === "") throw new NotationError("a note with no text", here);
    if (notes.length >= NOTES_LIMITS.notes)
      throw new NotationError(`more than ${NOTES_LIMITS.notes} notes`, here);
    const character = own.length - own.trimStart().length;
    notes.push({ kind: "note", line, character, length: own.trim().length, text });
  }
  if ((open?.text ?? text).length > TEXT_MAX)
    throw new NotationError(`a note longer than ${TEXT_MAX} characters`, here);
}

/**
 * Reads the author's notes (`@note:`, D206) of a text that a page fixes beside the code (D197): the
 * text without them, and the notes, whose lines count it. `from`: the lines of the source before it.
 */
export function takeNotes(
  text: string,
  comment: string,
  from = 0,
): { text: string; notes: NoteRequest[] } {
  if (comment === "") throw new NotationError("the language has no line comment", 1);
  const said = noteLine(comment);
  const lines: string[] = [];
  const notes: NoteRequest[] = [];
  text.split("\n").forEach((line, i) => {
    const note = said.exec(line);
    if (note) addNote(notes, lines, note[1] ?? "", from + i + 1);
    else lines.push(line);
  });
  return { text: lines.join("\n"), notes };
}

/**
 * Reads `text`'s notation. `comment` is the language's line comment. Throws a `NotationError`
 * naming the line of a directive that cannot be followed: a note with no line above it or past
 * its end, one with no text or in the setup, a span never closed or closed twice, a path that is no
 * file's or not relative, two files that are one or of which one is the other's directory, text before
 * the first `@filename`, or more than `NOTES_LIMITS` allows.
 */
export function parseNotation(text: string, comment: string): Notation {
  if (comment === "") throw new NotationError("the language has no line comment", 1);
  const c = escapeRegex(comment);
  // One greedy group, trimmed in code: a lazy one between two runs of blanks is cubic on a line
  // of blanks that does not match.
  const fileRe = new RegExp(`^[ \\t]*${c}[ \\t]*@filename:(.*)$`);
  const sourceLines = text.split("\n");

  // Files: the text before the first `@filename` must be blank.
  const segments: { name: string | undefined; from: number; lines: string[] }[] = [
    { name: undefined, from: 0, lines: [] },
  ];
  sourceLines.forEach((line, i) => {
    const named = fileRe.exec(line);
    if (named) {
      const name = (named[1] ?? "").trim();
      if (!isFilePath(name))
        throw new NotationError(`"${name}" is not a relative path of a file`, i + 1);
      if (segments.length > NOTES_LIMITS.files)
        throw new NotationError(`more than ${NOTES_LIMITS.files} files`, i + 1);
      segments.push({ name, from: i + 1, lines: [] });
    } else (segments[segments.length - 1] as { lines: string[] }).lines.push(line);
  });
  const first = segments[0] as (typeof segments)[number];
  if (segments.length > 1) {
    const junk = first.lines.findIndex((l) => l.trim() !== "");
    if (junk >= 0) throw new NotationError("text before the first @filename", junk + 1);
    segments.shift();
  }
  const names: string[] = [];
  const files: SiblingFile[] = [];
  for (const segment of segments) {
    if (segment.name === undefined) continue;
    names.push(segment.name);
    const clash = pathClash(names);
    if (clash) throw new NotationError(clash, segment.from);
  }
  for (const segment of segments.slice(0, -1)) {
    const body = segment.lines.join("\n").replace(/^\n+|(?<!\n)\n+$/g, "");
    files.push({ name: segment.name as string, text: body === "" ? "" : `${body}\n` });
  }
  const last = segments[segments.length - 1] as (typeof segments)[number];

  // The last file: directive lines come out, the cuts split it.
  const word = (re: string) => new RegExp(`^[ \\t]*${c}[ \\t]*${re}[ \\t]*$`);
  const cut = word("---cut(?:-before)?---");
  const cutAfter = word("---cut-after---");
  const cutStart = word("---cut-start---");
  const cutEnd = word("---cut-end---");
  const noErrors = word("@noErrors");
  const errors = new RegExp(`^[ \\t]*${c}[ \\t]*@errors:(.*)$`);
  const said = noteLine(comment);
  const caret = new RegExp(`^([ \\t]*${c}[ \\t]*)(\\^\\?|\\^\\||\\^{3,})[ \\t]*$`);
  // The line number in the source of line `i` of `last.lines`.
  const at = (i: number) => last.from + i + 1;

  let setupEnd = -1;
  let afterStart = -1;
  last.lines.forEach((line, i) => {
    if (cut.test(line)) setupEnd = i;
    else if (cutAfter.test(line) && afterStart < 0) afterStart = i;
  });
  if (afterStart >= 0 && setupEnd > afterStart)
    throw new NotationError("---cut--- after ---cut-after---", at(setupEnd));
  const setupLines = setupEnd >= 0 ? last.lines.slice(0, setupEnd) : [];
  const unseen = setupLines.findIndex((line) => said.test(line));
  if (unseen >= 0) throw new NotationError("a note in code the reader does not see", at(unseen));
  const after =
    afterStart >= 0 && afterStart + 1 < last.lines.length
      ? takeNotes(last.lines.slice(afterStart + 1).join("\n"), comment, at(afterStart))
      : undefined;
  const body = last.lines.slice(setupEnd + 1, afterStart >= 0 ? afterStart : undefined);
  const bodyFrom = setupEnd + 1;

  const shown: string[] = [];
  /** Whether each line of `shown` is in a hidden span. */
  const hiddenLine: boolean[] = [];
  const notes: NoteRequest[] = [];
  const spans: { from: number; to: number }[] = [];
  let noErr = false;
  let codes: string[] | undefined;
  let open: { offset: number; line: number } | undefined;
  let offset = 0;
  body.forEach((line, i) => {
    const here = at(bodyFrom + i);
    if (cutStart.test(line)) {
      if (open !== undefined) throw new NotationError("---cut-start--- inside a hidden span", here);
      open = { offset, line: here };
      return;
    }
    if (cutEnd.test(line)) {
      if (open === undefined)
        throw new NotationError("---cut-end--- with no ---cut-start---", here);
      if (offset > open.offset) {
        if (spans.length >= NOTES_LIMITS.spans)
          throw new NotationError(`more than ${NOTES_LIMITS.spans} hidden spans`, here);
        spans.push({ from: open.offset, to: offset });
      }
      open = undefined;
      return;
    }
    if (noErrors.test(line)) {
      noErr = true;
      return;
    }
    const listed = errors.exec(line);
    if (listed) {
      codes = [...(codes ?? []), ...(listed[1] ?? "").split(/[\s,]+/).filter(Boolean)];
      if (codes.length > NOTES_LIMITS.codes)
        throw new NotationError(`more than ${NOTES_LIMITS.codes} codes`, here);
      return;
    }
    const marked = caret.exec(line);
    const note = said.exec(line);
    if (marked || note) {
      const target = shown.length - 1;
      if (target < 0) throw new NotationError("a note with no line above it", here);
      if (open !== undefined || hiddenLine[target])
        throw new NotationError("a note in a hidden span or under one of its lines", here);
      if (!marked) {
        addNote(notes, shown, note?.[1] ?? "", here);
        return;
      }
      const kind = marked[2] === "^?" ? "hover" : marked[2] === "^|" ? "completion" : "highlight";
      const character = (marked[1] as string).length;
      if (character > (shown[target] as string).length)
        throw new NotationError("the caret is past the end of the line above it", here);
      if (notes.length >= NOTES_LIMITS.notes)
        throw new NotationError(`more than ${NOTES_LIMITS.notes} notes`, here);
      notes.push({
        kind,
        line: target,
        character,
        ...(kind === "highlight" ? { length: (marked[2] as string).length } : {}),
      });
      return;
    }
    shown.push(line);
    hiddenLine.push(open !== undefined);
    offset += line.length + 1;
  });
  if (open !== undefined) throw new NotationError("---cut-start--- is never closed", open.line);

  // A span that ends the code has no line feed to take.
  const length = joinedLength(shown);
  for (const span of spans) span.to = Math.min(span.to, length);
  return {
    files,
    ...(setupLines.length > 0 ? { setup: setupLines.join("\n") } : {}),
    code: shown.join("\n"),
    ...(after ? { after: after.text } : {}),
    spans,
    notes: [...notes, ...(after?.notes ?? []).map((n) => ({ ...n, part: "after" as const }))],
    noErrors: noErr,
    ...(codes ? { errors: codes } : {}),
  };
}

/**
 * One note as a page carries it in `<template data-notes>`: its place (a range in the code,
 * hidden spans included) and, once a build answered it, its text. `hidden` is a span the code
 * hides; `expect` is for the build and is not drawn: with `items`, exactly those error codes
 * (`@errors`), without, any error (`@noErrors`). A `note` is its author's (D206): a numbered button
 * at the end of the line its range starts on, which opens its text.
 */
export interface Note {
  kind: NoteKind;
  range: Range;
  /** A hover's text (Markdown read as plain text); an author's note, in Markdown. */
  text?: string | undefined;
  /** A completion's labels (five at most), or the codes `@errors` expects. */
  items?: string[] | undefined;
  /**
   * An author's note on a line that the page fixes beside the code (D197): its range counts the
   * lines of this part.
   */
  part?: ShownPart | undefined;
}

const noteSchema: Schema<Note> = object(
  {
    kind: oneOf(["hover", "completion", "highlight", "hidden", "expect", "note"] as const),
    range,
    text: optional(string({ maxLength: TEXT_MAX })),
    items: optional(array(string({ maxLength: 256 }), { maxItems: NOTES_LIMITS.codes })),
    part: optional(oneOf(["prelude", "after"] as const)),
  },
  { strict: true },
);

/** The most notes a page's template may hold: every note and every hidden span, and two `expect`. */
const MAX_NOTES = NOTES_LIMITS.notes + NOTES_LIMITS.spans + 2;

/** The notes a page carries, from the template's JSON; text that is not a list of notes is none. */
export function readNotes(json: string): Note[] {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return [];
  }
  return checkNotes(value);
}

/** The notes a page carries, checked: a value that is not a list of notes is none. */
export function checkNotes(value: unknown): Note[] {
  const found = validate(array(noteSchema, { maxItems: MAX_NOTES }), value);
  return found.ok ? found.value : [];
}

/** A file beside the code, as a page gives it: a name of at most 256 characters, its text, and what makes it. */
const fileSchema = object(
  {
    name: string({ minLength: 1, maxLength: 256 }),
    text: string(),
    from: optional(string({ minLength: 1 })),
    output: optional(string({ minLength: 1 })),
  },
  { strict: true },
);

/**
 * The files beside the code a page carries, checked: a value that is not a list of files is none.
 * Whether each name is a file's, and no two clash, is for `isFilePath` and `pathClash` to say.
 */
export function checkFiles(value: unknown): SiblingFile[] {
  const found = validate(array(fileSchema, { maxItems: NOTES_LIMITS.files }), value);
  return found.ok ? found.value : [];
}
