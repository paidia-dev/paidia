/**
 * The model's editor (docs/plan.md D114, D120, D137): `attach()` and `detach()`, the rung the
 * options ask for, the adapter made for it (each a dynamic import), read-only, `edit()`, and
 * `tokens()` with the highlighter it loads.
 */

import { type Connection, settings, siteSettings } from "../../kernel/index.ts";
import { PlaygroundError } from "../../protocol/index.ts";
import type { EditorAdapter, EditorFactory } from "../editor.ts";
import type { Highlighter, Token } from "../highlight.ts";
import { codeChanged, editorPrefix, localChange } from "./document.ts";
import { asError } from "./errors.ts";
import { installed } from "./hosts.ts";
import type { Parts } from "./parts.ts";
import { connect, syncHeadless } from "./session.ts";
import { refresh, touched } from "./state.ts";
import type { EditorRung, LoadMode } from "./types.ts";

/** A model's editor: the host element, the adapter, the highlighter. */
export class AttachState {
  // The editor.
  host: HTMLElement | undefined;
  editor: EditorAdapter | undefined;
  /** The site's own editor (`attach(host, { editor })`), else the built-in CodeMirror one. */
  adapter: EditorFactory | undefined;
  /** The editor made is the `plain` rung's field (D120), not CodeMirror: a change of rung between them makes it again. */
  editorPlain = false;
  editorMaking: Promise<void> | undefined;
  /** The highlighter of the package being used, once its chunk, grammar and patterns are there (D112, D121). */
  highlighter: Highlighter | undefined;
  highlighting: Promise<Highlighter> | undefined;
  /** The package `highlighting` is for: a package's grammar source is one function for its entry. */
  highlightingFor: unknown;
  focusQueued: (FocusOptions & { at?: "start" | "end" }) | undefined;
  stopWaiting: (() => void) | undefined;
}

/** An editor holds the hidden parts in its document: a new one is made with the code as it is. */
export function remakeEditor(me: Parts): void {
  const host = me.attach.host;
  if (me.attach.editor && host) {
    me.document.code = me.attach.editor.text();
    me.model.detach();
    void me.model.attach(host);
  }
}

/** The `full` rung (D114): the editor has the language server, and so does a model without one. */
export function editorRung(me: Parts): EditorRung {
  return me.options.editor ?? "full";
}

/** Read-only, or with no editor to type in (the `none` rung implies it, D114). */
export function readOnly(me: Parts): boolean {
  return (me.options.readOnly ?? false) || me.options.editor === "none";
}

export function edit(me: Parts, options: { editor?: EditorRung } = {}): void {
  const fallback = settings().defaults.editor;
  const raised =
    options.editor ?? (fallback === undefined || fallback === "none" ? "full" : fallback);
  me.model.update(
    editorRung(me) === "none" ? { readOnly: false, editor: raised } : { readOnly: false },
  );
}

export function tokens(me: Parts): Token[] {
  const l = me.session.conn?.package;
  if (!l) return [];
  if (!me.attach.highlighter || me.attach.highlightingFor !== l.grammarSource) {
    void loadHighlight(me, l).then(
      () => touched(me),
      () => {},
    );
    return [];
  }
  return me.attach.highlighter
    .tokenize(l.grammar, me.model.code)
    .filter((t) => t.classes !== "" && t.to > t.from);
}

export function attach(
  me: Parts,
  host: HTMLElement,
  options: { defer?: boolean; editor?: EditorFactory } = {},
): Promise<void> {
  if (options.editor) me.attach.adapter = options.editor;
  if (me.attach.host !== host) {
    if (me.attach.editor) me.model.detach();
    me.attach.host = host;
  }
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
  for (const client of me.hosts.clients) client.rung?.(rung, me.session.conn);
  const conn = me.session.conn;
  if (rung === "full" && conn?.state.kind === "ready") void connect(me, conn).catch(() => {});
  refresh(me);
}

/** The editor goes, its text stays: the page's own code shows again (`editor="none"`). */
function dropEditor(me: Parts): void {
  const editor = me.attach.editor;
  if (!editor) return;
  editorIs(me, undefined);
  me.document.code = editor.text();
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
    me.document.code = editor.text();
  }
  me.attach.editor = undefined;
  me.attach.editorMaking = undefined;
  editor?.destroy();
  me.attach.host = undefined;
  if (me.session.headless || [...me.hosts.clients].some((client) => client.open?.()))
    void syncHeadless(me).catch(() => {});
  editorIs(me, undefined);
  refresh(me);
}

export async function needEditor(me: Parts): Promise<EditorAdapter> {
  if (me.attach.editor) return me.attach.editor;
  const host = me.attach.host;
  if (editorRung(me) === "none")
    throw new PlaygroundError("cancelled", 'no editor: this playground has editor="none"');
  if (!host) throw new PlaygroundError("cancelled", "no editor: nothing was attached to show one");
  me.attach.editorMaking ??= makeEditor(me, host);
  await me.attach.editorMaking;
  if (!me.attach.editor) throw new PlaygroundError("cancelled", "the editor was detached");
  return me.attach.editor;
}

