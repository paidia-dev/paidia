/**
 * The model's editor (docs/plan.md D114, D120, D137, D138): `attach()` and `detach()`, the rung
 * the options ask for, the adapter made for it (each a dynamic import), read-only and `edit()`,
 * and the features' editor parts, extended into every editor that is mounted, or called with the
 * lines of the field or of the static code shown (D152), so that what a part hides or notes is there
 * from the first drawing to the editor (D182).
 */

import type { Extension } from "@codemirror/state";
import { type Connection, settings, siteSettings } from "../../kernel/index.ts";
import { notLoaded, whyNotLoaded } from "../../data/not-loaded.ts";
import { saveData } from "../../data/save-data.ts";
import { own } from "../../protocol/freeze.ts";
import { PlaygroundError } from "../../protocol/index.ts";
import type { EditorAdapter, EditorFactory } from "../editor.ts";
import type { Highlighter } from "../highlighter.ts";
import type { ExtensionSlot } from "../editor/extend.ts";
import type { LinesModule, PlainEditor } from "../editor/plain.ts";
import type { MessageKey } from "../i18n.ts";
import { lineFeeds } from "../dedent.ts";
import { watchScrolls } from "../scrolls.ts";
import { missed, watchMissed } from "./again.ts";
import { turnedOff, wraps } from "./aids.ts";
import {
  codeChanged,
  editorPrefix,
  historyMoved,
  localChange,
  stepped,
  trust,
  unseenPrefix,
  whose,
} from "./document.ts";
import { asError } from "./errors.ts";
import type { CodeLines, Disposer, EditorContext, EditorPart, LinesContext } from "./feature.ts";
import { installed } from "./hosts.ts";
import { followEdit } from "./outputs.ts";
import type { Parts } from "./parts.ts";
import { connect, startsApart, syncHeadless, turn } from "./session.ts";
import { placeLanguage } from "./speech.ts";
import { refresh, touched } from "./state.ts";
import { HIGHLIGHTER, isColoured, loadHighlight } from "./tokens.ts";
import type { EditorRung, LoadMode, PlaygroundState, StaticLines } from "./types.ts";

/** The editor's rungs (D114, D120): the browser's own field, or CodeMirror; a chunk each. */
const EDITORS = {
  plain: { load: () => import("../editor/plain.ts").then((m) => m.createPlainEditor) },
  codemirror: { load: () => import("../editor.ts").then((m) => m.createEditor) },
};

/**
 * The lines of the `plain` field and of the static code (D152): a chunk loaded only once a
 * feature's `lines` part needs them.
 */
const LINES = { load: () => import("../editor/lines.ts") };

/**
 * A control's key in the editor (D116, D138): what the editor gives each key press to. Its chunk
 * comes with the editor's.
 */
const KEYS = { load: () => import("../editor/keys.ts").then((m) => m.keyPresser) };

/**
 * The site's CodeMirror extensions (D124): `configure({ editorExtensions })` and the playground's
 * own. Their module loads only when some are given.
 */
const SITE_EXTENSIONS = {
  load: () => import("../editor-extensions.ts").then((m) => m.resolveEditorExtensions),
};

/**
 * Why no language server answers, for a reader who asks for the type at the cursor or the next
 * problem. It comes right after the engine, which a reader may wait for longest.
 */
function unavailable({ server, engine }: PlaygroundState): MessageKey {
  if (server === "none") return "hoverNoServer";
  const loads = server === "off" && (engine === "loading" || engine === "starting");
  return loads || server === "starting" ? "hoverServerStarting" : "nothingYet";
}

/** What an editor part's CodeMirror module gives: its extension for an editor as it is. */
type PartExtension = (context: EditorContext) => Extension;

/** What the editor mounted now holds of one part: its slot, and the context it was made for. */
interface Held {
  readonly slot: ExtensionSlot;
  context: EditorContext | undefined;
}

/** What a part's `lines` module gives: what it does to the lines shown now, and its undoing. */
type LinesMaker = (lines: CodeLines, context: LinesContext) => Disposer;

/** One part's call on the lines shown now (D152): the lines and context it was called for, its disposer. */
interface LinesHeld {
  readonly lines: CodeLines;
  readonly context: LinesContext;
  dispose: Disposer | undefined;
}

