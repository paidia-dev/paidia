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
 * | `---cut---`, `---cut-before---` | what is above is the setup: compiled, not shown |
 * | `---cut-after---` | what is below is hidden text after the code |
 * | `---cut-start---` ... `---cut-end---` | a hidden span: part of the code, not shown |
 * | `@filename: <path>` | starts another file; the last file is the reader's, the earlier ones are siblings |
 * | `@noErrors` | errors are expected |
 * | `@errors: <codes>` | exactly these diagnostic codes are expected |
 *
 * A directive line is not part of the code. Notes belong to the last file. Pure: no DOM, no I/O,
 * bounded work on any input (`NOTES_LIMITS`).
 */
import { isFilePath, type Range, range } from "../protocol/outputs.ts";
import {
  array,
  type Schema,
  object,
  oneOf,
  optional,
  string,
  validate,
} from "../protocol/schema.ts";

/**
 * What a note a page carries is: a hover, completions or a highlight the code asks for, a `hidden`
 * span of the code, or what the build `expect`s of the diagnostics.
 */
export type NoteKind = "hover" | "completion" | "highlight" | "hidden" | "expect";

/** One note asked for: a place in the code (a line and a UTF-16 column from 0) and, for a highlight, its length. */
export interface NoteRequest {
  kind: "hover" | "completion" | "highlight";
  line: number;
  character: number;
  length?: number;
}

/** A file beside the reader's code. */
export interface SiblingFile {
  /** Its path, relative, as the package sees it. */
  name: string;
  text: string;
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
  /** The notes, in the order of the code; lines count `code`. */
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

/** The length of `lines` joined by line feeds. */
const joinedLength = (lines: readonly string[]) =>
  lines.reduce((n, l) => n + l.length, 0) + Math.max(0, lines.length - 1);

const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Reads `text`'s notation. `comment` is the language's line comment. Throws a `NotationError`
 * naming the line of a directive that cannot be followed: a note with no line above it or past
 * its end, a span never closed or closed twice, a path that is not relative, a file named twice,
 * text before the first `@filename`, or more than `NOTES_LIMITS` allows.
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
      if (!isFilePath(name)) throw new NotationError(`"${name}" is not a relative path`, i + 1);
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
  const names = new Set<string>();
  const files: SiblingFile[] = [];
  for (const segment of segments) {
    if (segment.name === undefined) continue;
    if (names.has(segment.name))
      throw new NotationError(`the file ${segment.name} is there twice`, segment.from);
    names.add(segment.name);
  }
  for (const segment of segments.slice(0, -1)) {
    const body = segment.lines.join("\n").replace(/^\n+|\n+$/g, "");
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
  const afterLines = afterStart >= 0 ? last.lines.slice(afterStart + 1) : [];
  const body = last.lines.slice(setupEnd + 1, afterStart >= 0 ? afterStart : undefined);
  const bodyFrom = setupEnd + 1;

  const shown: string[] = [];
  /** Whether each line of `shown` is in a hidden span. */
  const hiddenLine: boolean[] = [];
  const notes: NoteRequest[] = [];
  /** The line of the source each note came from, for a message. */
  const noteLines: number[] = [];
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
    if (marked) {
      const target = shown.length - 1;
      if (target < 0) throw new NotationError("a note with no line above it", here);
      if (open !== undefined || hiddenLine[target])
        throw new NotationError("a note in a hidden span or under one of its lines", here);
      const kind = marked[2] === "^?" ? "hover" : marked[2] === "^|" ? "completion" : "highlight";
      const character = (marked[1] as string).length;
      if (character > (shown[target] as string).length)
        throw new NotationError("the caret is past the end of the line above it", here);
      if (notes.length >= NOTES_LIMITS.notes)
        throw new NotationError(`more than ${NOTES_LIMITS.notes} notes`, here);
      noteLines.push(here);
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
    ...(afterLines.length > 0 ? { after: afterLines.join("\n") } : {}),
    spans,
    notes,
    noErrors: noErr,
    ...(codes ? { errors: codes } : {}),
  };
}

/**
 * One note as a page carries it in `<template data-notes>`: its place (a range in the code,
 * hidden spans included) and, once a build answered it, its text. `hidden` is a span the code
 * hides; `expect` is for the build and is not drawn: with `items`, exactly those error codes
 * (`@errors`), without, any error (`@noErrors`).
 */
export interface Note {
  kind: NoteKind;
  range: Range;
  /** A hover's text (Markdown read as plain text). */
  text?: string | undefined;
  /** A completion's labels (five at most), or the codes `@errors` expects. */
  items?: string[] | undefined;
}

const noteSchema: Schema<Note> = object(
  {
    kind: oneOf(["hover", "completion", "highlight", "hidden", "expect"] as const),
    range,
    /** A hover's text (Markdown read as plain text). */
    text: optional(string({ maxLength: 20_000 })),
    /** A completion's labels (five at most), or the codes `@errors` expects. */
    items: optional(array(string({ maxLength: 256 }), { maxItems: NOTES_LIMITS.codes })),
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

/** A file beside the code, as a page gives it: a name of at most 256 characters, its text. */
const fileSchema = object(
  { name: string({ minLength: 1, maxLength: 256 }), text: string() },
  { strict: true },
);

/**
 * The files beside the code a page carries, checked: a value that is not a list of files is none.
 * Whether a name is a relative path is `isFilePath`'s to say, for each file.
 */
export function checkFiles(value: unknown): { name: string; text: string }[] {
  const found = validate(array(fileSchema, { maxItems: NOTES_LIMITS.files }), value);
  return found.ok ? found.value : [];
}