/** The package's highlighter: the chunk, then the grammar, which nothing fetched before this. */
function loadHighlight(me: Parts, l: Connection["package"]): Promise<Highlighter> {
  if (!me.attach.highlighting || me.attach.highlightingFor !== l.grammarSource) {
    me.attach.highlightingFor = l.grammarSource;
    me.attach.highlighter = undefined;
    const making = import("../highlight.ts")
      .then((m) => m.highlighterOf(l))
      .then((highlighter) => {
        if (me.attach.highlightingFor === l.grammarSource) me.attach.highlighter = highlighter;
        return highlighter;
      });
    me.attach.highlighting = making;
    // A failure is tried again at the next call, not remembered.
    making.catch(() => {
      if (me.attach.highlighting === making) me.attach.highlighting = undefined;
    });
  }
  return me.attach.highlighting;
}

async function makeEditor(me: Parts, host: HTMLElement): Promise<void> {
  const gone = () => me.disposed || me.attach.host !== host || editorRung(me) === "none";
  // The `plain` rung's field has no colours: its chunk alone, no highlighter (D120). A site's own
  // editor gets the highlighter at every rung.
  const plain = editorRung(me) === "plain" && !me.attach.adapter;
  // The highlighter's chunk comes with the editor's; the grammar is fetched once the package is known.
  const [createEditor] = await Promise.all([
    me.attach.adapter ??
      (plain
        ? import("../editor/plain.ts").then((m) => m.createPlainEditor as unknown as EditorFactory)
        : import("../editor.ts").then((m) => m.createEditor)),
    plain ? undefined : import("../highlight.ts"),
    me.session.ready,
    me.document.loaded,
    installed(me),
  ]).catch((e) => {
    me.attach.editorMaking = undefined;
    throw asError(e);
  });
  if (gone()) {
    me.attach.editorMaking = undefined;
    return;
  }
  // The site's CodeMirror extensions, for the editor that is CodeMirror (D124).
  const extensions =
    plain || me.attach.adapter
      ? []
      : await import("../editor.ts").then((m) =>
          m.siteExtensions(me.options.editorExtensions, siteSettings.editorExtensions),
        );
  const highlighter = plain
    ? (undefined as never)
    : await loadHighlight(me, (me.session.conn as Connection).package).catch((e) => {
        me.attach.editorMaking = undefined;
        throw asError(e);
      });
  if (gone()) {
    me.attach.editorMaking = undefined;
    return;
  }
  const conn = me.session.conn as Connection;
  const l = conn.package;
  const options = me.options;
  const code = me.document.code;
  const prefix = editorPrefix(me);
  const editor = createEditor({
    host,
    doc: code,
    ...(prefix ? { prefix } : {}),
    // A cell that builds on others gets a toggle line later: keep its place (D106).
    reserve: me.document.declared.length > 0,
    highlighter,
    language: l.grammar,
    readOnly: readOnly(me),
    ...(options.keymap ? { keymap: options.keymap } : {}),
    label: options.label ?? `${l.manifest.name} code`,
    ...(l.manifest.editor?.indentUnit ? { indent: l.manifest.editor.indentUnit } : {}),
    ...(l.manifest.editor?.wordChars ? { wordChars: l.manifest.editor.wordChars } : {}),
    ...(options.disable ? { disable: options.disable } : {}),
    ...(extensions.length > 0 ? { extensions } : {}),
    unavailable: () =>
      me.state.current.server === "none"
        ? "This language has no language server."
        : me.state.current.server === "starting"
          ? "The language server is starting."
          : "Nothing yet: the language server is not started.",
    onRun: (event) => void me.model.run(undefined, { by: event ?? "host" }).catch(() => {}),
    onHover: (position) => {
      for (const client of me.hosts.clients) client.hover?.(position);
    },
    ...(options.start === "focus"
      ? {
          onFocus: () => {
            if (me.session.conn?.state.kind === "idle") void me.model.activate().catch(() => {});
          },
        }
      : {}),
    onLocalChange: (changes, text, typed) => {
      me.document.lastTyped = typed;
      localChange(me, changes, text, me.document.nextBy ?? "reader");
    },
    onChange: (text, remote) => codeChanged(me, text, remote),
  });
  if (me.disposed || me.attach.host !== host) {
    editor.destroy();
    return;
  }
  me.attach.editor = editor;
  me.attach.editorPlain = plain;
  if (options.keymap) void editor.setKeymap(options.keymap);
  if (me.attach.focusQueued) {
    editor.focus(me.attach.focusQueued.at);
    me.attach.focusQueued = undefined;
  }
  editorIs(me, editor);
  if (conn.state.kind === "ready") void connect(me, conn).catch(() => {});
  refresh(me);
}

/** The features that follow the editor hear that one was made, or that there is none. */
export function editorIs(me: Parts, editor: EditorAdapter | undefined): void {
  for (const client of me.hosts.clients) client.editor?.(editor, me.session.conn);
}

export function focus(me: Parts, options: FocusOptions & { at?: "start" | "end" } = {}): void {
  if (me.attach.editor) {
    me.attach.editor.focus(options.at);
    return;
  }
  me.attach.focusQueued = options;
  if (me.attach.host) void needEditor(me).catch(() => {});
}