/** A model's editor: the host element and the adapter. */
export class AttachState {
  host: HTMLElement | undefined;
  editor: EditorAdapter | undefined;
  /** Each part's CodeMirror module, loaded once for the playground's life. */
  readonly loaded = new WeakMap<EditorPart, Promise<PartExtension | undefined>>();
  /** What the editor mounted now holds of each part; emptied when that editor goes. */
  readonly held = new Map<EditorPart, Held>();
  /** The site's `editorExtensions` as a part, made at the first mount that has some (`sitePart`). */
  sitePart: EditorPart | undefined;
  /**
   * The static code's lines a page handed to `attach`; the `CodeLines` over them are made, in a
   * chunk of their own, only once a feature's `lines` part needs them (D152). `drawn` holds the
   * parts that draw on it: where an editor follows, those that were there at its first drawing
   * (`linesParts`, D182).
   */
  staticLines:
    | {
        host: HTMLElement;
        shown: StaticLines;
        lines: (CodeLines & { destroy(): void }) | undefined;
        drawn?: Set<EditorPart>;
      }
    | undefined;
  /** The module of the lines, once a part needed it (`LINES`). */
  linesModule: LinesModule | undefined;
  /** Its loading, asked for once, and again where it did not come (`askEditor`). */
  linesLoading: Promise<void> | undefined;
  /** What shows again each line a part hid, until it is shown: all at once when the document becomes foreign. */
  readonly hidden = new Set<() => void>();
  /** Each part's `lines` module, loaded once for the playground's life. */
  readonly loadedLines = new WeakMap<EditorPart, Promise<LinesMaker | undefined>>();
  /** Each part's call on the lines shown now; emptied when they go. */
  readonly linesHeld = new Map<EditorPart, LinesHeld>();
  /** The site's own editor (`attach(host, { editor })`), else the built-in CodeMirror one. */
  adapter: EditorFactory | undefined;
  /** The console said that the site's editor shows no code before the reader's (`unseenPrefix`). */
  prefixUnseen = false;
  /** The editor made is the `plain` rung's field (D120), not CodeMirror: a change of rung between them makes it again. */
  editorPlain = false;
  editorMaking: Promise<void> | undefined;
  /** Why there is no editor where one was to be made; it is asked for again (`askEditor`). */
  editorMissed: PlaygroundError | undefined;
  /** The parts whose files did not load, and whether the module of the lines or the colours are missing too. */
  readonly partsMissed = new Set<EditorPart>();
  linesMissed = false;
  coloursMissed = false;
  focusQueued: (FocusOptions & { at?: "start" | "end" }) | undefined;
  stopWaiting: (() => void) | undefined;
  /** Ends the watch for the reader's turn to the editor (`watchTurn`). */
  watching: AbortController | undefined;
  /** Ends the watch for a key or a press in the editor (`watchReturn`). */
  returning: AbortController | undefined;
}

/** An editor holds the hidden parts in its document: a new one is made with the code as it is. */
export function remakeEditor(me: Parts): void {
  const host = me.attach.host;
  if (me.attach.editor && host) {
    me.document.code = me.model.code;
    me.model.detach();
    void me.model.attach(host);
  }
}

/**
 * The rung of D114: the `editor` option, and `full` (the editor with the language server) when it
 * names none or no rung.
 */
export function editorRung(me: Parts): EditorRung {
  const rung = me.options.editor;
  return rung === "none" || rung === "plain" || rung === "basic" ? rung : "full";
}

/** Read-only, or with no editor to type in (the `none` rung implies it, D114). */
export function readOnly(me: Parts): boolean {
  return (me.options.readOnly ?? false) || me.options.editor === "none";
}

export function edit(me: Parts, given: { editor?: EditorRung } = {}): void {
  const options = own(given);
  const fallback = settings().defaults.editor;
  const raised =
    options.editor ?? (fallback === undefined || fallback === "none" ? "full" : fallback);
  me.model.update(
    editorRung(me) === "none" ? { readOnly: false, editor: raised } : { readOnly: false },
  );
  // Who asks to edit turns to the editor (D178).
  void turn(me);
}

export function attach(
  me: Parts,
  host: HTMLElement,
  given: { defer?: boolean; editor?: EditorFactory; lines?: StaticLines; page?: Node } = {},
): Promise<void> {
  const options = own(given);
  if (options.editor) me.attach.adapter = options.editor;
  if (me.attach.host !== host) {
    if (me.attach.editor) me.model.detach();
    me.attach.host = host;
    watchMissed(me);
    placeLanguage(me, host, options.page);
  }
  if (options.lines) {
    me.attach.staticLines?.lines?.destroy();
    me.attach.staticLines = { host, shown: options.lines, lines: undefined };
  }
  linesPartsChanged(me);
  watchScrolls();
  if (options.defer || editorRung(me) === "none") return Promise.resolve();
  const mode = me.model.load;
  if (mode === "eager" || me.attach.editor) return needEditor(me).then(() => undefined);
  whenWanted(me, host, mode);
  refresh(me);
  return Promise.resolve();
}

