/// <reference types="vite/client" />
/**
 * An author's notes on lines (docs/plan.md D206) as every rung draws them: a chunk of its own, loaded
 * for a playground that has one. `notes.lines.ts` puts them on the field and the static code,
 * `notes.editor.ts` into the editor.
 *
 * - **The button** is at the end of its line, a number drawn by the sheet, so that the code's text
 *   stays the code. Its name is "Note 1".
 * - **The text** is a popover beside the code: the browser closes it with Escape or a press
 *   elsewhere and has one open at a time; the focus goes back to the button. Its Markdown goes through
 *   `queries/markup.ts`, as a server's does, loaded once the reader turns to a button; until it is
 *   there the text stands as its author wrote it.
 * - **On `plain`** no line may change (D152): the buttons lie over the field, each at the end of its
 *   line as the lines' layer measures it, and the field's description names the line.
 * - **The parts fixed beside the code** (D197) are the view's own lines on `plain`, on `none` and until
 *   the editor is there: found beside the code by the view's classes, and drawn again when the view
 *   draws them again.
 * - **On paper** the numbers stand and the texts are a list below the code.
 */
import type { ShownPart } from "../../data/attributes.ts";
import { notePieces } from "../../data/note-text.ts";
import { createTranslator, onLocales, resolveLanguage, watchLanguage } from "../i18n.ts";
import type { CodeLines, Disposer, LinesContext } from "../model/feature.ts";
import { sheetOf } from "../styles.ts";
import { render } from "../queries/markup.ts";
import css from "./notes.button.css?raw";
import type { PlacedNote } from "./notes.ts";

let sheet: CSSStyleSheet | undefined;

/** Gives the sheet to the root `node` is in: the notes need it with the default look dropped too. */
function dress(node: Node): void {
  const root = node.getRootNode() as Document | ShadowRoot;
  sheet ??= sheetOf(css);
  if (root.adoptedStyleSheets && !root.adoptedStyleSheets.includes(sheet))
    root.adoptedStyleSheets.push(sheet);
}

/** Tells the sheet the font around the code at `at`: a note is words, and stands inside the code. */
function prose(words: HTMLElement, at: Node): void {
  const root = at.getRootNode();
  const around =
    (at instanceof Element ? at : at.parentElement)?.closest(".pg") ??
    (root instanceof ShadowRoot ? root.host : undefined);
  if (!around) return;
  const { fontFamily, fontSize } = getComputedStyle(around);
  words.style.setProperty("--_font", fontFamily);
  words.style.setProperty("--_size", fontSize);
}

/** An element of a class, with these children. */
function make<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  name: string,
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (name) element.className = name;
  element.append(...children);
  return element;
}

/** A note's text with no renderer: its paragraphs, what stood between backticks as code. */
const plainText = (text: string): Node[] =>
  notePieces(text).map((pieces) =>
    make("p", "", ...pieces.map((p) => (p.code ? make("code", "", p.text) : p.text))),
  );

/** What `NoteButtons` needs of a note: its number and its text. */
export type NumberedNote = Pick<PlacedNote, "text" | "n">;

/** How many playgrounds have had notes on this page: it tells their anchors' names apart. */
let made = 0;

