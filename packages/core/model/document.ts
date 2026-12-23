/**
 * The model's document (docs/plan.md D137): the code and its hidden parts, who wrote it (D105),
 * the text composed with what features contribute, a change from the editor or the page, and
 * the stored or shared program loaded at the start. The one place of the page that says why a
 * request is made (`makeWhy`, D115): the kernel's connection decides on it.
 */

import { type ChainPart, composeChain, readDocuments, usedDocuments } from "../../data/chain.ts";
import { documentHash, type Prefix } from "../../data/prefix.ts";
import { type By, isReaderPress, type Why, type WhyDocument } from "../../kernel/index.ts";
import { own } from "../../protocol/freeze.ts";
import {
  type ContextFile,
  contextKey,
  type DocumentContext,
  isFilePath,
  PlaygroundError,
} from "../../protocol/index.ts";
import {
  applyTextChanges,
  composeChanges,
  diffText,
  lineFeedChanges,
  type TextChange,
} from "../changes.ts";
import { type DocumentLayout, layoutFrom } from "../code-range.ts";
import { lineFeeds } from "../dedent.ts";
import type { EditorAdapter } from "../editor.ts";
import type { PlaygroundCore } from "../facade.ts";
import { foreignTexts } from "../foreign-texts.ts";
import type { Provenance } from "../storage.ts";
import { linesTrustChanged, needEditor, readOnly, remakeEditor } from "./editor-attach.ts";
import type { StoredSource } from "./core-port.ts";
import type {
  AfterPart,
  CodeChange,
  ComposedDocument,
  DocumentContribution,
  DocumentPart,
  FilePart,
  ResetUndo,
} from "./feature.ts";
import { installed } from "./hosts.ts";
import type { Parts } from "./parts.ts";
import { placeEngine, syncHeadless } from "./session.ts";
import { fire, refresh, touched } from "./state.ts";
import type { PlaygroundOptions } from "./types.ts";

/** The members that hold text of the document, in the options and in what a feature contributes. */
const TEXTS = ["code", "setup", "prelude", "after", "tests", "text"] as const;

/** `given`, a copy the caller may change, with the model's line breaks in each text of the document (D38). */
export function withLineFeeds<T extends object>(given: T): T {
  const texts = given as { [K in (typeof TEXTS)[number]]?: unknown };
  for (const key of TEXTS) {
    const text = texts[key];
    if (typeof text === "string") texts[key] = lineFeeds(text);
  }
  return given;
}

/** What a Reset replaced (D171): the text, whose it was, and what puts the features' part back. */
export interface BeforeReset {
  readonly code: string;
  readonly provenance: Provenance;
  readonly undos: (ResetUndo | Promise<ResetUndo>)[];
}

/**
 * A model's document: the code and its hidden parts, who wrote it, what features add to it. Every
 * text of it has `\n` for each line break (D38), made so where the model is given one: the options,
 * `load`, `applyChanges`, `insertText`, `hidden`, `contributed`, and what an editor says it holds.
 */
export class DocumentState {
  readonly original: string;
  code: string;
  setup: string | undefined;
  prelude: string | undefined;
  tests: string | undefined;
  // The page's cells: this one is found by its id, and what it builds on is the `cells` feature's (D92, D117).
  offCell: (() => void) | undefined;
  declared: (PlaygroundCore | string)[];
  /** The host wrote the code: a stored or shared program never replaces it. */
  hostOwned = false;
  /** Who wrote the code (D105). */
  provenance: Provenance = "page";
  /** Other text took a foreign one's place: an editor's undo may bring it back (`historyMoved`). */
  replacedForeign = false;
  /** Names the writer of this playground's remote changes to `foreignTexts`. */
  readonly remoteWriter = {};
  /** When (`performance.now()`) the composed text or its provenance last changed: a press before it admits nothing (D115). */
  since = 0;
  textKey = "";
  /** The composed text as of the last change and the one before it: the reader's typing carries the admission from one to the other. */
  composed = "";
  lastTyped = false;
  /**
   * The edits since the code was last told, as one set on that code, and the code they made
   * (`CodeChange.changes`): an editor's update may hold several changes.
   */
  made: { readonly changes: readonly TextChange[]; readonly code: string } | undefined;
  /** Stored or shared code is looked up: the editor waits for it. */
  loaded!: Promise<void>;
  nextBy: "host" | undefined;
  /** Who sets the code whole through the editor now (`setCode`): the editor's report is their change. */
  setBy: "host" | "remote" | undefined;
  readonly codeListeners = new Set<(change: CodeChange) => void>();
  readonly contributions = new Set<() => DocumentContribution | undefined>();
  /** An editor takes what the contributions give a moment after it last changed (`prefixSoon`). */
  prefixTimer: ReturnType<typeof setTimeout> | undefined;
  /** Where code may come from at the start: a share link, a store. */
  readonly sources = new Set<StoredSource>();
  edited = false;
  /** What the last Reset replaced, in memory only, while it can be undone (D171). */
  beforeReset: BeforeReset | undefined;
  noted = false;

