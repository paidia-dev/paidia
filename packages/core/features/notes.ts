/**
 * The `notes` feature (docs/plan.md D96, D117): what a build answered for the code's `^?`, `^|` and
 * `^^^` lines, the spans the code hides, the files beside it and the text after it, from the page's
 * `notes`, `afterCode` and `files` (the element reads them from its `<template data-notes>`,
 * `data-after` and `data-file` while its attribute `notes` is on).
 *
 * - **The document.** The text after the code and the files are the feature's contribution
 *   (`host.document.contribute`), the page's own: a run and the language server read the whole
 *   program, and the editor's lines stay the reader's. The workers are told the files with it. One that
 *   another playground makes has its text from there, and who wrote it (`madeFiles`, D262). Of
 *   files whose names are none or clash (D179), those that fit are shown, and a run says what is wrong.
 * - **An author's notes** (`kind: "note"`, D206) are numbered once, over the code and the parts fixed
 *   beside it, so a number stays its note's. What draws them on every rung is a chunk of its own
 *   (`notes.button.ts`). Those on a fixed part stand whatever the code is: the part is the page's.
 * - **The drawing.** Each rung draws the notes through the feature's part: CodeMirror on `basic`
 *   and `full` (`notes.editor.ts`), the lines on `plain`, on `none` and on the static code until any
 *   editor is there (`notes.lines.ts`, in this chunk; D182). The files
 *   are the snapshot's `files` too: on `plain` and `none` the view draws them above the code.
 *   The feature keeps the notes where the reader's edits moved them, so a remade editor draws them
 *   where they are: by the edits that made the code (`CodeChange.changes`), by the rule the
 *   parts follow in between (`reaches`), so that a span an edit showed stays shown. They are drawn
 *   only for the page's own code: a stored, shared or site-written program has other lines. No
 *   span hides while the document is foreign.
 * - **The answers.** A hover note asks the language server again at its place 500 ms after the
 *   last change of the code and when the server turns ready; its answer is text.
 *
 * The table loads it for a playground with `notes`, `afterCode` or `files`; a page with none of them
 * downloads none of it.
 */
import { SHOWN_PARTS, type ShownPart } from "../../data/attributes.ts";
import { numbered } from "../../data/note-text.ts";
import { checkFiles, checkNotes, type Note, type SiblingFile } from "../../data/notes.ts";
import { filesThatFit, type Position } from "../../protocol/index.ts";
import { offsetAt } from "../../protocol/text.ts";
import { applyTextChanges, diffText, type TextChange } from "../changes.ts";
import { positionOf } from "../code-range.ts";
import { lineFeeds } from "../dedent.ts";
import { reaches } from "../editor/lines.ts";
import { madeFiles } from "../made-files.ts";
import { coreFeature } from "../model/core-port.ts";
import type { FeatureHost } from "../model/feature.ts";
import type { FixedParts, NotesKeys, PlaygroundOptions } from "../model/types.ts";
import { alike } from "../options.ts";
import type { NoteButtons } from "./notes.button.ts";
import { notesLines } from "./notes.lines.ts";

/** What `feature("notes")` gives. */
export interface NotesApi {
  /**
   * The notes drawn now, in the reader's code: where edits moved them, a hover's text as the server
   * last answered. While the code is not the page's, only the author's on the parts fixed beside it.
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
  readonly kind: "hover" | "completion" | "highlight" | "hidden" | "note";
  /**
   * Its range in the reader's code, or in `part`, as lines (from 0) and columns; a box's is its
   * caret. A hidden span's is its whole lines, without the line break after the last.
   */
  readonly start: Position;
  readonly end: Position;
  /** A box's text: a hover's answer, a completion's labels; none draws no box. An author's, in Markdown. */
  readonly text?: string | undefined;
  /** An author's note: its number, from 1. */
  readonly n?: number | undefined;
  /** An author's note on a part fixed beside the code (D197). */
  readonly part?: ShownPart | undefined;
}

/** A file beside the reader's code: its path and text as they are now. */
export type NoteFile = Readonly<SiblingFile>;

/** What a drawing part asks the feature, and how it hears that the notes changed. */
export interface NotesSide {
  /** The notes to draw now, where the reader's edits moved them: none while the code is not the page's; no hidden span while the document is foreign. */
  notes(): readonly PlacedNote[];
  /** The files beside the code. */
  files(): readonly NoteFile[];
  /** The parts fixed beside the code (D197). */
  fixed(): FixedParts;
  /** What draws the authors' notes; none before it is loaded, and for a playground without one. */
  buttons(): NoteButtons | undefined;
  /** A part that draws mounted: `draw` is called when the notes changed; the function returned when it goes. */
  mounted(draw: () => void): () => void;
}

/** How long the code rests before the hover notes are asked again (ms). */
export const SETTLE_MS = 500;

