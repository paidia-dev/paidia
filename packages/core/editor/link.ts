/**
 * The editor's side of a language-server session (docs/plan.md D85): a
 * CodeMirror view as a client of the model's `LspSession`, which owns the
 * document on the server. The view tells the session its text as it changes,
 * remembers the text of each version the server heard together with what
 * changed since, and so places the server's answers (diagnostics, tokens and
 * hints are for a past version) in the document as it is now.
 */
import { ChangeSet, type EditorState, Facet, MapMode, type Text } from "@codemirror/state";
import { type EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import type { Position } from "../../protocol/index.ts";
import type { TextChange } from "../changes.ts";
import type { LspSession } from "../lsp-session.ts";
import type { TextEdit } from "../queries/shape.ts";
import { tailLength } from "./fixed.ts";
import { giveProblems, type Problem, problemOf, SERVER } from "./problems.ts";

/** How many past versions are kept to place answers. */
const KEPT = 16;

/** The session an editor is a client of, and where the reader's code starts in its document. */
export interface SessionSetup {
  session: LspSession;
  /** The offset in the document where the reader's code starts: before it, text is read-only. */
  codeStart: number;
}

export const sessionSetup = Facet.define<SessionSetup, SessionSetup | undefined>({
  combine: (values) => values[0],
});

/**
 * The text the server holds for the editor's document: the document itself, and with the fixed text
 * after the code (D197) the line break that ends it, as the model composes it.
 */
export const sessionText = (state: EditorState): string =>
  state.doc.toString() + (state.facet(tailLength) > 0 ? "\n" : "");

/** The offset of a position, clamped to the document. */
export function offsetOf(doc: Text, p: Position): number {
  if (p.line >= doc.lines) return doc.length;
  const line = doc.line(Math.max(0, p.line) + 1);
  return Math.min(line.from + Math.max(0, p.character), line.to);
}

/** The position of an offset. */
export function positionOf(doc: Text, offset: number): Position {
  const line = doc.lineAt(offset);
  return { line: line.number - 1, character: offset - line.from };
}

interface Entry {
  doc: Text;
  /** From that version's document to the view's. */
  changes: ChangeSet;
}

export class SessionLink {
  readonly session: LspSession;
  readonly view: EditorView;
  readonly #entries = new Map<number, Entry>();
  readonly #off: (() => void)[] = [];

  constructor(view: EditorView) {
    const setup = view.state.facet(sessionSetup) as SessionSetup;
    this.view = view;
    this.session = setup.session;
    const doc = view.state.doc;
    this.session.update(sessionText(view.state));
    if (this.session.sentText === sessionText(view.state))
      this.#entries.set(this.session.version, { doc, changes: ChangeSet.empty(doc.length) });
    this.#off.push(
      this.session.onSent((version) => {
        const now = this.view.state.doc;
        this.#entries.set(version, { doc: now, changes: ChangeSet.empty(now.length) });
        for (const old of [...this.#entries.keys()].sort((a, b) => a - b).slice(0, -KEPT))
          this.#entries.delete(old);
      }),
      this.session.onDiagnostics(() => this.showDiagnostics()),
    );
    // A view cannot be dispatched to while it is being made.
    queueMicrotask(() => this.showDiagnostics());
  }

  update(u: ViewUpdate): void {
    if (!u.docChanged) return;
    for (const entry of this.#entries.values()) entry.changes = entry.changes.compose(u.changes);
    this.session.update(sessionText(u.state));
  }

  destroy(): void {
    for (const off of this.#off) off();
    // The editor stays when its rung is lowered; what the server said of it goes.
    queueMicrotask(() => this.#give([]));
  }

  #give(problems: readonly Problem[]): void {
    this.view.dispatch({ effects: giveProblems.of({ by: SERVER, problems }) });
  }

  /** The document of `version` (the latest sent when none is named), unless it is no longer kept. */
  #entry(version: number | undefined): Entry | undefined {
    return this.#entries.get(version ?? this.session.version);
  }

  /** The offset in the view's document now of `position` in the text of `version`; null if it cannot be placed. */
  place(version: number | undefined, position: Position, assoc: -1 | 1 = 1): number | null {
    const entry = this.#entry(version);
    if (!entry) return null;
    return entry.changes.mapPos(offsetOf(entry.doc, position), assoc);
  }

  /**
   * `edits` of the text of `version` as changes of the view's document now; null if the text at one of
   * them changed since, or the version is no longer kept.
   */
  placeEdits(version: number, edits: readonly TextEdit[]): TextChange[] | null {
    const entry = this.#entry(version);
    if (!entry) return null;
    const placed: TextChange[] = [];
    for (const { range, newText: insert } of edits) {
      const [from, to] = [offsetOf(entry.doc, range.start), offsetOf(entry.doc, range.end)];
      if (from !== to && entry.changes.touchesRange(from, to)) return null;
      // An insertion stays before what was typed at its place.
      const at = entry.changes.mapPos(from, -1, MapMode.TrackDel);
      if (at === null || to < from) return null;
      placed.push({ from: at, to: at + to - from, insert });
    }
    return placed;
  }

  /** Sends what is pending; the version a query asked now is answered for. */
  sync(): number {
    this.session.update(sessionText(this.view.state));
    this.session.flush();
    return this.session.version;
  }

  showDiagnostics(): void {
    const { items, version } = this.session.diagnostics;
    if (this.#entry(version) === undefined) return;
    const length = this.view.state.doc.length;
    const foreign = () => this.session.foreignMarkup();
    this.#give(
      items.flatMap((d) => {
        const from = this.place(version, d.range.start, 1);
        const to = this.place(version, d.range.end, -1);
        return from === null || to === null || from > length
          ? []
          : [problemOf(d, from, Math.min(to, length), foreign)];
      }),
    );
  }
}

/** The link of a view that is a client of a session. */
export const linkPlugin = ViewPlugin.fromClass(SessionLink);

/** The link of `view`, if it has one. */
export function linkOf(view: EditorView): SessionLink | undefined {
  return view.plugin(linkPlugin) ?? undefined;
}