  constructor(options: PlaygroundOptions) {
    this.original = options.code ?? "";
    this.code = this.original;
    this.setup = options.setup;
    this.prelude = options.prelude;
    this.tests = options.tests;
    this.declared = [...(options.dependsOn ?? [])];
  }
}

/**
 * The composed document's provenance: its most foreign part, `foreign` before `reader` before
 * `page` (D109 row 8, D115). The cells it builds on, the text after the code and the files
 * beside it count (D152), so a page cell that builds on a link's code runs where that code does,
 * and a file the reader changed makes the document theirs, which no autorun runs (D123).
 */
export function trust(me: Parts): Provenance {
  return trustOf(me, contributed(me));
}

/** Every part features contribute, before the code, after it and beside it: what decides with the code. */
const partsOf = (parts: Contributions): readonly Contributed[] => [
  ...parts.before.filter((part) => part.reading !== true),
  ...parts.after,
  ...parts.files,
];

function trustOf(me: Parts, parts: Contributions): Provenance {
  let trust = me.document.provenance;
  if (trust === "foreign") return "foreign";
  for (const part of partsOf(parts)) {
    // A part that does not say who wrote it is foreign (D117).
    const by = part.provenance ?? "foreign";
    if (by === "foreign") return "foreign";
    if (by === "reader") trust = "reader";
  }
  return trust;
}

/** When the composed text, or what goes with it, last changed: the latest over the parts. */
function sinceNow(me: Parts): number {
  let latest = me.document.since;
  for (const part of partsOf(contributed(me))) latest = Math.max(latest, part.since ?? 0);
  return latest;
}

/** What each contributed part says of itself, wherever it sits. */
type Contributed = Pick<DocumentPart, "provenance" | "since">;

/** What features contribute to the document, each part as its own keys say it. */
interface Contributions {
  readonly before: DocumentPart[];
  readonly after: AfterPart[];
  readonly files: FilePart[];
  readonly error?: PlaygroundError;
}

/**
 * Notes that the composed text or its provenance may have changed: `since` becomes now when it
 * did. Gives the text before and after, for the admission the reader's typing carries.
 */
export function trackText(me: Parts): { before: string; after: string } {
  const doc = composedDocument(me);
  // The files go with the text a run evaluates (D152): a change of one is a change of the text.
  const files = contributed(me).files.map((file) => [file.name, file.text]);
  const key = JSON.stringify([doc.text, doc.provenance, files]);
  const before = me.document.composed;
  if (key !== me.document.textKey) {
    me.document.textKey = key;
    me.document.composed = doc.text;
    me.document.since = performance.now();
    // Foreign text hides nothing from the reader who runs it (D152).
    if (doc.provenance === "foreign") linesTrustChanged(me);
  }
  return { before, after: me.document.composed };
}

/** Records who wrote the code now; the snapshot follows. */
export function provenanceIs(me: Parts, provenance: Provenance): void {
  if (me.document.provenance === provenance) return;
  me.document.provenance = provenance;
  trackText(me);
  placeEngine(me);
  touched(me);
}

/**
 * Somebody else's text is in the code, which is `code` now or in a moment (D105): the site's
 * `applyChanges()`, or an editor whose change does not show it is the reader's (D192).
 */