/** The feature's CodeMirror part: a chunk of its own, loaded with an editor on `basic` or `full`. */
const CODEMIRROR = { load: () => import("./notes.editor.ts").then((m) => m.notesPart) };

/** What draws the authors' notes (D206): a chunk of its own, for a playground that has one. */
const BUTTONS = { load: () => import("./notes.button.ts") };

/** A note as the feature keeps it: offsets in the reader's code, or in the text of `part`. */
interface Kept {
  readonly kind: PlacedNote["kind"];
  readonly from: number;
  readonly to: number;
  readonly text?: string | undefined;
  readonly items?: string[] | undefined;
  readonly n?: number | undefined;
  readonly part?: ShownPart | undefined;
}

/**
 * Where `at` is after `changes` (against the text before them): `assoc` says which side of an
 * insertion. A replacement that starts at `at` leaves it before the new text, as in the editor.
 */
function mapPos(at: number, changes: readonly TextChange[], assoc: -1 | 1): number {
  let shift = 0;
  for (const c of changes) {
    if (c.from > at || (c.from === at && c.to === at && assoc < 0)) break;
    if (c.to > at) return c.from + shift + (assoc > 0 && c.from < at ? c.insert.length : 0);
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

/** A note as the page gave it, an author's with its number. */
type Given = Note & { readonly n?: number };

/** The page's notes, the author's numbered in reading order (D206). */
function numberedNotes(notes: readonly Note[]): Given[] {
  const own = notes
    .filter((note) => note.kind === "note")
    .map((note) => ({ note, line: note.range.start.line, part: note.part }));
  const numbers = new Map(numbered(own).map(({ note, n }) => [note.note, n]));
  return notes.map((note) => {
    const n = numbers.get(note);
    return n === undefined ? note : { ...note, n };
  });
}

/**
 * The notes of `code`, the reader's or the text of `part`, that can be drawn: in its range, a hidden
 * span over whole lines.
 */
function placed(code: string, notes: readonly Given[], part?: ShownPart): Kept[] {
  const kept: Kept[] = [];
  for (const n of notes) {
    if (n.kind === "expect" || n.part !== part || (part && n.kind !== "note")) continue;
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
    } else if (n.kind === "note") {
      // On the line it starts on; one with no range of its own is on the rest of that line.
      const feed = code.indexOf("\n", from);
      const end = feed < 0 ? code.length : feed;
      const till = to > from ? Math.min(to, end) : end;
      if (till > from) kept.push({ kind: "note", from, to: till, text: n.text, n: n.n, part });
    } else kept.push({ kind: n.kind, from, to: from, text: n.text, items: n.items });
  }
  return kept;
}

/** The text a box shows: a hover's answer, a completion's labels; an author's note's own. */
const textOf = (n: Kept): string | undefined =>
  n.kind === "hover" || n.kind === "note"
    ? n.text
    : n.kind === "completion"
      ? n.items?.join("  ")
      : undefined;

/** The files beside the code as the page gave them, checked by their schema: a list it refuses is none. */
const filesOf = (options: Readonly<PlaygroundOptions>): NoteFile[] =>
  checkFiles(options.files ?? []).map((file) =>
    Object.freeze({ ...file, text: lineFeeds(file.text) }),
  );

export const notes = coreFeature({
  name: "notes",
  install: (host: FeatureHost): NotesApi => {
    const model = host.model;
    /** What the options gave. */
    let source: Given[] = [];
    let after: string | undefined;
    let files: NoteFile[] = [];
    /** Those of them that are shown: a run takes all or says what is wrong. */
    let shown: NoteFile[] = [];
    /** When the text after the code or the files last changed, for the admission a press carries (D115). */
    let since = performance.now();
    /** The notes, against `text`; `ours`: the code is the page's, edited by the reader at most. */
    let kept: Kept[] = [];
    let text = "";
    let ours = false;
    let foreign = model.foreign;
    let { fixed } = model.snapshot;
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
        .filter((n) => (n.kind !== "highlight" && n.kind !== "note") || n.to > n.from);
      text = now;
    };
    /** Reads the options. */
    const read = (): void => {
      const options = host.options();
      source = options.notes === undefined ? [] : numberedNotes(checkNotes(options.notes));
      after = options.afterCode || undefined;
      files = filesOf(options);
    };
    read();
    restart();

    /** What draws the authors' notes, loaded for a playground that has one (D206). */
    let buttons: NoteButtons | undefined;
    let loading: Promise<void> | undefined;
    let gone = false;
    const buttonsReady = (): Promise<void> | undefined => {
      if (source.some((n) => n.kind === "note"))
        loading ??= BUTTONS.load().then(
          (module) => {
            if (gone) return;
            buttons = new module.NoteButtons();
            redraw();
          },
          (error: unknown) => {
            // The next change asks again (D247).
            loading = undefined;
            console.error("an author's notes are not drawn:", error);
          },
        );
      return loading;
    };
    host.onDispose(() => {
      gone = true;
      buttons?.dispose();
    });
    /** The author's notes on the parts fixed beside the code. */
    const beside = (): { readonly note: Kept; readonly text: string }[] =>
      SHOWN_PARTS.flatMap((part) => {
        const { text } = fixed[part] ?? {};
        return text === undefined ? [] : placed(text, source, part).map((note) => ({ note, text }));
      });
    /** What another playground gives each file that it makes: its text now, and who wrote that (D262). */
    const madeOf = (file: NoteFile) => madeFiles.get(model)?.(file);
    /** Those to show, as they are now: the same list until one is another. */
    const showing = (): NoteFile[] => {
      const now = files.map((file) =>
        Object.freeze({ ...file, text: madeOf(file)?.text ?? file.text }),
      );
      const fit = filesThatFit(now);
      if (!alike(fit, shown)) shown = fit;
      return shown;
    };
    // The files in the snapshot: the `plain` and `none` rungs draw them in a region (D164).
    host.slice<Required<NotesKeys>>({ files: showing() }, () => ({ files: showing() }));

    const contribution = host.document.contribute(() => {
      if (after === undefined && files.length === 0) return undefined;
      return {
        after:
          after === undefined ? [] : [{ name: "after", code: after, provenance: "site", since }],
        files: files.map((file) => {
          const { name, text } = file;
          return { name, text, provenance: "site" as const, since, ...madeOf(file) };
        }),
      };
    });
    host.onDispose(() => contribution.remove());

    host.onOptions((changed) => {
      const parts = changed.has("afterCode") || changed.has("files");
      if (!parts && !changed.has("notes")) return;
      read();
      if (changed.has("notes")) restart();
      void buttonsReady();
      if (parts) {
        since = performance.now();
        contribution.invalidate();
      }
      redraw();
    });
    /**
     * The notes start again where somebody but the reader wrote the code, also before `onCode` says
     * so: a part or the page may read them in between. True when they did.
     */
    const current = (): boolean => {
      if (model.code === text) return false;
      restart();
      return true;
    };
    /** Brings the notes up to date as a part or the page reads them; the drawing follows. */
    const reading = () => {
      if (current()) queueMicrotask(redraw);
    };

    const side: NotesSide = {
      notes: () => {
        reading();
        const own = kept.filter((n) => n.kind !== "hidden" || !foreign);
        return [...own.map((note) => ({ note, text })), ...beside()].map(({ note, text }) => ({
          kind: note.kind,
          start: positionOf(text, note.from),
          end: positionOf(text, note.to),
          text: textOf(note),
          n: note.n,
          part: note.part,
        }));
      },
      files: showing,
      fixed: () => fixed,
      buttons: () => buttons,
      mounted: (draw) => {
        drawers.add(draw);
        return () => void drawers.delete(draw);
      },
    };
    host.editor.part({
      codemirror: {
        load: () => Promise.all([CODEMIRROR.load(), buttonsReady()]).then(([make]) => make(side)),
      },
      // In this chunk: every rung shows the static code first, with its notes (D182).
      lines: { load: () => Promise.resolve(buttonsReady()).then(() => notesLines(side)) },
    });

    // Hover notes are asked again where they are now; the server's answer replaces the build's.
    let asking = 0;
    async function refresh(): Promise<void> {
      if (!ours || model.foreign || model.snapshot.state.server !== "ready") return;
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
      // An edit: the reader's, one made for them or by the site (Format, a rename,
      // `applyChanges(…, { provenance: "reader" })`, `insertText()`), or a collaborator's (D206): the notes
      // move with it (D157). By the edits as the editor made them: a diff of two texts only guesses
      // them, and a line break typed before a hidden span is, to a diff, one typed at the span's
      // start. A collaborator's that replaces all of the text is another program.
      const [first] = change.changes ?? [];
      const whole = change.by === "foreign" && first?.from === 0 && first.to === text.length;
      if (change.by === "reader" || (change.changes !== undefined && !whole)) {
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
    let drawn = shown;
    host.onDispose(
      model.subscribe(() => {
        if (current()) redraw();
        if (model.foreign !== foreign || model.snapshot.fixed !== fixed || shown !== drawn) {
          foreign = model.foreign;
          fixed = model.snapshot.fixed;
          drawn = shown;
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
        return [...kept.map((note) => ({ note, text })), ...beside()].map(({ note: n, text }) => {
          const range = { start: positionOf(text, n.from), end: positionOf(text, n.to) };
          if (n.kind === "completion") return { kind: n.kind, range, items: [...(n.items ?? [])] };
          return {
            kind: n.kind,
            range,
            ...(n.text === undefined ? {} : { text: n.text }),
            ...(n.part === undefined ? {} : { part: n.part }),
          };
        });
      },
      refresh,
    };
  },
});