/** Makes the editor when `mode` says so; at once where the browser cannot tell. */
function whenWanted(me: Parts, host: HTMLElement, mode: Exclude<LoadMode, "eager">): void {
  me.attach.stopWaiting?.call(me.model);
  const make = () => {
    me.attach.stopWaiting?.call(me.model);
    if (me.attach.host === host) void needEditor(me).catch(() => {});
  };
  const g = globalThis as {
    IntersectionObserver?: typeof IntersectionObserver;
    requestIdleCallback?: (f: () => void) => number;
    cancelIdleCallback?: (id: number) => void;
  };
  if (mode === "visible" && g.IntersectionObserver) {
    const seen = new g.IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) make();
    });
    seen.observe(host);
    me.attach.stopWaiting = () => seen.disconnect();
  } else if (mode === "idle") {
    if (g.requestIdleCallback) {
      const id = g.requestIdleCallback(make);
      me.attach.stopWaiting = () => g.cancelIdleCallback?.(id);
    } else {
      const id = setTimeout(make, 1);
      me.attach.stopWaiting = () => clearTimeout(id);
    }
  } else if (mode === "click") {
    const events = ["pointerdown", "focusin"] as const;
    for (const type of events) host.addEventListener(type, make, { once: true });
    me.attach.stopWaiting = () => {
      for (const type of events) host.removeEventListener(type, make);
    };
  } else make();
}

/** The editor's rung changed (D114): make, raise, lower or drop the editor, keeping the text. */
export function rungChanged(me: Parts): void {
  const rung = editorRung(me);
  if (rung === "none") {
    me.attach.stopWaiting?.call(me.model);
    me.attach.stopWaiting = undefined;
    dropEditor(me);
  } else if (
    me.attach.editor &&
    !me.attach.adapter &&
    me.attach.editorPlain !== (rung === "plain")
  ) {
    // Between the browser's field and CodeMirror: the text goes over, the editor is made again.
    dropEditor(me);
    if (me.attach.host) void needEditor(me).catch(() => {});
  } else if (!me.attach.editor && me.attach.host) void needEditor(me).catch(() => {});
  if (rung !== "full") me.hosts.server?.lowered();
  // Between `basic` and `full` the editor stays: its parts are made again for the rung.
  editorPartsChanged(me);
  const conn = me.session.conn;
  if (rung === "full" && conn?.state.kind === "ready") void connect(me, conn).catch(() => {});
  refresh(me);
}

/** What a part is called with for the editor mounted now; none below `basic` or without `extend()`. */
function partContext(me: Parts): EditorContext | undefined {
  const rung = editorRung(me);
  if (!me.attach.editor?.extend || (rung !== "basic" && rung !== "full")) return undefined;
  const { editor } = me.attach;
  return {
    readersCode: (state) =>
      editor.readersCode?.(state) ?? { from: 0, to: state.doc.length, numberedFrom: 0 },
    disabled: new Set(turnedOff(me)),
    rung,
  };
}

const sameContext = (a: EditorContext, b: EditorContext): boolean =>
  a.rung === b.rung &&
  a.disabled.size === b.disabled.size &&
  [...a.disabled].every((f) => b.disabled.has(f));

/**
 * Says on the console which feature's part did not load, or failed to make its extension (the site's own
 * extensions with no feature's name). A value CodeMirror does not recognize most often comes from a second
 * copy of `@codemirror/state` (D138): the text names that cause and what to do.
 */
function partFailed(me: Parts, part: EditorPart | undefined, error: unknown): void {
  const name = part && me.hosts.editorParts.get(part);
  console.error(
    `An editor part${name === undefined ? "" : ` of the feature "${name}"`} failed; the editor goes on without it. When CodeMirror does not recognize an extension, the page has two copies of @codemirror/state: let the bundler give the site and Paidia one copy (docs/elements.md in the package @paidia/core, "Extending").`,
    error,
  );
}

/** Says on the console what did not load, and that it is asked for again (D247). */
function partMissed(me: Parts, part: EditorPart | undefined, error: unknown): void {
  const name = part && me.hosts.editorParts.get(part);
  const whose =
    name === undefined ? "a part of the editor" : `the editor part of the feature "${name}"`;
  missed(me, notLoaded(whose, error));
}

/** A part's CodeMirror module as the part holds it itself, never one on `Object.prototype`. */
const codemirrorOf = (part: EditorPart) =>
  Object.hasOwn(part, "codemirror") ? part.codemirror : undefined;