function othersWrote(me: Parts, code: string): void {
  me.document.hostOwned = true;
  foreignTexts.add(code, me.document.remoteWriter);
  provenanceIs(me, "foreign");
  me.session.conn?.admission.dropCarry();
}

/** The last Reset stands (D171): the reader edited, a run starts, or something else set the code. */
export function resetStands(me: Parts): void {
  if (!me.document.beforeReset) return;
  me.document.beforeReset = undefined;
  touched(me);
}

/** The reader typed here: foreign text stays foreign (D115), any other becomes theirs. */
function readerWrote(me: Parts): void {
  if (me.document.provenance !== "foreign") provenanceIs(me, "reader");
}

/**
 * The editor went a step back or forth in its history, one that may bring back what the code held
 * when it was last marked (`markHistory`; without it, any step). In a document that held foreign
 * text that may be any part of it, so the document is foreign again (D115). What the step inserted
 * does not tell: taking text away from the site's code can leave the stranger's.
 */
export function historyMoved(me: Parts): void {
  if (me.document.replacedForeign) provenanceIs(me, "foreign");
}

/** Who may have written a text, the least trusted last. */
const TRUST: readonly Provenance[] = ["page", "reader", "foreign"];

/**
 * Makes `given`, which `stated` wrote, the code: a load, by the site or from a store or a link, and
 * `reset()`. `write`: see `setCode`. At no moment is a text called more trusted than it is: less
 * trust is said before the write, more after it, and only if the model holds the text then. An
 * editor may throw, or an extension of the site's may filter the change: the old text stays what it
 * was. A foreign text is remembered as it is given and as it is when it is replaced, since an undo
 * or the site may bring it back. With nothing stated, one of those is foreign: a site's tabs or undo
 * button read it and set it again (D115). Any other text is the site's. `said`: somebody says now
 * whose it is; an undo only puts back what was said (D171), which another playground's link may have
 * contradicted since, so it takes no text out of the page's foreign ones.
 */
export function load(
  me: Parts,
  by: "host" | "remote",
  given: string,
  stated: Provenance | undefined,
  write?: (editor: EditorAdapter) => void,
  said = true,
): void {
  const next = lineFeeds(given);
  const was = me.document.provenance;
  resetStands(me);
  if (was === "foreign") foreignTexts.add(me.model.code);
  const provenance = stated ?? (foreignTexts.has(next) ? "foreign" : "page");
  // Before the write: the editor may hold the text another way.
  if (provenance === "foreign") foreignTexts.add(next);
  else if (said) foreignTexts.delete(next);
  me.session.conn?.admission.dropCarry();
  if (TRUST.indexOf(provenance) > TRUST.indexOf(was)) provenanceIs(me, provenance);
  setCode(me, by, next, write);
  if (me.model.code !== next) return;
  if (was === "foreign") {
    me.document.replacedForeign = true;
    me.attach.editor?.markHistory?.();
  }
  provenanceIs(me, provenance);
}

/**
 * Makes `text`, which `provenance` wrote, the code, one undo step in an editor that has undo. The
 * page hears it as the reader's change when `by` is their press, so what it bound to the code
 * follows (D118), else as the site's. For the document it is a load either way: no edit, and no
 * reason to call the text the reader's. `said`: see `load`.
 */
function replaceCode(
  me: Parts,
  text: string,
  provenance: Provenance,
  said: boolean,
  by: By | undefined,
): void {
  const was = me.model.code;
  me.document.nextBy = isReaderPress(by) ? undefined : "host";
  try {
    load(me, "host", text, provenance, (editor) => editor.setText(text), said);
    // With no editor to report it.
    const now = me.model.code;
    if (!me.attach.editor && now !== was) {
      localChange(me, diffText(was, now), now, me.document.nextBy ?? "reader");
      me.document.made = undefined;
    }
  } finally {
    me.document.nextBy = undefined;
  }
}

/** Makes the site's own text the code, for `reset()`: the site says that it wrote it. */
export function resetCode(me: Parts, by?: By): void {
  replaceCode(me, me.document.original, "page", true, by);
}

/**
 * Makes `text` the code for a control that puts a text in or back (D171): `whose` is what was kept
 * beside the text. That is no new word on who wrote it, so a text that the page holds as foreign
 * stays so everywhere else.
 */