/** The authors' notes of one playground, for its parts to draw. */
export class NoteButtons {
  /** Several playgrounds may stand in one root, and an anchor's name holds in all of it. */
  readonly #anchor = `--pg-line-note-${++made}`;
  /** The note the reader has open: opened again where a part draws it anew, as the editor's coming does. */
  #open: { readonly n: number; readonly text: HTMLElement } | undefined;
  /** The buttons drawn now, each with the text it opens. */
  readonly #drawn = new Map<HTMLElement, HTMLElement>();
  /** Stops following the catalogues that the page registers. */
  readonly dispose: Disposer = onLocales(() => this.#name());

  /** The words of the buttons again, in the language of their place. */
  #name(): void {
    for (const [button, text] of this.#drawn) nameIn(button, text);
  }

  /**
   * Follows the language of the page around `node`, from now on: a button may be made before the page
   * holds it. The function returned stops it.
   */
  follow(node: Node): Disposer {
    this.#name();
    return watchLanguage(node, () => this.#name());
  }

  /**
   * The button of `note`, for the end of its line. The text it opens is put into `beside`, an element
   * of the same root outside the lines: Firefox gives no link in an editor's content the focus.
   */
  button(note: NumberedNote, beside: Element): HTMLElement {
    dress(beside);
    const n = note.n ?? 0;
    const source = note.text ?? "";
    const button = make("button", "pg-line-note-button");
    button.type = "button";
    button.setAttribute("data-n", String(n));
    button.setAttribute("aria-haspopup", "dialog");
    const text = make("div", "pg-line-note-text", ...plainText(source));
    text.popover = "auto";
    text.setAttribute("role", "dialog");
    text.tabIndex = -1;
    text.autofocus = true;
    button.popoverTargetElement = text;
    // Where the browser anchors one element to another, the sheet puts the text at its button.
    const anchor = `${this.#anchor}-${n}`;
    button.style.setProperty("anchor-name", anchor);
    text.style.setProperty("position-anchor", anchor);
    beside.append(text);
    this.#drawn.set(button, text);
    nameIn(button, text);

    let asked = false;
    const ready = () => {
      if (asked) return;
      asked = true;
      void render([{ kind: "markdown", value: source }]).then(({ nodes }) => {
        if (nodes) text.replaceChildren(nodes);
      });
    };
    for (const type of ["pointerenter", "focus"]) button.addEventListener(type, ready);
    const focused = () => (text.getRootNode() as Document | ShadowRoot).activeElement;
    let within = false;
    // This event comes at once; a quick opening and closing send one `toggle` between them.
    text.addEventListener("beforetoggle", (event) => {
      if ((event as ToggleEvent).newState !== "open") {
        within = text.contains(focused());
        if (this.#open?.text === text) this.#open = undefined;
        return;
      }
      this.#open = { n, text };
      // What has the focus now gets it back: Safari gives a pressed button none.
      button.focus({ preventScroll: true });
      prose(text, beside);
      ready();
    });
    text.addEventListener("toggle", (event) => {
      const open = (event as ToggleEvent).newState === "open";
      button.toggleAttribute("data-open", open);
      if (open || !within) return;
      // Chromium gives the focus back from the text itself; a link in it keeps it, hidden.
      const { activeElement, body } = document;
      const nowhere = !activeElement || activeElement === body;
      if (nowhere || text.contains(focused())) button.focus({ preventScroll: true });
    });
    if (this.#open?.n === n)
      requestAnimationFrame(() => {
        if (button.isConnected && this.#open?.n === n && this.#open.text !== text)
          text.showPopover();
      });
    return button;
  }

  /**
   * The part takes `button` away. `scrolled`: its line left what the editor draws, so its note is no
   * longer open.
   */
  gone(button: HTMLElement, scrolled = false): void {
    const text = this.#drawn.get(button);
    if (scrolled && this.#open?.text === text) this.#open = undefined;
    this.#drawn.delete(button);
    text?.remove();
    button.remove();
  }

  /** The texts as a list in the order of their numbers, for paper; none without notes. */
  list(notes: readonly NumberedNote[], at: Node): HTMLElement | undefined {
    if (notes.length === 0) return undefined;
    dress(at);
    const list = make("ol", "pg-line-note-list");
    for (const { n, text } of [...notes].sort((a, b) => (a.n ?? 0) - (b.n ?? 0))) {
      const item = make("li", "", ...plainText(text ?? ""));
      item.value = n ?? 0;
      list.append(item);
    }
    prose(list, at);
    return list;
  }

  /** What draws the notes on `lines`, and on the lines the view draws beside them. */
  on(lines: CodeLines, context: LinesContext): NotesOnLines {
    return new NotesOnLines(this, lines, context);
  }
}

/** Says a button's name, and its text's, in the language of the text's place. */
function nameIn(button: Element, text: Element): void {
  const n = button.getAttribute("data-n") ?? "";
  const name = createTranslator(resolveLanguage(text))("noteN", { n });
  button.setAttribute("aria-label", name);
  text.setAttribute("aria-label", name);
}

/** Puts `node` at the end of a line, before the line feed that starts the next row, if it has one. */
function atEnd(line: Element, node: Node): void {
  const feed = [...line.childNodes].findLast(
    (child): child is Text => child instanceof Text && child.data.endsWith("\n"),
  );
  line.insertBefore(
    node,
    feed && feed.length > 1 ? feed.splitText(feed.length - 1) : (feed ?? null),
  );
}

/** What a button over the field takes from the code's lines, to be as large as one in a line. */
const FONT = ["font-family", "font-size", "font-weight", "line-height", "letter-spacing"];

const PARTS: Readonly<Record<ShownPart, string>> = {
  prelude: "pg-fixed-before",
  after: "pg-fixed-after",
};

/** The notes on the lines of the field or of the static code, and on those of the fixed parts. */
export class NotesOnLines {
  readonly #buttons: NoteButtons;
  readonly #lines: CodeLines;
  readonly #beside: boolean;
  /** The code's own box, whose neighbours are the fixed parts. */
  #box: HTMLElement | undefined;
  /** On `plain`: what holds the buttons over the code, and each by its note. */
  #over: HTMLElement | undefined;
  readonly #placed = new Map<string, { button: HTMLElement; mark: HTMLElement }>();
  #notes: readonly PlacedNote[] = [];
  #nodes: Element[] = [];
  #inLines: HTMLElement[] = [];
  #said: Disposer[] = [];
  readonly #offs: Disposer[] = [];
  /** The fixed blocks as they were when their notes were drawn, and what hears that the view drew them again. */
  #blocks: (Element | undefined)[] = [];
  #observer: MutationObserver | undefined;

  constructor(buttons: NoteButtons, lines: CodeLines, context: LinesContext) {
    this.#buttons = buttons;
    this.#lines = lines;
    this.#beside = context.rung === "plain";
  }

  /** The fixed parts' blocks beside the code, the one before it first. */
  #fixed(): (Element | undefined)[] {
    const { previousElementSibling: before, nextElementSibling: after } = this.#box ?? {};
    return [
      before?.classList.contains(PARTS.prelude) ? before : undefined,
      after?.classList.contains(PARTS.after) ? after : undefined,
    ];
  }

  /** What is listened to while notes are drawn: the view's blocks, and on `plain` all that moves a line's end. */
  #watch(line: HTMLElement): void {
    if (this.#box) return;
    const root = line.getRootNode();
    this.#box =
      line.closest<HTMLElement>(".pg-editor") ??
      (root instanceof ShadowRoot ? (root.host as HTMLElement) : undefined);
    const box = this.#box;
    if (!box) return;
    this.#offs.push(this.#buttons.follow(box));
    const observer = new MutationObserver(() => {
      const now = this.#fixed();
      if (
        now.some((block, i) => block !== this.#blocks[i]) ||
        [...this.#nodes, ...this.#inLines].some((n) => !n.isConnected)
      )
        this.draw(this.#notes);
    });
    if (box.parentElement) observer.observe(box.parentElement, { childList: true });
    this.#observer = observer;
    this.#offs.push(() => observer.disconnect());
    if (!this.#beside) return;
    const over = new AbortController();
    const place = () => this.#place();
    const sizes = new ResizeObserver(place);
    sizes.observe(box);
    // A field that scrolls sideways takes its lines along; a font that arrives moves their ends.
    root.addEventListener("scroll", place, { capture: true, passive: true, signal: over.signal });
    document.fonts.addEventListener("loadingdone", place, { signal: over.signal });
    this.#offs.push(() => {
      sizes.disconnect();
      over.abort();
    });
  }

  /** Draws `notes` on the lines as they are now. */
  draw(notes: readonly PlacedNote[]): void {
    this.#clear();
    this.#notes = notes;
    const elements = this.#lines.elements();
    const [first] = elements;
    if (!first) return;
    if (notes.length > 0) this.#watch(first);
    const own = notes.filter((n) => n.part === undefined && elements[n.start.line]);
    for (const note of own) {
      const line = elements[note.start.line] as HTMLElement;
      if (this.#beside) this.#putOver(note, line);
      else this.#put(note, line);
    }
    this.#dropOver(own);
    this.#blocks = this.#fixed();
    for (const [i, part] of (["prelude", "after"] as const).entries()) {
      const block = this.#blocks[i];
      if (!block) continue;
      this.#observer?.observe(block, { childList: true });
      const rows = block.querySelectorAll(":scope > .pg-line");
      for (const note of notes) {
        const row = note.part === part ? rows[note.start.line] : undefined;
        if (row) this.#put(note, row);
      }
    }
    this.#place();
    // Below all of the code: in the last block, or after the layer of the field's lines.
    const last = this.#blocks[1] ?? first.parentElement;
    const list = last && this.#buttons.list(notes, last);
    if (!list) return;
    if (last.classList.contains("pg-lines")) last.after(list);
    else last.append(list);
    this.#nodes.push(list);
  }

  /** A button in its line, its text beside the code. */
  #put(note: PlacedNote, line: Element): void {
    const button = this.#buttons.button(note, this.#box ?? (line.parentElement as Element));
    atEnd(line, button);
    this.#inLines.push(button);
  }

  /** On `plain`: a mark of no width at the line's end, and the button over it, kept from the last drawing. */
  #putOver(note: PlacedNote, line: HTMLElement): void {
    const key = `${note.n} ${note.text}`;
    if (!this.#over) {
      this.#over = make("span", "pg-line-notes");
      // Beside the static code or the layer of the field's lines, in the same box.
      (line.parentElement as HTMLElement).after(this.#over);
    }
    const mark = make("span", "pg-line-note-mark");
    mark.setAttribute("data-n", String(note.n));
    atEnd(line, mark);
    this.#nodes.push(mark);
    const button = this.#placed.get(key)?.button ?? this.#buttons.button(note, this.#over);
    this.#placed.set(key, { button, mark });
    if (!button.isConnected) this.#over.append(button);
    this.#said.push(this.#lines.describe(note.start.line, button.getAttribute("aria-label") ?? ""));
  }

  /** Takes away the buttons over the code whose notes went. */
  #dropOver(notes: readonly PlacedNote[]): void {
    const keep = new Set(notes.map((note) => `${note.n} ${note.text}`));
    for (const [key, { button }] of this.#placed)
      if (!keep.has(key)) {
        this.#buttons.gone(button);
        this.#placed.delete(key);
      }
  }

  /** Puts each button over the code at its mark, within the box: a full line's is at the edge. */
  #place(): void {
    const over = this.#over;
    if (!over || this.#placed.size === 0) return;
    const [any] = this.#placed.values();
    const code = getComputedStyle(any?.mark.parentElement as HTMLElement);
    for (const name of FONT) over.style.setProperty(name, code.getPropertyValue(name));
    const box = over.getBoundingClientRect();
    // Read, then written: one layout for all of them.
    const places = [...this.#placed.values()].map(({ button, mark }) => {
      const at = mark.getBoundingClientRect();
      const { height, width } = button.getBoundingClientRect();
      const left = Math.max(0, Math.min(at.left - box.left, box.width - width - 2));
      return { button, top: (at.top + at.bottom - height) / 2 - box.top, left };
    });
    for (const { button, top, left } of places) {
      button.style.top = `${top}px`;
      button.style.left = `${left}px`;
    }
  }

  /** Takes away what was drawn in the lines and in the blocks. */
  #clear(): void {
    for (const unsay of this.#said.splice(0)) unsay();
    for (const node of this.#nodes.splice(0)) node.remove();
    for (const button of this.#inLines.splice(0)) this.#buttons.gone(button);
  }

  dispose(): void {
    this.#clear();
    this.#dropOver([]);
    this.#over?.remove();
    this.#over = undefined;
    for (const off of this.#offs.splice(0)) off();
    this.#box = undefined;
  }
}