/** A part's CodeMirror module, loaded once; one that does not load is left out until it is asked for again. */
function loadPart(me: Parts, part: EditorPart): Promise<PartExtension | undefined> {
  let loading = me.attach.loaded.get(part);
  if (!loading) {
    loading = Promise.resolve()
      .then(() => codemirrorOf(part)?.load())
      .catch((error: unknown) => {
        me.attach.partsMissed.add(part);
        partMissed(me, part, error);
        return undefined;
      });
    me.attach.loaded.set(part, loading);
  }
  return loading;
}

/**
 * The site's CodeMirror extensions as an editor part (D124, D138), the first of the parts: right
 * after the editor's own configuration, so the editor's keys and marks keep their precedence, and
 * before every feature's part. None when the site and the playground give none. CodeMirror checks
 * each value when the slot takes it; a value it refuses (most often one made with a second copy of
 * `@codemirror/state`) is a part that failed.
 */
function sitePart(me: Parts): EditorPart | undefined {
  if (me.attach.sitePart) return me.attach.sitePart;
  const own = me.options.editorExtensions;
  const site = siteSettings.editorExtensions;
  if (own === undefined && site.length === 0) return undefined;
  me.attach.sitePart = {
    codemirror: {
      load: () =>
        SITE_EXTENSIONS.load()
          .then((resolve) => resolve(own, site))
          .then((found) => () => found as Extension),
    },
  };
  return me.attach.sitePart;
}

/**
 * Brings the editor mounted now in line with the features' parts (`host.editor.part()`,
 * `me.hosts.editorParts`), at each mount, change of rung and change of the parts (D138). A new part
 * gets a slot at once, after the slots there are, so the parts keep the order they were added in
 * whatever loads first; once its module is loaded it is called with the editor's context and its
 * extension fills the slot. When the context changes it is called again and the slot replaced; a
 * part taken away empties its slot. The site's extensions are the first part (`sitePart`). On
 * `plain` and `none`, and in an editor without `extend()`, no part's CodeMirror module is loaded;
 * the parts' `lines` follow first (`linesPartsChanged`).
 */
export function editorPartsChanged(me: Parts): void {
  linesPartsChanged(me);
  const editor = me.attach.editor;
  const context = partContext(me);
  const site = context ? sitePart(me) : undefined;
  const parts = site ? [site, ...me.hosts.editorParts.keys()] : [...me.hosts.editorParts.keys()];
  for (const [part, held] of me.attach.held)
    if (!context || !parts.includes(part)) {
      held.slot.remove();
      me.attach.held.delete(part);
    }
  if (!editor?.extend || !context) return;
  for (const part of parts) {
    if (!codemirrorOf(part)) continue;
    let held = me.attach.held.get(part);
    if (!held) {
      held = { slot: editor.extend([]), context: undefined };
      me.attach.held.set(part, held);
    }
    const mine = held;
    void loadPart(me, part).then((make) => {
      // The editor was made again, or the part taken away, while the module loaded.
      const now = partContext(me);
      if (!make || !now || me.attach.held.get(part) !== mine) return;
      if (mine.context && sameContext(mine.context, now)) return;
      mine.context = now;
      try {
        mine.slot.set(make(now));
      } catch (error) {
        partFailed(me, part, error);
      }
    });
  }
}

/** The static code's lines while it is what the reader sees: on `none`, and on every rung until its editor is there (D182). */
function staticShown(me: Parts): AttachState["staticLines"] {
  const { editor, host, staticLines } = me.attach;
  return !editor && host && staticLines?.host === host ? staticLines : undefined;
}

/**
 * The lines shown now and what a `lines` part is called with: the static code's until an editor
 * is there, then the built-in field's on `plain` (a site's own editor gives none).
 */
function linesNow(me: Parts): { lines: CodeLines; context: LinesContext } | undefined {
  const module = me.attach.linesModule;
  if (!module) return undefined;
  const shown = staticShown(me);
  if (shown) shown.lines ??= module.staticCodeLines(shown.shown, () => me.document.code);
  const field = editorRung(me) === "plain" && me.attach.editorPlain && me.attach.editor;
  const lines = shown?.lines ?? (field ? (field as PlainEditor).linesWith(module) : undefined);
  if (!lines) return undefined;
  return {
    lines: guarded(me, lines),
    context: {
      rung: editorRung(me) === "plain" ? "plain" : "none",
      disabled: new Set(turnedOff(me)),
    },
  };
}

/**
 * The parts that draw on the lines shown now. Where an editor follows the static code, only those
 * that were there when it was first drawn, and those that move nothing (`still`, D261): another would move
 * the code twice, and the editor soon has it (D182).
 */
