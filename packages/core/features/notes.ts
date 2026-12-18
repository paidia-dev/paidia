/**
 * The `notes` feature (docs/plan.md D96, D117): what a build answered for the code's `^?`, `^|` and
 * `^^^` lines, the spans the code hides, the files beside it and the text after it, from the page's
 * `notes`, `after` and `files` (the element reads them from its `<template data-notes>`,
 * `data-after` and `data-file` while its attribute `notes` is on).
 *
 * - **The document.** The text after the code and the files are the feature's contribution
 *   (`host.document.contribute`), the page's own: a run and the language server read the whole
 *   program, and the editor's lines stay the reader's. A worker that names `files` gets them as
 *   context; a file whose name is no relative path is left out.
 * - **The drawing.** Each rung draws the notes through the feature's part: CodeMirror on `basic`
 *   and `full` (`notes.editor.ts`), the lines on `plain` and `none` (`notes.lines.ts`). The files
 *   are the snapshot's `files` too: on `plain` and `none` the view draws them above the code.
 *   The feature keeps the notes where the reader's edits moved them, so a remade editor draws them
 *   where they are: by the edits that made the code (`CodeChange.changes`), by the rule the
 *   parts follow in between (`reaches`), so that a span an edit showed stays shown. They are drawn
 *   only for the page's own code: a stored, shared or site-written program has other lines. No
 *   span hides while the document is foreign.
 * - **The answers.** A hover note asks the language server again at its place 500 ms after the
 *   last change of the code and when the server turns ready; its answer is text.
 *
 * The table loads it for a playground with `notes`, `after` or `files`; a page with none of them
 * downloads none of it.
 */
import { checkFiles, checkNotes, type Note, type SiblingFile } from "../../data/notes.ts";
import { isFilePath, type Position } from "../../protocol/index.ts";
import { offsetAt } from "../../protocol/text.ts";
import { applyTextChanges, diffText, type TextChange } from "../changes.ts";
import { positionOf } from "../code-range.ts";
import { reaches } from "../editor/lines.ts";
import { coreFeature } from "../model/core-port.ts";
import type { FeatureHost } from "../model/feature.ts";
import type { PlaygroundOptions } from "../model/types.ts";

/** What `feature("notes")` gives. */
export interface NotesApi {
  /**
   * The notes drawn now, in the reader's code: where the reader's edits moved them, a hover's text
   * as the server last answered. None while the code is not the page's.
   */
  list(): readonly Note[];
  /** Asks the language server again for every hover note at its place; resolves when each answered. */
  refresh(): Promise<void>;
}

declare module "../model/feature.ts" {
  interface FeatureApis {
    notes: NotesApi;
  }
}

/** One note, placed in the reader's code, as a part draws it. */
export interface PlacedNote {
  readonly kind: "hover" | "completion" | "highlight" | "hidden";
  /**
   * Its range in the reader's code, as lines (from 0) and columns; a box's is its caret. A hidden
   * span's is its whole lines, without the line break after the last.
   */
  readonly start: Position;
  readonly end: Position;
  /** A box's text: a hover's answer, a completion's labels; none draws no box. */
  readonly text?: string | undefined;
}

/** A file beside the reader's code: its path and text. */
export interface NoteFile {
  readonly name: string;
  readonly text: string;
}

/**
 * The key of the `notes` feature (D96, D164): absent while it is not loaded, as for a playground
 * with no `notes`, `after` or `files`.
 */
export interface NotesKeys {
  /** The files beside the code a run sends: each a relative path, the first of a name. */
  readonly files?: readonly Readonly<SiblingFile>[];
}

/** What a drawing part asks the feature, and how it hears that the notes changed. */
export interface NotesSide {
  /** The notes to draw now, where the reader's edits moved them: none while the code is not the page's; no hidden span while the document is foreign. */
  notes(): readonly PlacedNote[];
  /** The files beside the code. */
  files(): readonly NoteFile[];
  /** A part that draws mounted: `draw` is called when the notes changed; the function returned when it goes. */
  mounted(draw: () => void): () => void;
}

/** How long the code rests before the hover notes are asked again (ms). */
export const SETTLE_MS = 500;

/** The feature's parts of the editor: chunks of their own, loaded by the rung that draws them. */
const CODEMIRROR = { load: () => import("./notes.editor.ts").then((m) => m.notesPart) };
const LINES = { load: () => import("./notes.lines.ts").then((m) => m.notesLines) };

/** A note as the feature keeps it: offsets in the reader's code. */
interface Kept {
  readonly kind: PlacedNote["kind"];
  readonly from: number;
  readonly to: number;
  readonly text?: string | undefined;
  readonly items?: string[] | undefined;
}