export function putText(me: Parts, text: string, whose: Provenance, by?: By): void {
  replaceCode(me, text, whose, false, by);
}

/**
 * Replaces the code by a text the reader asked for (`CorePort.replace`), and gives what puts the
 * text it replaced back. Who wrote the document is said again as it is: a foreign one stays foreign.
 * The text can only make it less trusted: a stranger's that the site hands on as its own is foreign
 * still (`foreignTexts`). As after an edit of the reader's, a program that is still looked up does
 * not take its place.
 */
export function replaceForReader(
  me: Parts,
  text: string,
  by?: By,
): ((by?: By) => boolean) | undefined {
  const { code } = me.model;
  const { provenance } = me.document;
  const put = (next: string, whose: Provenance, by?: By): boolean => {
    if (me.disposed || readOnly(me)) return false;
    putText(me, next, whose, by);
    if (me.model.code !== next) return false;
    me.document.edited = true;
    touched(me);
    return true;
  };
  return put(text, foreignTexts.has(text) ? "foreign" : provenance, by)
    ? (by) => put(code, provenance, by)
    : undefined;
}

export function loadText(
  me: Parts,
  text: string,
  options: { provenance?: "page" | "foreign" } = {},
): void {
  const next = String(text);
  const as = own(options).provenance;
  if (as !== undefined && as !== "page" && as !== "foreign")
    throw new TypeError(
      `loadText(text, { provenance }): "page" or "foreign", not ${JSON.stringify(as)}`,
    );
  me.document.hostOwned = true;
  load(me, "host", next, as);
}

/**
 * Makes `next` the code, set by `by` (`host`: the site; `remote`: a link, a store, a
 * collaborator). With an editor, `write` puts it there (by default as a remote change) and the
 * editor's report tells the code's listeners; without one, the model does. Either way they hear
 * it once, from the model.
 */
export function setCode(
  me: Parts,
  by: "host" | "remote",
  next: string,
  write: (editor: EditorAdapter) => void = (editor) =>
    editor.applyRemote(diffText(editor.text(), next)),
): void {
  const editor = me.attach.editor;
  if (!editor) {
    if (next === me.document.code) return;
    me.document.code = next;
    documentChanged(me, by);
    return;
  }
  const was = me.document.setBy;
  me.document.setBy = by;
  try {
    write(editor);
  } finally {
    me.document.setBy = was;
  }
}

/** The hidden parts changed: an editor holds them in its document, so it is made again. */
export function hidden(
  me: Parts,
  given: { setup?: string | undefined; prelude?: string | undefined },
): void {
  const parts = withLineFeeds({ ...given });
  if ("setup" in parts) me.document.setup = parts.setup;
  if ("prelude" in parts) me.document.prelude = parts.prelude;
  remakeEditor(me);
  refresh(me);
}

export function documentLayout(me: Parts): DocumentLayout {
  return layoutFrom(
    me.model,
    me.session.conn?.package.manifest.document?.terminator,
    composedDocument(me).usesLines,
  );
}

/**
 * What the document is made of: the parts features put before the reader's own (the cells it
 * builds on), after it (hidden text) and beside it (files), each with who wrote it, and the error
 * that keeps them from joining.
 */
export function contributed(me: Parts): Contributions {
  const before: DocumentPart[] = [];
  const after: AfterPart[] = [];
  const files: FilePart[] = [];
  let error: PlaygroundError | undefined;
  for (const contribute of me.document.contributions) {
    const given = contribute();
    if (given === undefined) continue;
    // Own keys only, of the contribution and of each part: a `before`, `provenance`, `since` or
    // `setup` on `Object.prototype` adds no part and says nothing of one (D115).
    const { before: b = [], after: a = [], files: f = [], error: failed } = own(given);
    before.push(...b.map((part) => withLineFeeds(own(part))));
    after.push(...a.map((part) => withLineFeeds(own(part))));
    files.push(...f.map((part) => withLineFeeds(own(part))));
    error ??= failed;
  }
  return { before, after, files, ...(error ? { error } : {}) };
}