function linesParts(me: Parts): EditorPart[] {
  const parts = [...me.hosts.editorParts.keys()].filter((part) => linesOf(part));
  const shown = staticShown(me);
  if (!shown)
    return editorRung(me) === "plain" && me.attach.editorPlain && me.attach.editor ? parts : [];
  shown.drawn ??= new Set(parts);
  const { drawn } = shown;
  if (editorRung(me) !== "none")
    return parts.filter((part) => drawn.has(part) || linesOf(part)?.still);
  for (const part of parts) drawn.add(part);
  return parts;
}

/** Loads what the features' `lines` parts draw with, if there are some: the module of the lines and each part's own (D182). */
export async function linesReady(me: Parts): Promise<void> {
  const parts = [...me.hosts.editorParts.keys()].filter((part) => linesOf(part));
  if (parts.length > 0) await Promise.all([linesModule(me), ...parts.map((p) => loadLines(me, p))]);
}

/** Loads the module of the lines, once a playground; one that does not load is asked for again. */
function linesModule(me: Parts): Promise<void> {
  me.attach.linesLoading ??= LINES.load().then(
    (module) => {
      me.attach.linesModule = module;
      linesPartsChanged(me);
    },
    (error: unknown) => {
      me.attach.linesMissed = true;
      partMissed(me, undefined, error);
    },
  );
  return me.attach.linesLoading;
}

/** Loads what the features' parts draw with on the rung as it is: a new editor has it in its first frame (D182). */
function partsReady(me: Parts): Promise<unknown> {
  const parts = [...me.hosts.editorParts.keys()];
  return editorRung(me) === "plain"
    ? linesReady(me)
    : Promise.all(parts.map((part) => loadPart(me, part)));
}

/** The lines a part is given, one object for each lines shown (see `guarded`). */
const guards = new WeakMap<CodeLines, CodeLines>();

/**
 * The lines as a part gets them (D152): `hide()` does nothing while the document is foreign, and
 * each line a part hid shows again when it becomes foreign (`linesTrustChanged`), so the reader
 * never runs foreign text they cannot see.
 */
function guarded(me: Parts, lines: CodeLines): CodeLines {
  let given = guards.get(lines);
  if (!given) {
    given = Object.freeze({
      elements: () => lines.elements(),
      hide: (from: number, to: number) => {
        if (trust(me) === "foreign") return () => {};
        const show = lines.hide(from, to);
        const again = () => {
          if (!me.attach.hidden.delete(again)) return;
          show();
        };
        me.attach.hidden.add(again);
        return again;
      },
      number: (line: number) => lines.number(line),
      onChange: (listener: () => void) => lines.onChange(listener),
      describe: (line: number, text: string) => lines.describe(line, text),
    });
    guards.set(lines, given);
  }
  return given;
}

/** The document's text or provenance changed: if it is foreign now, every line a part hid shows again (D152). */
export function linesTrustChanged(me: Parts): void {
  if (me.attach.hidden.size === 0 || trust(me) !== "foreign") return;
  for (const again of [...me.attach.hidden]) again();
}

const sameLines = (a: LinesContext, b: LinesContext): boolean =>
  a.rung === b.rung &&
  a.disabled.size === b.disabled.size &&
  [...a.disabled].every((f) => b.disabled.has(f));

const linesOf = (part: EditorPart) => (Object.hasOwn(part, "lines") ? part.lines : undefined);

/** A part's `lines` module, loaded once; one that does not load is left out until it is asked for again. */
function loadLines(me: Parts, part: EditorPart): Promise<LinesMaker | undefined> {
  let loading = me.attach.loadedLines.get(part);
  if (!loading) {
    loading = Promise.resolve()
      .then(() => linesOf(part)?.load())
      .catch((error: unknown) => {
        me.attach.partsMissed.add(part);
        partMissed(me, part, error);
        return undefined;
      });
    me.attach.loadedLines.set(part, loading);
  }
  return loading;
}

/** Calls a part's disposer; one that throws is said, and the others still run. */
function undo(me: Parts, part: EditorPart, held: LinesHeld): void {
  try {
    held.dispose?.();
  } catch (error) {
    partFailed(me, part, error);
  }
}

/**
 * Brings the lines shown now in line with the features' `lines` parts (D152), as
 * `editorPartsChanged` does the CodeMirror ones: at each mount, change of rung, of the context and
 * of the parts, and when the lines go. A part is called once its module is loaded, with the lines
 * and the context; when either changes, or the part is taken away, its disposer is called first.
 */