/** Where `at` is after `changes` (against the text before them): `assoc` says which side of an insertion. */
function mapPos(at: number, changes: readonly TextChange[], assoc: -1 | 1): number {
  let shift = 0;
  for (const c of changes) {
    if (c.from > at || (c.from === at && c.to === at && assoc < 0)) break;
    if (c.to > at) return c.from + shift + (assoc > 0 ? c.insert.length : 0);
    shift += c.insert.length - (c.to - c.from);
  }
  return at + shift;
}

/** The text `changes` make of `text`; none where they are not changes of it. */
function changedBy(text: string, changes: readonly TextChange[]): string | undefined {
  try {
    return applyTextChanges(text, changes);
  } catch {
    return undefined;
  }
}

/** The notes of `code` that can be drawn: in its range, a hidden span over whole lines. */
function placed(code: string, notes: readonly Note[]): Kept[] {
  const kept: Kept[] = [];
  for (const n of notes) {
    if (n.kind === "expect") continue;
    const from = offsetAt(code, n.range.start);
    const to = Math.max(from, offsetAt(code, n.range.end));
    if (n.kind === "hidden") {
      // From a line's start to the end of a line, or to the start of the line after: whole lines,
      // and never more than its own range.
      const end = to > from && code[to - 1] === "\n" ? to - 1 : to;
      const startsLine = from === 0 || code[from - 1] === "\n";
      const endsLine = end === code.length || code[end] === "\n";
      if (n.range.start.character !== 0 || !startsLine || !endsLine || end <= from) continue;
      kept.push({ kind: "hidden", from, to: end });
    } else if (n.kind === "highlight") {
      if (to > from) kept.push({ kind: "highlight", from, to });
    } else kept.push({ kind: n.kind, from, to: from, text: n.text, items: n.items });
  }
  return kept;
}

/** The text a box shows: a hover's answer, a completion's labels. */
const textOf = (n: Kept): string | undefined =>
  n.kind === "hover" ? n.text : n.kind === "completion" ? n.items?.join("  ") : undefined;

/**
 * The files beside the code that a run may send, checked by their schema (a list it refuses is
 * none), each a relative path; the first of a name.
 */
function filesOf(options: Readonly<PlaygroundOptions>): NoteFile[] {
  const seen = new Set<string>();
  return checkFiles(options.files ?? []).flatMap(({ name, text }) => {
    if (!isFilePath(name) || seen.has(name)) return [];
    seen.add(name);
    return [Object.freeze({ name, text })];
  });
}