/** The `after` parts' texts as one, in order: what follows the reader's code; none without any. */
function afterText(parts: readonly AfterPart[]): string | undefined {
  const texts = parts.map((part) => String(part.code).replace(/\n$/, "")).filter((t) => t !== "");
  return texts.length > 0 ? texts.join("\n") : undefined;
}

/** The parts in order, the reader's own last with the text after it, as the composition reads them. */
function composable(me: Parts, parts: Contributions = contributed(me)): ChainPart[] {
  return [
    ...parts.before.map((p) => ({
      setup: p.setup,
      prelude: p.prelude,
      code: p.code,
      ...(p.reading === true ? { reading: true } : {}),
    })),
    {
      setup: me.document.setup,
      prelude: me.document.prelude,
      code: me.document.code,
      after: afterText(parts.after),
    },
  ];
}

/**
 * The text a run evaluates (D145): the composed document without the parts that ran in this run's
 * environment already (`inSession`, for an output that `keeps` a session) and the parts for
 * reading (D201), its `firstLine` counted in that text. None when no part is left out: the run
 * evaluates the composed document.
 */
export function runDocument(
  me: Parts,
  keeps: boolean,
): { text: string; firstLine: number } | undefined {
  const parts = contributed(me);
  // A part for reading is in no run; one that ran in the session is left out of its runs only.
  const out = (part: DocumentPart) => part.reading === true || (keeps && part.inSession === true);
  if (!parts.before.some(out)) return undefined;
  const left = { ...parts, before: parts.before.filter((part) => !out(part)) };
  const { text, firstLine } = composeChain(composable(me, left), me.session.conn?.package.manifest);
  return { text, firstLine };
}

/** The worker feature that takes the files beside the code and the text after it as context (D152). */
const FILES = "files";

/**
 * What a run sends as context beside the document of the roles a foreign document's admission
 * covers (D145, D152), in order: the text it evaluates in its session (`sent`, the role
 * `document`), then, for a worker that names the feature `files`, each file and the text after the
 * code. `admitted` is their texts, which the run's `Why` names: the reader's press admits them with
 * the document, and a run that sends other text is refused.
 */
/**
 * A file's name as a run sends it: a relative path (`isFilePath`, D96, D152). One that is absolute,
 * climbs out with `..`, holds a backslash or NUL, or is longer than 256 characters is refused, so a
 * worker that resolves it in its own directory stays there.
 */
function fileName(name: string): string {
  if (!isFilePath(name))
    throw new PlaygroundError(
      "protocol",
      `a file beside the code has a name that is no relative path: ${JSON.stringify(name)}`,
    );
  return name;
}

export function runContext(
  me: Parts,
  sent: { text: string } | undefined,
): { context: ContextFile[]; admitted: string[] | undefined } {
  const takes = names(me, FILES);
  const text = sent ? [{ name: "run", text: sent.text, role: "document" as const }] : [];
  const files = beside(me);
  if (takes) for (const { name, role } of files) if (role === "file") fileName(name);
  // A run evaluates the files its worker was told with the document too (D179).
  const admitted = takesFiles(me) ? [...text, ...files] : text;
  return {
    context: takes ? admitted : text,
    admitted: admitted.length > 0 ? admitted.map(contextKey) : undefined,
  };
}

/** What goes beside the document, as a run sends it: the files, and the hidden text after the code. */
function beside(me: Parts): ContextFile[] {
  const parts = contributed(me);
  const after = afterText(parts.after);
  return [
    ...parts.files.map((file) => ({
      name: String(file.name),
      text: String(file.text),
      role: "file" as const,
    })),
    ...(after === undefined ? [] : [{ name: "after", text: after, role: "after" as const }]),
  ];
}

/** The same as an admission names it (`Why`): what a press admits for a check, and a sync says it sends. */
export const besideKeys = (me: Parts): string[] => beside(me).map(contextKey);

/** The worker feature that asks for the files with the document's text (D179). */
const CONTEXT = "documentContext";

const names = (me: Parts, feature: string): boolean =>
  me.session.conn?.negotiated.worker.includes(feature) === true;

/** Whether the worker is sent the files beside the code, with a run or with the document's text. */
export const takesFiles = (me: Parts): boolean => names(me, FILES) || names(me, CONTEXT);