export function linesPartsChanged(me: Parts): void {
  const now = linesNow(me);
  const parts = linesParts(me);
  if (parts.length > 0 && !me.attach.linesModule) void linesModule(me);
  for (const [part, held] of me.attach.linesHeld)
    if (
      !now ||
      !parts.includes(part) ||
      held.lines !== now.lines ||
      !sameLines(held.context, now.context)
    ) {
      me.attach.linesHeld.delete(part);
      undo(me, part, held);
    }
  if (!now) return;
  for (const part of parts) {
    if (me.attach.linesHeld.has(part)) continue;
    const mine: LinesHeld = { lines: now.lines, context: now.context, dispose: undefined };
    me.attach.linesHeld.set(part, mine);
    void loadLines(me, part).then((make) => {
      // The lines went, or the part was taken away, while the module loaded.
      if (!make || me.attach.linesHeld.get(part) !== mine) return;
      try {
        mine.dispose = make(mine.lines, mine.context);
      } catch (error) {
        partFailed(me, part, error);
      }
    });
  }
}

/** The editor goes, its text stays: the page's own code shows again (`editor="none"`). */
function dropEditor(me: Parts): void {
  const editor = me.attach.editor;
  if (!editor) return;
  editorIs(me, undefined);
  me.document.code = me.model.code;
  me.attach.editor = undefined;
  me.attach.editorMaking = undefined;
  editor.destroy();
}

export function detach(me: Parts): void {
  me.attach.stopWaiting?.call(me.model);
  me.attach.stopWaiting = undefined;
  const editor = me.attach.editor;
  if (editor) {
    editorIs(me, undefined);
    me.document.code = me.model.code;
  }
  me.attach.editor = undefined;
  me.attach.editorMaking = undefined;
  editor?.destroy();
  me.attach.host = undefined;
  me.attach.editorMissed = undefined;
  watchMissed(me);
  linesPartsChanged(me);
  if (me.session.headless || me.hosts.server?.open()) void syncHeadless(me).catch(() => {});
  editorIs(me, undefined);
  refresh(me);
}

/** What an editor draws as fixed code: the prelude it holds, and the text after the code. */
function fixedFor(me: Parts): { prelude: boolean; after?: string; terminator?: string } {
  const shown = me.options.shown ?? [];
  const after = shown.includes("after") ? me.options.afterCode?.replace(/\n$/, "") : undefined;
  const terminator = me.session.conn?.package.manifest.document?.terminator;
  return {
    prelude: shown.includes("prelude"),
    ...(after ? { after, ...(terminator ? { terminator } : {}) } : {}),
  };
}

export async function needEditor(me: Parts): Promise<EditorAdapter> {
  if (me.attach.editor) return me.attach.editor;
  const host = me.attach.host;
  if (editorRung(me) === "none")
    throw new PlaygroundError("cancelled", 'no editor: this playground has editor="none"');
  if (!host) throw new PlaygroundError("cancelled", "no editor: nothing was attached to show one");
  me.attach.editorMaking ??= makeEditor(me, host).then(
    () => {
      me.attach.editorMissed = undefined;
    },
    (error: unknown) => {
      me.attach.editorMaking = undefined;
      throw noEditor(me, error);
    },
  );
  await me.attach.editorMaking;
  if (!me.attach.editor) throw new PlaygroundError("cancelled", "the editor was detached");
  return me.attach.editor;
}

/** No editor could be made: the state says why, the console too, and it is asked for again. */
function noEditor(me: Parts, cause: unknown): PlaygroundError {
  const error = asError(cause);
  if (me.disposed) return error;
  me.attach.editorMissed = error;
  // Why the package did not come is said by its own state.
  missed(me, me.session.packageError === error ? undefined : error);
  refresh(me);
  return error;
}

/**
 * Asks again for what of the editor did not load (`again.ts`): the editor itself, its features' parts,
 * the lines of the static code, and the colours of an editor that was made without them. Settles once each came
 * or failed.
 */
export function askEditor(me: Parts): Promise<unknown> {
  const { attach } = me;
  const asked: Promise<unknown>[] = [];
  for (const part of attach.partsMissed) {
    attach.loaded.delete(part);
    attach.loadedLines.delete(part);
    attach.linesHeld.delete(part);
  }
  if (attach.linesMissed) attach.linesLoading = undefined;
  const parts = attach.linesMissed || attach.partsMissed.size > 0;
  attach.linesMissed = false;
  attach.partsMissed.clear();
  if (parts) {
    editorPartsChanged(me);
    for (const part of me.hosts.editorParts.keys())
      asked.push(Promise.all([attach.loaded.get(part), attach.loadedLines.get(part)]));
  }
  if (attach.coloursMissed) asked.push(colour(me));
  if (attach.editorMissed && attach.host && editorRung(me) !== "none") {
    attach.editorMissed = undefined;
    asked.push(needEditor(me));
    refresh(me);
  }
  return Promise.allSettled(asked);
}

