/**
 * The session's semantic tokens and inlay hints in the editor (docs/plan.md
 * D85): after edits, ask the session and draw the answers with the marks and
 * widgets of `../semantic-tokens.ts` and `../inlay-hints.ts`, placed over what was
 * typed since.
 */
import { RangeSetBuilder } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  type EditorView,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";
import { Hint, hintsField, setHints } from "../inlay-hints.ts";
import { classOf, isName, mark, setTokens, tokensField } from "../semantic-tokens.ts";
import { linkOf } from "./link.ts";

/** Runs `refresh` shortly after the document changes, and once soon after the plugin starts. */
abstract class Refresher {
  timer: ReturnType<typeof setTimeout> | undefined;
  readonly view: EditorView;
  readonly #delay: number;
  constructor(view: EditorView, delay: number) {
    this.view = view;
    this.#delay = delay;
    this.schedule(50);
  }
  update(u: ViewUpdate): void {
    if (u.docChanged) this.schedule(this.#delay);
  }
  schedule(ms: number): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.refresh().catch(() => {}), ms);
  }
  abstract refresh(): Promise<void>;
  destroy(): void {
    clearTimeout(this.timer);
  }
}

class TokenRefresher extends Refresher {
  constructor(view: EditorView) {
    super(view, 400);
  }
  async refresh(): Promise<void> {
    const link = linkOf(this.view);
    if (!link?.session.capabilities.semanticTokens) return;
    const signal = link.question("tokens");
    link.sync();
    const answer = await link.session.semanticTokens({ signal });
    if (signal.aborted || !answer) return;
    const length = this.view.state.doc.length;
    const placed = answer.tokens
      .flatMap((t) => {
        const className = classOf(t.type);
        if (!className) return [];
        const from = link.place(answer.version, { line: t.line, character: t.character }, 1);
        const to = link.place(
          answer.version,
          { line: t.line, character: t.character + t.length },
          -1,
        );
        return from === null || to === null || from >= to || to > length
          ? []
          : [{ from, to, className, name: isName(t.type) }];
      })
      .sort((a, b) => a.from - b.from || a.to - b.to);
    const marks = (name: boolean): DecorationSet => {
      const builder = new RangeSetBuilder<Decoration>();
      for (const r of placed) if (r.name === name) builder.add(r.from, r.to, mark(r.className));
      return builder.finish();
    };
    this.view.dispatch({ effects: setTokens.of({ names: marks(true), others: marks(false) }) });
  }
}

class HintRefresher extends Refresher {
  /** The version of the document that the hints drawn are for. */
  version: number | undefined;
  constructor(view: EditorView) {
    super(view, 500);
  }
  async refresh(): Promise<void> {
    const link = linkOf(this.view);
    if (!link?.session.capabilities.inlayHints) return;
    const signal = link.question("hints");
    link.sync();
    const { hints, version } = await link.session.inlayHints(undefined, { signal });
    if (signal.aborted) return;
    const length = this.view.state.doc.length;
    const placed = hints
      .map((hint) => ({ at: link.place(version, hint.position, 1), hint }))
      .flatMap((h) => (h.at === null || h.at > length || h.hint.label.trim() === "" ? [] : [h]))
      .sort((a, b) => (a.at as number) - (b.at as number));
    const builder = new RangeSetBuilder<Decoration>();
    for (const h of placed)
      builder.add(
        h.at as number,
        h.at as number,
        Decoration.widget({ widget: new Hint(h.hint), side: 1 }),
      );
    this.version = version;
    this.view.dispatch({ effects: setHints.of(builder.finish() as DecorationSet) });
  }
}

export const tokensExtension = [tokensField, ViewPlugin.fromClass(TokenRefresher)];
export const hintsPlugin = ViewPlugin.fromClass(HintRefresher);
export const hintsExtension = [hintsField, hintsPlugin];