/**
 * What goes with `text`, the document as it is about to be told (D179); none where no worker asks.
 * An editor's text may still have the hidden text before the code as it was a moment ago
 * (`prefixSoon`): the code starts where the text's own end says. A file with a bad name is left
 * out: a run refuses it.
 */
export function documentContext(me: Parts, text: string): DocumentContext | undefined {
  if (!names(me, CONTEXT)) return undefined;
  const doc = composedDocument(me);
  const rest = doc.text.slice(doc.codeStart);
  const codeStart = text.endsWith(rest)
    ? text.length - rest.length
    : Math.min(doc.codeStart, text.length);
  return {
    firstLine: text.slice(0, codeStart).split("\n").length - 1,
    codeStart,
    afterLength: doc.text.length - doc.codeEnd,
    files: beside(me)
      .filter(({ name, role }) => role === "file" && isFilePath(name))
      .map(({ name, text }) => ({ name, text })),
  };
}

export function composedDocument(me: Parts): ComposedDocument {
  const parts = contributed(me);
  const manifest = me.session.conn?.package.manifest;
  const composed = composeChain(composable(me, parts), manifest);
  // What a part for reading says is no change of what runs: it is not in the hash (D201).
  const run = parts.before.some((part) => part.reading === true)
    ? composeChain(
        composable(me, { ...parts, before: parts.before.filter((part) => part.reading !== true) }),
        manifest,
      )
    : composed;
  return {
    ...composed,
    hash: documentHash(run.text),
    provenance: trustOf(me, parts),
  };
}

/** What an editor holds before the code: the used cells' documents, the setup and the prelude (D49, D92). */
export function editorPrefix(me: Parts): Prefix | undefined {
  const manifest = me.session.conn?.package.manifest;
  const uses = usedDocuments(composable(me), manifest);
  const reads = readDocuments(composable(me), manifest);
  if (!me.document.setup && !me.document.prelude && uses.length === 0 && reads.length === 0)
    return undefined;
  const terminator = manifest?.document?.terminator;
  return {
    ...(uses.length > 0 ? { uses } : {}),
    ...(reads.length > 0 ? { reads } : {}),
    ...(me.document.setup ? { setup: me.document.setup.replace(/\n$/, "") } : {}),
    ...(me.document.prelude ? { prelude: me.document.prelude.replace(/\n$/, "") } : {}),
    ...(terminator ? { terminator } : {}),
  };
}

/** How long after what features put before the code last changed an editor takes it; a run does not wait. */
const QUIET_MS = 300;

/**
 * What features put before the code changed: an editor takes it in place a moment after the last
 * change, as it holds that text (a dependency that is typed in moves each time, D92), and a run
 * at once (`prefixNow`).
 */
export function prefixSoon(me: Parts): void {
  clearTimeout(me.document.prefixTimer);
  me.document.prefixTimer = me.attach.editor
    ? setTimeout(() => prefixNow(me), QUIET_MS)
    : undefined;
}

/** The editor takes what features put before the code now, if it has not yet: the language server reads the document from it. */
export function prefixNow(me: Parts): void {
  if (me.document.prefixTimer === undefined) return;
  clearTimeout(me.document.prefixTimer);
  me.document.prefixTimer = undefined;
  if (me.disposed) return;
  me.attach.editor?.setPrefix(editorPrefix(me) ?? {});
  refresh(me);
}

/** The code changed with no editor to report it: a call of the site's, or a remote source's. */
function documentChanged(me: Parts, by: "host" | "remote"): void {
  codeIs(me, me.document.code, by, "model", me.document.made?.changes);
  touched(me);
  void syncHeadless(me).catch(() => {});
}