/** The highlighter for an editor that is about to be made; without it the code has no colours, which is no failure of the editor. */
async function highlighterFor(me: Parts): Promise<Highlighter | undefined> {
  me.attach.coloursMissed = false;
  try {
    return await loadHighlight(me, (me.session.conn as Connection).package);
  } catch (error) {
    if (me.disposed) return undefined;
    me.attach.coloursMissed = true;
    missed(me, asError(error), "the code has no colours until its grammar loads: ");
    return undefined;
  }
}

/** Gives the editor that was made without colours its highlighter, if that comes now. */
async function colour(me: Parts): Promise<void> {
  const { editor } = me.attach;
  const highlighter = isColoured(me) ? await highlighterFor(me) : undefined;
  if (highlighter && editor && me.attach.editor === editor) editor.setHighlighter?.(highlighter);
}

/** `loading`, a part of the framework that an editor needs; its failure names `what`. */
const came = <T>(what: string, loading: Promise<T>): Promise<T> =>
  loading.catch(async (cause: unknown) => {
    throw await whyNotLoaded(what, cause);
  });

async function makeEditor(me: Parts, host: HTMLElement): Promise<void> {
  const gone = () => me.disposed || me.attach.host !== host || editorRung(me) === "none";
  // The `plain` rung's field has no colours: its chunk alone, no highlighter (D120). A site's own
  // editor gets the highlighter at every rung.
  const plain = editorRung(me) === "plain" && !me.attach.adapter;
  const coloured = !plain && isColoured(me);
  // The highlighter's chunk comes with the editor's; the grammar is fetched once the package is known.
  const [createEditor, keyPresser] = await Promise.all([
    me.attach.adapter ??
      came(
        "the editor",
        plain
          ? (EDITORS.plain.load() as Promise<unknown> as Promise<EditorFactory>)
          : EDITORS.codemirror.load(),
      ),
    came("the editor's keys", KEYS.load()),
    // Asked for now, so that it comes beside the editor's; whether it came is asked below.
    coloured ? HIGHLIGHTER.load().catch(() => undefined) : undefined,
    me.session.ready,
    me.document.loaded,
    // A site's own editor may take no part (`extend()`), so nothing is loaded for one ahead.
    installed(me).then(() => (me.attach.adapter ? undefined : partsReady(me))),
  ]);
  if (gone()) {
    me.attach.editorMaking = undefined;
    return;
  }
  // The site's CodeMirror extensions load before the editor is made, on the rungs that are
  // CodeMirror: the editor takes them as it is mounted (D124).
  const rung = editorRung(me);
  const site = rung === "basic" || rung === "full" ? sitePart(me) : undefined;
  if (site) await loadPart(me, site);
  const highlighter = coloured ? await highlighterFor(me) : undefined;
  if (gone()) {
    me.attach.editorMaking = undefined;
    return;
  }
  // The rung went between the browser's field and CodeMirror while the chunks loaded: the editor
  // made is the other one, with the chunks of the rung as it is now.
  if (!me.attach.adapter && plain !== (editorRung(me) === "plain")) return makeEditor(me, host);
  // So for the colours, turned on meanwhile.
  if (!plain && !coloured && isColoured(me)) return makeEditor(me, host);
  const conn = me.session.conn as Connection;
  const l = conn.package;
  const options = me.options;
  const code = me.document.code;
  const prefix = editorPrefix(me);
  const off = turnedOff(me);
  const editor = createEditor({
    host,
    doc: code,
    ...(prefix ? { prefix } : {}),
    // A cell that builds on others gets a toggle line later: keep its place (D106).
    reserve: me.model.dependsOn.length > 0,
    // The parts the page fixes beside the code (D197).
    ...(options.shown?.length ? { fixed: fixedFor(me) } : {}),
    ...(highlighter && isColoured(me) ? { highlighter } : {}),
    language: l.grammar,
    readOnly: readOnly(me),
    ...(options.keymap ? { keymap: options.keymap } : {}),
    ...(wraps(me) ? { wrap: true } : {}),
    ...(off.length > 0 ? { disabled: new Set(off) } : {}),
    ...(options.label === undefined ? {} : { label: options.label }),
    name: l.manifest.name,
    syntax: l.manifest.editor,
    unavailable: () => unavailable(me.state.current),
    onKey: keyPresser(me.model),
    onFocus: () => {
      const { conn: now } = me.session;
      if (options.start === "focus" && now?.state.kind === "idle")
        void me.model.activate().catch(() => {});
    },
    onLocalChange: ({ changes, text, typed, history, note }) => {
      if (history) historyMoved(me);
      if (note) stepped(me, note);
      if (note && changes.length === 0) return;
      // An update of several changes is typing only if each of them is.
      me.document.lastTyped = typed && (me.document.made === undefined || me.document.lastTyped);
      localChange(me, changes, lineFeeds(text), whose(me));
    },
    onChange: ({ text, remote }) => {
      codeChanged(me, lineFeeds(text), remote);
      if (!remote) followEdit(me);
      touched(me);
    },
  });
  if (me.disposed || me.attach.host !== host) {
    editor.destroy();
    return;
  }
  me.attach.editor = editor;
  watchReturn(me);
  // A new editor's history is empty; one of the site's own may have kept what was replaced since.
  if (me.document.replacedForeign) editor.markHistory?.();
  me.attach.editorPlain = plain;
  if (startsApart(conn)) watchTurn(me, host);
  if (options.keymap) void editor.setKeymap?.(options.keymap);
  unseenPrefix(me, prefix);
  if (me.attach.focusQueued) {
    editor.focus(me.attach.focusQueued.at);
    me.attach.focusQueued = undefined;
  }
  editorIs(me, editor);
  if (conn.state.kind === "ready") void connect(me, conn).catch(() => {});
  refresh(me);
}