export const notes = coreFeature({
  name: "notes",
  install: (host: FeatureHost): NotesApi => {
    const model = host.model;
    /** What the options gave, as last read: changed when one of them is another value. */
    let given: readonly unknown[] = [];
    let source: Note[] = [];
    let after: string | undefined;
    let files: NoteFile[] = [];
    /** When the text after the code or the files last changed, for the admission a press carries (D115). */
    let since = performance.now();
    /** The notes, against `text`; `ours`: the code is the page's, edited by the reader at most. */
    let kept: Kept[] = [];
    let text = "";
    let ours = false;
    let foreign = model.foreign;
    const drawers = new Set<() => void>();
    const redraw = () => {
      for (const draw of [...drawers]) draw();
    };

    /** The page's notes again, on its own code; drawn only while the code is that. */
    const restart = () => {
      const page = host.options().code;
      text = model.code;
      ours = text === page;
      kept = ours ? placed(text, source) : [];
    };
    /**
     * The reader's edit: `changes` made `now` of `text`, and the notes move with them. A hidden span
     * a change reaches is shown from then on.
     */
    const move = (changes: readonly TextChange[], now: string): void => {
      kept = kept
        .filter((n) => n.kind !== "hidden" || !changes.some((c) => reaches(c, n)))
        .map((n) => {
          const from = mapPos(n.from, changes, 1);
          return { ...n, from, to: Math.max(from, mapPos(n.to, changes, -1)) };
        })
        .filter((n) => n.kind !== "highlight" || n.to > n.from);
      text = now;
    };
    /** Reads the options again; true when what they give changed. */
    const read = (): boolean => {
      const options = host.options();
      const now = [options.notes, options.after, options.files, options.code];
      if (now.length === given.length && now.every((v, i) => v === given[i])) return false;
      const parts = [options.after, options.files];
      if (parts.some((v, i) => v !== given[i + 1])) since = performance.now();
      given = now;
      source = options.notes === undefined ? [] : checkNotes(options.notes);
      after = options.after || undefined;
      files = filesOf(options);
      return true;
    };
    read();
    restart();
    // The files in the snapshot: the `plain` and `none` rungs draw them in a region (D164).
    const slice = host.slice<Required<NotesKeys>>({ files });

    const contribution = host.document.contribute(() => {
      if (after === undefined && files.length === 0) return undefined;
      return {
        after:
          after === undefined ? [] : [{ name: "after", code: after, provenance: "page", since }],
        files: files.map((f) => ({ name: f.name, text: f.text, provenance: "page", since })),
      };
    });
    host.onDispose(() => contribution.remove());

    /**
     * Brings the notes up to date: `options` when the options changed, `code` when the code did and
     * the reader did not write it, and the notes start again. The reader's edits move them as the
     * model tells them (`onCode`, by the reader, at once).
     */
    const current = (): "options" | "code" | undefined => {
      const why = read() ? "options" : model.code !== text ? "code" : undefined;
      if (why) restart();
      return why;
    };
    /** What follows a change `current()` found: the document is composed again, the parts draw. */
    const follow = (why: "options" | "code" | undefined) => {
      if (why === "options") {
        contribution.invalidate();
        slice.set({ files });
      }
      if (why) redraw();
    };
    /** Brings the notes up to date as a part or the page reads them; what follows, after. */
    const reading = () => {
      const why = current();
      if (why) queueMicrotask(() => follow(why));
    };

    const side: NotesSide = {
      notes: () => {
        reading();
        return kept
          .filter((n) => n.kind !== "hidden" || !foreign)
          .map((n) => ({
            kind: n.kind,
            start: positionOf(text, n.from),
            end: positionOf(text, n.to),
            text: textOf(n),
          }));
      },
      files: () => files,
      mounted: (draw) => {
        drawers.add(draw);
        return () => void drawers.delete(draw);
      },
    };
    host.editor.part({
      codemirror: { load: () => CODEMIRROR.load().then((make) => make(side)) },
      lines: { load: () => LINES.load().then((make) => make(side)) },
    });

    // Hover notes are asked again where they are now; the server's answer replaces the build's.
    let asking = 0;
    async function refresh(): Promise<void> {
      if (!ours || model.snapshot.state.server !== "ready") return;
      const serial = ++asking;
      const asked = text;
      const lsp = await model.feature("lsp");
      const hovers = kept.filter((n) => n.kind === "hover");
      const answers = await Promise.all(
        hovers.map((n) => lsp.hover(positionOf(asked, n.from)).catch(() => null)),
      );
      // A later question, or a program that is not the page's: these answers are not for it.
      if (serial !== asking || asked !== text) return;
      let changed = false;
      hovers.forEach((n, i) => {
        const answer = answers[i]?.text;
        if (!answer || answer === n.text) return;
        kept = kept.map((k) => (k === n ? { ...k, text: answer } : k));
        changed = true;
      });
      if (changed) redraw();
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const settle = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void refresh().catch(() => {}), SETTLE_MS);
    };

    host.document.onCode((change) => {
      // An edit: the reader's, or one made for them or by the site (Format, a rename,
      // `applyChanges(…, { as: "reader" })`, `insertText()`): the notes move with it (D157). By
      // the edits as the editor made them: a diff of two texts only guesses them, and a line break
      // typed before a hidden span is, to a diff, one typed at the span's start.
      if (change.by === "reader" || change.changes !== undefined) {
        if (change.changes !== undefined && changedBy(text, change.changes) === change.code)
          move(change.changes, change.code);
        // An editor that told no edits, or not these: by the texts.
        if (text !== change.code) move(diffText(text, change.code), change.code);
      } else {
        // A program the site, a link or the store wrote: notes are the page's code's only. The
        // parts draw it once the editor's change is done.
        const had = ours;
        restart();
        if (had || ours) queueMicrotask(redraw);
      }
      settle();
    });
    host.onReset(() => {
      restart();
      redraw();
    });
    let server = model.snapshot.state.server;
    host.onDispose(
      model.subscribe(() => {
        follow(current());
        if (model.foreign !== foreign) {
          foreign = model.foreign;
          redraw();
        }
        const now = model.snapshot.state.server;
        if (now === server) return;
        server = now;
        if (now === "ready") settle();
      }),
    );
    host.onDispose(() => clearTimeout(timer));

    return {
      list: () => {
        reading();
        return kept.map((n) => {
          const range = { start: positionOf(text, n.from), end: positionOf(text, n.to) };
          return n.kind === "completion"
            ? { kind: n.kind, range, items: [...(n.items ?? [])] }
            : n.kind === "hover"
              ? { kind: n.kind, range, ...(n.text === undefined ? {} : { text: n.text }) }
              : { kind: n.kind, range };
        });
      },
      refresh,
    };
  },
});