export function applyChanges(
  me: Parts,
  given: readonly TextChange[],
  options: { as?: "host" | "reader" } = {},
): void {
  const changes = lineFeedChanges(me.model.code, given);
  // The caller's own key: an `as` on `Object.prototype` makes no collaborator's change the reader's.
  if (own(options).as === "reader") {
    // A server's edit or the site's call for the reader: not typing, so no admission follows it.
    readerWrote(me);
    me.session.conn?.admission.dropCarry();
    me.document.nextBy = "host";
    if (me.attach.editor) me.attach.editor.applyLocal(changes);
    else {
      // What the editor's change would do, but the live outputs, which follow the editor alone:
      // the event, the document and its time, the code's listeners, the snapshot, and the
      // language server, which the editor's session would tell.
      const code = applyTextChanges(me.document.code, changes);
      localChange(me, changes, code, "host");
      codeChanged(me, code, false);
      touched(me);
      void syncHeadless(me).catch(() => {});
    }
    me.document.nextBy = undefined;
    return;
  }
  me.document.hostOwned = true;
  const next = applyTextChanges(me.document.code, changes);
  if (changes.length > 0) othersWrote(me, next);
  // Told with the change, whether an editor reports it or not (`CodeChange.changes`).
  me.document.made = { changes, code: next };
  setCode(me, "remote", next, (editor) => editor.applyRemote(changes));
  me.document.made = undefined;
}

export async function insertText(
  me: Parts,
  text: string,
  options: { at?: "cursor" | "end" } = {},
): Promise<boolean> {
  const editor = await needEditor(me);
  me.document.nextBy = "host";
  try {
    return editor.insert(lineFeeds(String(text)), own(options).at ?? "end");
  } finally {
    me.document.nextBy = undefined;
  }
}

/** Tells the page of a change that is not its own write: the reader's, `insertText()`'s, text from elsewhere. */
export function localChange(
  me: Parts,
  changes: TextChange[],
  code: string,
  by: "reader" | "host",
): void {
  // Frozen, the changes copied: a listener on the model (a feature's) runs before the element
  // reads the event, and must not rewrite who made the change or what the code is.
  const frozen = Object.freeze(changes.map((change) => Object.freeze({ ...change })));
  const { made } = me.document;
  me.document.made = {
    changes: made ? composeChanges(made.changes, frozen, code) : frozen,
    code,
  };
  fire(me, "playground-change", Object.freeze({ changes: frozen, code, by }));
}

/** The text `changes` make of `code`, or none if they are not a set on it. */
function madeFrom(code: string, changes: readonly TextChange[]): string | undefined {
  try {
    return applyTextChanges(code, changes);
  } catch {
    return undefined;
  }
}

/**
 * The editor's text changed: the document takes it, and says who wrote it. The caller tells the
 * listeners (`touched`) once what follows an edit has started (`followEdit`, `./outputs.ts`).
 * `remote`: not the reader's edit: a write of the model's, the prefix's, which leaves the code, or
 * text from elsewhere, which an extension of the site's or the site's own editor put there (D192).
 * The page hears of that one, as of what `insertText()` writes: a value it bound to the code follows.
 */
export function codeChanged(me: Parts, code: string, remote: boolean): void {
  const was = me.document.code;
  const elsewhere = remote && me.document.setBy === undefined && code !== was;
  if (elsewhere) othersWrote(me, code);
  me.document.code = code;
  const { made } = me.document;
  me.document.made = undefined;
  // The edits, only if they are the whole way from the code told last to this one.
  const edits =
    made?.code === code && madeFrom(was, made.changes) === code ? made.changes : undefined;
  const typed = me.document.lastTyped && me.document.nextBy !== "host";
  me.document.lastTyped = false;
  const { before, after } = trackText(me);
  const set = me.document.setBy;
  if (set !== undefined || remote) {
    // The code set whole (`setCode`): its listeners hear it once, as the setter's, with the edits of
    // a collaborator's change.
    const told = elsewhere ? diffText(was, code) : set === "remote" ? edits : undefined;
    if (code !== was) codeIs(me, code, set ?? "remote", "model", told);
    if (elsewhere) {
      localChange(me, diffText(was, code), code, "host");
      me.document.made = undefined;
    }
    return;
  }
  me.document.edited = true;
  // The reader's own typing, pasting or fix makes the code theirs, unless it is foreign: a
  // foreign document stays foreign through edits (D115). Typing after their first press
  // carries the admission to the new text; any other edit stops it. The site's
  // `insertText()` does not make the code theirs (D105). A foreign text back whole, and not
  // typed, is foreign whoever put it there: an editor that does not report its history
  // (`historyMoved`), or an undo of the site's own. Where none was replaced, the text the page gave
  // this playground is not, though a link to another may hold it too.
  const { replacedForeign, original } = me.document;
  if (!typed && (replacedForeign || code !== original) && foreignTexts.has(code))
    provenanceIs(me, "foreign");
  else if (me.document.nextBy !== "host") readerWrote(me);
  if (typed) me.session.conn?.admission.carry(before, after);
  else me.session.conn?.admission.dropCarry();
  codeIs(me, code, me.document.nextBy === "host" ? "host" : "reader", "editor", edits);
}