/**
 * The focus, a key or a press in the editor wakes a language server that sleeps (D240): who left the window with the
 * caret in the code comes back with no focus event. Before the editor's own keys, whose question then waits. The
 * first one that is the reader's own turns to the playground, once they agreed to the site's remote (D249): its
 * text goes there, and its language server is asked for.
 * For each editor, and each engine that comes to one; only a site with a remote needs it.
 */
export function watchReturn(me: Parts): void {
  const { host, editor } = me.attach;
  me.attach.returning?.abort();
  if (!host || !editor || !me.session.conn?.remote.facts) return;
  me.attach.returning = new AbortController();
  const back = (event: Event) => {
    const { conn } = me.session;
    if (!conn?.wake(event)) return;
    refresh(me, true);
    if (conn.state.kind === "ready") void connect(me, conn).catch(() => {});
  };
  const options = { signal: me.attach.returning.signal, capture: true, passive: true };
  for (const type of ["focusin", "keydown", "pointerdown", "click"])
    host.addEventListener(type, back, options);
}

/** How long a pointer rests on the code before it asks for something, in ms: as the editor's own hover. */
const REST_MS = 300;

/**
 * Watches for the reader to turn to the editor, for a language server that starts then (D178):
 * focus, which typing and the editor's keys need; and, once they ran this playground, a pointer
 * that rests on the code. A finger does not rest, it scrolls; and with Save-Data only focus counts.
 */
function watchTurn(me: Parts, host: HTMLElement): void {
  me.attach.watching?.abort();
  const watching = new AbortController();
  me.attach.watching = watching;
  const { signal } = watching;
  const turned = () => {
    watching.abort();
    void turn(me);
  };
  let rest: ReturnType<typeof setTimeout> | undefined;
  const moved = ({ type, pointerType }: PointerEvent) => {
    clearTimeout(rest);
    if (type === "pointermove" && pointerType !== "touch")
      rest = setTimeout(() => {
        const ran = [...me.outputs.outs.values()].some(({ run }) => run?.by === "reader");
        if (ran && !saveData()) turned();
      }, REST_MS);
  };
  signal.addEventListener("abort", () => clearTimeout(rest));
  host.addEventListener("focusin", turned, { signal });
  host.addEventListener("pointermove", moved, { signal });
  host.addEventListener("pointerleave", moved, { signal });
}

/** An editor was made, or there is none: a new one takes the features' parts, and the slots of one that went are let go. */
export function editorIs(me: Parts, editor: EditorAdapter | undefined): void {
  // What was held was the slots of an editor that is gone.
  me.attach.held.clear();
  if (editor) editorPartsChanged(me);
  else {
    me.attach.watching?.abort();
    me.attach.returning?.abort();
    linesPartsChanged(me);
  }
}

export function focus(me: Parts, given: FocusOptions & { at?: "start" | "end" } = {}): void {
  const options = own(given);
  if (me.attach.editor) {
    me.attach.editor.focus(options.at);
    return;
  }
  me.attach.focusQueued = options;
  if (me.attach.host) void needEditor(me).catch(() => {});
}