/**
 * Looks up the code the page's share link and the store hold (the `share` and `storage`
 * features) and takes it unless the host wrote or the reader edited; `force`: only the store
 * is asked, and what it holds replaces the code whatever happened. True if there was some.
 * A read-only playground takes none: its code is the site's text (D117).
 */
export async function loadStored(me: Parts, force = false): Promise<boolean> {
  const options = me.options;
  try {
    await me.session.ready;
  } catch {
    return false;
  }
  await installed(me);
  const l = me.session.conn;
  // Disposed before the package was in: nothing to look up.
  if (!l) return false;
  const names = new Set([options.language, l.package.manifest.id, ...l.package.manifest.aliases]);
  let found: { text: string; provenance: Provenance; input?: unknown } | undefined;
  for (const source of [...me.document.sources].sort((a, b) => a.rank - b.rank)) {
    found = await source.lookup(names, force);
    if (found) break;
  }
  if (!found || me.disposed) return false;
  if (readOnly(me)) {
    ignored(me);
    return false;
  }
  if (!force && (me.document.hostOwned || me.document.edited)) return true;
  // What the sources gave is the code now: the reader has not edited it yet.
  me.document.edited = false;
  load(me, "remote", found.text, found.provenance);
  // The reader's input that came with it (D91).
  me.model.installed("input")?.take(found.input);
  touched(me);
  return true;
}

/**
 * Makes `text` the code, as the page's own: what a storage key starts with when nothing is kept
 * under it. The site did not write it, so a stored program may still replace it. A read-only
 * playground ignores it, as it does the store.
 */
export function fallbackText(me: Parts, text: string): void {
  if (readOnly(me)) {
    ignored(me);
    return;
  }
  me.document.edited = false;
  load(me, "host", text, "page");
  touched(me);
}

/** Says once that `share` and `storage` are ignored because the playground is read-only (D117). */
function ignored(me: Parts): void {
  if (me.document.noted) return;
  me.document.noted = true;
  console.info(
    "paidia: a read-only playground ignores `share` and `storage`: it always shows the site's text",
  );
}

/**
 * Why the model asks its connection (D105): who asks, about the document as it is when the kernel
 * looks. `context` holds the texts a run sends beside it of the roles admission covers (the run's
 * own text, D145), in order: the reader's press admits them with the document.
 */
export function makeWhy(me: Parts, by: By | "auto", context?: readonly string[]): Why {
  return {
    // An output that follows the code is the site's own call: it runs what the reader admitted.
    by: by === "auto" ? "host" : by,
    get document(): WhyDocument {
      return whyDocument(me, context);
    },
  };
}

function whyDocument(me: Parts, context: readonly string[] | undefined): WhyDocument {
  return {
    // The composed document's most foreign part decides: a cell that builds on foreign code runs that code too (D92, D115).
    provenance: trust(me),
    since: sinceNow(me),
    text: composeChain(composable(me), me.session.conn?.package.manifest).text,
    ...(context === undefined ? {} : { context: [...context] }),
  };
}

/** Tells the features' code listeners. */
function codeIs(
  me: Parts,
  code: string,
  by: CodeChange["by"],
  from: CodeChange["from"],
  changes?: readonly TextChange[],
): void {
  resetStands(me);
  const edits = changes && Object.freeze(changes.map((edit) => Object.freeze({ ...edit })));
  const change: CodeChange = Object.freeze({
    code,
    by,
    from,
    ...(edits ? { changes: edits } : {}),
  });
  for (const listener of [...me.document.codeListeners]) listener(change);
}
