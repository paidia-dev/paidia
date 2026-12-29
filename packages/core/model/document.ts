/**
 * The model's document (docs/plan.md D137): the code and its hidden parts, who wrote it (D105),
 * the text composed with what features contribute, a change from the editor or the page, and
 * the stored or shared program loaded at the start. The one place of the page that says why a
 * request is made (`makeWhy`, D115): the kernel's connection decides on it.
 */

import { type ChainPart, composeChain, readDocuments, usedDocuments } from "../../data/chain.ts";
import { documentHash, madeOf, type Prefix } from "../../data/prefix.ts";
import { type By, isReaderPress, type Why, type WhyDocument } from "../../kernel/index.ts";
import { own } from "../../protocol/freeze.ts";
import {
  type DocumentContext,
  fileKey,
  filesThatFit,
  isFilePath,
  pathClash,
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
import type { EditorAdapter, HistoryNote } from "../editor.ts";
import { fieldsOf } from "../fields.ts";
import { foreignTexts } from "../foreign-texts.ts";
import { isSame, type Opened, type OpenedStep } from "../opened.ts";
import type { Provenance } from "../storage.ts";
import { linesTrustChanged, needEditor, readOnly } from "./editor-attach.ts";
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
import { settingsNow } from "./outputs.ts";
import { placeEngine, syncHeadless } from "./session.ts";
import { fire, refresh, touched } from "./state.ts";
import type { PlaygroundOptions } from "./types.ts";

/** The members that hold text of the document, in the options and in what a feature contributes. */
const TEXTS = ["code", "setup", "prelude", "afterCode", "tests", "text"] as const;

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
  /** `DocumentState.byEdit` of the text. */
  readonly byEdit: boolean;
  readonly opened: Opened;
  readonly undos: (ResetUndo | Promise<ResetUndo>)[];
}

/**
 * A model's document: the code, who wrote it, what features add to it; its hidden parts are options.
 * Every text of it has `\n` for each line break (D38), made so where the model is given one: the
 * options and their changes, `load`, `applyChanges`, `insertText`, `contributed`, and what an editor
 * says it holds.
 */
export class DocumentState {
  /** The page's text, which Reset brings back: the option `code`, until `update()` gives another (`pageCode`). */
  original: string;
  code: string;
  /** What the code is: changed with it, and before anything hears of the change (D263). */
  opened: Opened = {};
  /** How many programs took the place of the one before past the editor's history: a step from before says nothing of this one. */
  loads = 0;
  // The page's cells: this one is found by its id, and what it builds on is the `cells` feature's (D92, D117).
  offCell: (() => void) | undefined;
  /**
   * The site's script wrote the code: a stored or shared program never replaces it. `before`: the element had it in
   * another model. Nothing that is looked up at the start replaces it, and a later link finds it as it was there (D270).
   */
  hostOwned: boolean | "before" = false;
  /** Who wrote the code (D105). */
  provenance: Provenance = "site";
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
  /**
   * Whose the edit is that the editor reports next, where the reader did not type it: a call of the
   * site's makes it, or it is made for the reader (`applyChanges(…, { provenance: "reader" })`).
   */
  nextBy: "site" | "made" | undefined;
  /** Who sets the code whole through the editor now (`setCode`): the editor's report is their change. */
  setBy: "site" | "foreign" | undefined;
  readonly codeListeners = new Set<(change: CodeChange) => void>();
  readonly contributions = new Set<() => DocumentContribution | undefined>();
  /** An editor takes what the contributions give a moment after it last changed (`prefixSoon`). */
  prefixTimer: ReturnType<typeof setTimeout> | undefined;
  /** Where code may come from at the start: a share link, a store. */
  readonly sources = new Set<StoredSource>();
  edited = false;
  /** The store gave the code, or an example or a key of the site's was opened. */
  kept = false;
  /** What the link that gave the code put in the fields: what they hold else is the reader's. */
  linked: ReturnType<typeof fieldsOf> | undefined;
  /**
   * The code as it is came from an edit in the editor, no collaborator's: nobody set it since, or the undo of what did
   * brought it back.
   */
  byEdit = false;
  /** What the last Reset replaced, in memory only, while it can be undone (D171). */
  beforeReset: BeforeReset | undefined;
  noted = false;

  constructor(options: PlaygroundOptions) {
    this.original = options.code ?? "";
    this.code = this.original;
  }
}

/**
 * The composed document's provenance: its most foreign part, `foreign` before `reader` before
 * `site` (D109 row 8, D115). The cells it builds on, the text after the code and the files
 * beside it count (D152), so a cell of the site's that builds on a link's code runs where that code does,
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

/** Whose a text is by the word beside it (D117): no word, an old one or a misspelt one vouches for nothing. */
const vouched = (word: unknown): "site" | "reader" | undefined =>
  word === "site" || word === "reader" ? word : undefined;

function trustOf(me: Parts, parts: Contributions): Provenance {
  let trust = me.document.provenance;
  if (trust === "foreign") return "foreign";
  for (const part of partsOf(parts)) {
    const by = vouched(part.provenance);
    if (by === undefined) return "foreign";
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
  foreignTexts.hold(me.document, provenance === "foreign" && !me.disposed);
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

/** Another program is open: the features that read the record hear of it, of a step in the editor's history with that. */
function tellOpened(me: Parts, step?: OpenedStep): void {
  if (me.disposed) return;
  for (const heard of me.hosts.hooks.opened) heard(step);
  touched(me);
}

/** `opened` is what the code is from now on (`CorePort.reopen`). */
export function reopen(me: Parts, opened: Opened): void {
  me.document.opened = opened;
  tellOpened(me);
}

/** What the editor's history keeps of a step that changes what is open. */
const noteOf = ({ document: { loads } }: Parts, { before, after }: OpenedStep): HistoryNote => ({
  before: { ...before, loads },
  after: { ...after, loads },
});

/** The editor made a step that opened an example or took one away, or went over it again, back or forth. */
export function stepped(me: Parts, note: HistoryNote): void {
  const step = note as OpenedStep & { readonly after: { readonly loads: number } };
  if (step.after.loads !== me.document.loads) return;
  me.document.opened = { ...me.document.opened, example: step.after.example };
  // The editor is in the middle of its change, and the parts of an example go into its document.
  void Promise.resolve().then(() => tellOpened(me, step));
}

/** Who may have written a text, the least trusted last. */
const TRUST: readonly Provenance[] = ["site", "reader", "foreign"];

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
 *
 * Everything that sets the code whole comes through here, so here is decided what the program is: `opened`, or the text
 * alone under the key that is open (D263). A stranger's choice of parts is gone before the text counts as the site's.
 *
 * What takes the place of the program past the editor's history (without `write`) leaves nothing of the one before to
 * undo, where it is another one or `begins` anew. The site's text in the place of the same one leaves the steps, which the
 * editor maps: a page may write back each edit that it hears, a little changed. `begins: false`: it is that program still,
 * as another tab saved it.
 */
export function load(
  me: Parts,
  by: "site" | "foreign",
  given: string,
  stated: Provenance | undefined,
  {
    write,
    said = true,
    opened,
    begins,
  }: {
    write?: (editor: EditorAdapter) => void;
    said?: boolean;
    opened?: Opened | undefined;
    begins?: boolean;
  } = {},
): void {
  const next = lineFeeds(given);
  const was = me.document.provenance;
  resetStands(me);
  if (was === "foreign") foreignTexts.add(me.model.code);
  const provenance = stated ?? (foreignTexts.has(next) ? "foreign" : "site");
  // Before the write: the editor may hold the text another way.
  if (provenance === "foreign") foreignTexts.add(next);
  else if (said) foreignTexts.delete(next);
  me.session.conn?.admission.dropCarry();
  if (TRUST.indexOf(provenance) > TRUST.indexOf(was)) provenanceIs(me, provenance);
  const { opened: before } = me.document;
  const now = opened ?? { ...before, example: undefined };
  me.document.opened = now;
  const other = !write && !isSame(before, now);
  const replaced = other || (!write && begins !== false && next !== me.model.code);
  try {
    setCode(me, by, next, write);
  } finally {
    // Unless a listener set another since.
    if (me.model.code !== next && me.document.opened === now) me.document.opened = before;
  }
  if (me.model.code !== next) return;
  if (replaced) {
    me.document.loads++;
    if (other || begins) me.attach.editor?.clearHistory?.();
  }
  tellOpened(me);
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
  opened?: Opened,
): void {
  const was = me.model.code;
  const before = { example: me.document.opened.example };
  const after = { example: opened?.example };
  const note = before.example === after.example ? undefined : noteOf(me, { before, after });
  me.document.nextBy = isReaderPress(by) ? undefined : "site";
  try {
    load(me, "site", text, provenance, {
      write: (editor) => editor.setText(text, note),
      said,
      opened,
    });
    // With no editor to report it.
    const now = me.model.code;
    if (!me.attach.editor && now !== was) {
      localChange(me, diffText(was, now), now, whose(me));
      me.document.made = undefined;
    }
  } finally {
    me.document.nextBy = undefined;
    me.document.made = undefined;
  }
}

/** Makes the site's own text the code, for `reset()`: the site says that it wrote it. */
export function resetCode(me: Parts, by?: By): void {
  replaceCode(me, me.document.original, "site", true, by);
}

/**
 * Makes `text` the code for a control that puts a text in or back (D171): `whose` is what was kept
 * beside the text. That is no new word on who wrote it, so a text that the page holds as foreign
 * stays so everywhere else. `byEdit`: so was `DocumentState.byEdit` of a text that is put back.
 */
export function putText(
  me: Parts,
  text: string,
  whose: Provenance,
  by: By | undefined,
  byEdit: boolean,
  opened?: Opened,
): void {
  replaceCode(me, text, whose, false, by, opened);
  if (me.model.code === text) me.document.byEdit = byEdit;
}

/**
 * Replaces the code by a text the reader asked for (`CorePort.replace`), and gives what puts the
 * text it replaced back. Who wrote the document is said again as it is, without `whose`: a foreign one stays foreign.
 * The text can only make it less trusted: a stranger's that the site hands on as its own is foreign
 * still (`foreignTexts`). As after an edit of the reader's, a program that is still looked up does
 * not take its place.
 */
export function replaceForReader(
  me: Parts,
  text: string,
  by?: By,
  whose: Provenance = me.document.provenance,
  opened?: Opened,
): ((by?: By) => boolean) | undefined {
  const { code } = me.model;
  const { provenance, byEdit, opened: before } = me.document;
  const put = (
    next: string,
    whose: Provenance,
    by: By | undefined,
    byEdit: boolean,
    opened: Opened | undefined,
  ): boolean => {
    if (me.disposed || readOnly(me)) return false;
    putText(me, next, whose, by, byEdit, opened);
    if (me.model.code !== next) return false;
    me.document.edited = true;
    touched(me);
    return true;
  };
  return put(text, foreignTexts.has(text) ? "foreign" : whose, by, false, opened)
    ? (by) => put(code, provenance, by, byEdit, before)
    : undefined;
}

export function loadText(
  me: Parts,
  text: string,
  options: { provenance?: "site" | "foreign" } = {},
): void {
  const next = String(text);
  const as = own(options).provenance;
  if (as !== undefined && as !== "site" && as !== "foreign")
    throw new TypeError(
      `loadText(text, { provenance }): "site" or "foreign", not ${JSON.stringify(as)}`,
    );
  me.document.hostOwned = true;
  // A page that binds the code to a value writes back what it heard, the code of an example too: nothing is replaced.
  // Only a stranger's text that the site now calls its own is the site's alone.
  const vouched = as === "site" && me.document.provenance === "foreign";
  const same = lineFeeds(next) === me.model.code && !vouched;
  load(me, "site", next, as, same ? { opened: me.document.opened } : {});
}

/**
 * `update({ code })`: the page's text is `given` now, for the code and for `reset()`. A foreign text that a
 * site wrote into its page is the code, as foreign, and nothing that Reset would bring back as the site's.
 */
export function pageCode(me: Parts, given: string): void {
  const text = lineFeeds(given);
  if (!foreignTexts.has(text)) me.document.original = text;
  if (me.model.code !== text) loadText(me, text);
}

/**
 * Makes `next` the code, set by `by` (`site`, or `foreign`: a link, a store, a
 * collaborator). With an editor, `write` puts it there (by default as a remote change) and the
 * editor's report tells the code's listeners; without one, the model does. Either way they hear
 * it once, from the model.
 */
export function setCode(
  me: Parts,
  by: "site" | "foreign",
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
function composable(
  me: Parts,
  parts: Contributions = contributed(me),
  code = me.document.code,
): ChainPart[] {
  return [
    ...parts.before.map((p) => ({
      setup: p.setup,
      prelude: p.prelude,
      code: p.code,
      ...(p.reading === true ? { reading: true } : {}),
    })),
    {
      setup: me.options.setup,
      prelude: me.options.prelude,
      code,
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

/**
 * What a run evaluates besides the document that a foreign document's admission covers (D145, D152):
 * the text it evaluates in its place (`sent`) and each file its worker was told with the document
 * (D179), for the run's `Why`. The reader's press admits them with the document, and a run that sends
 * another text, or whose workers hold another file, is refused. So is one with a file whose name is no
 * relative path of a file (`isFilePath`) or clashes with another's (`pathClash`): such a file is told to
 * no worker, and the program would miss it unsaid.
 */
export function admittedWith(me: Parts, sent: { text: string } | undefined): string[] | undefined {
  const files = beside(me);
  const bad = files.find(({ name }) => !isFilePath(name));
  if (bad)
    throw new PlaygroundError(
      "protocol",
      `a file beside the code has a name that is no relative path of a file: ${JSON.stringify(bad.name)}`,
    );
  const clash = pathClash(files.map(({ name }) => name));
  if (clash) throw new PlaygroundError("protocol", `of the files beside the code, ${clash}`);
  const admitted = [...(sent ? [sent.text] : []), ...files.map(fileKey)];
  return admitted.length > 0 ? admitted : undefined;
}

/** The files beside the code, each with its path and its text. */
const beside = (me: Parts): DocumentContext["files"] =>
  contributed(me).files.map(({ name, text }) => ({ name: String(name), text: String(text) }));

/** The same as an admission names them (`Why`): what a press admits for a check, and a sync says it sends. */
export const besideKeys = (me: Parts): string[] => beside(me).map(fileKey);

/**
 * What goes with `text`, the document as it is about to be told (D179).
 * An editor's text may still have the hidden text before the code as it was a moment ago
 * (`prefixSoon`): the code starts where the text's own end says. Of the files, those that fit
 * (`filesThatFit`): a run refuses the others. A language server that asks for it hears what the outputs are set to.
 */
export function documentContext(me: Parts, text: string): DocumentContext {
  const doc = composedDocument(me);
  const rest = doc.text.slice(doc.codeStart);
  const settings = settingsNow(me);
  const codeStart = text.endsWith(rest)
    ? text.length - rest.length
    : Math.min(doc.codeStart, text.length);
  return {
    firstLine: text.slice(0, codeStart).split("\n").length - 1,
    codeStart,
    afterLength: doc.text.length - doc.codeEnd,
    files: filesThatFit(beside(me)),
    ...(settings ? { settings } : {}),
  };
}

/** The languages whose page was told that they read no files: once each, however many playgrounds. */
const oneFile = new Set<string>();

/**
 * Says to the site's author that the language does not read the files beside the code (`readsFiles`,
 * D237): it works on one file, and code that uses another fails for no reason the page shows.
 */
export function unreadFiles({ session }: Parts, files: DocumentContext["files"]): void {
  const manifest = session.conn?.package.manifest;
  if (!manifest || manifest.readsFiles || files.length === 0 || oneFile.has(manifest.id)) return;
  oneFile.add(manifest.id);
  console.warn(
    `paidia: ${manifest.name} works on one file: its runs and its editor do not read the files beside the code (${files.map((file) => file.name).join(", ")})`,
  );
}

/** The document as it is, or with another text as the reader's `code`. */
export function composedDocument(me: Parts, code?: string): ComposedDocument {
  const parts = contributed(me);
  const manifest = me.session.conn?.package.manifest;
  const composed = composeChain(composable(me, parts, code), manifest);
  // What a part for reading says is no change of what runs: it is not in the hash (D201).
  const run = parts.before.some((part) => part.reading === true)
    ? composeChain(
        composable(
          me,
          { ...parts, before: parts.before.filter((part) => part.reading !== true) },
          code,
        ),
        manifest,
      )
    : composed;
  return {
    ...composed,
    hash: documentHash(run.text, madeOf(parts.files)),
    provenance: trustOf(me, parts),
  };
}

/** What an editor holds before the code: the used cells' documents, the setup and the prelude (D49, D92). */
export function editorPrefix(me: Parts): Prefix | undefined {
  const manifest = me.session.conn?.package.manifest;
  const uses = usedDocuments(composable(me), manifest);
  const reads = readDocuments(composable(me), manifest);
  if (!me.options.setup && !me.options.prelude && uses.length === 0 && reads.length === 0)
    return undefined;
  const terminator = manifest?.document?.terminator;
  return {
    ...(uses.length > 0 ? { uses } : {}),
    ...(reads.length > 0 ? { reads } : {}),
    ...(me.options.setup ? { setup: me.options.setup.replace(/\n$/, "") } : {}),
    ...(me.options.prelude ? { prelude: me.options.prelude.replace(/\n$/, "") } : {}),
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
  const prefix = editorPrefix(me) ?? {};
  me.attach.editor?.setPrefix?.(prefix);
  unseenPrefix(me, prefix);
  refresh(me);
}

/**
 * Says once that the site's own editor does not show the hidden code before the reader's: one without `setPrefix`
 * (D213). For the built-in `plain` field the view draws what is shown (D197).
 */
export function unseenPrefix(me: Parts, prefix: Prefix | undefined): void {
  const { adapter, editor, prefixUnseen } = me.attach;
  if (!(prefix?.setup || prefix?.prelude) || !adapter || !editor || editor.setPrefix) return;
  if (prefixUnseen) return;
  me.attach.prefixUnseen = true;
  console.warn(
    "paidia: this playground has a setup or a prelude, which runs before the code, and its editor does not show it: an editor given to attach() shows both with setPrefix()",
  );
}

/** The code changed with no editor to report it: a call of the site's, or a remote source's. */
function documentChanged(me: Parts, by: "site" | "foreign"): void {
  codeIs(me, me.document.code, by, "model", me.document.made?.changes);
  touched(me);
  void syncHeadless(me).catch(() => {});
}

export function applyChanges(
  me: Parts,
  given: readonly TextChange[],
  options: { provenance?: "reader" | "foreign" } = {},
  step?: OpenedStep,
): void {
  // The caller's own key: one on `Object.prototype` makes no collaborator's change the reader's.
  const { provenance = "foreign" } = own(options);
  if (provenance !== "reader" && provenance !== "foreign")
    throw new TypeError(
      `applyChanges(changes, { provenance }): "reader" or "foreign", not ${JSON.stringify(provenance)}`,
    );
  const changes = lineFeedChanges(me.model.code, given);
  if (provenance === "reader") {
    // An edit the reader asked for (Format, a rename, an example): theirs, but not typed, so no
    // admission follows it.
    readerWrote(me);
    me.session.conn?.admission.dropCarry();
    me.document.nextBy = "made";
    // Whatever the editor throws (an extension's rule refused the edit), the next report is not this call's.
    try {
      if (me.attach.editor) me.attach.editor.applyLocal(changes, step && noteOf(me, step));
      else {
        // What the editor's change would do, but the live outputs, which follow the editor alone:
        // the event, the document and its time, the code's listeners, the snapshot, and the
        // language server, which the editor's session would tell.
        const code = applyTextChanges(me.document.code, changes);
        localChange(me, changes, code, "reader");
        codeChanged(me, code, false);
        touched(me);
        void syncHeadless(me).catch(() => {});
      }
    } finally {
      me.document.nextBy = undefined;
      me.document.made = undefined;
    }
    return;
  }
  me.document.hostOwned = true;
  const next = applyTextChanges(me.document.code, changes);
  if (changes.length > 0) othersWrote(me, next);
  // Told with the change, whether an editor reports it or not (`CodeChange.changes`).
  me.document.made = { changes, code: next };
  try {
    setCode(me, "foreign", next, (editor) => editor.applyRemote(changes));
  } finally {
    me.document.made = undefined;
  }
}

export async function insertText(
  me: Parts,
  text: string,
  options: { at?: "cursor" | "end" } = {},
): Promise<boolean> {
  const editor = await needEditor(me);
  me.document.nextBy = "site";
  try {
    return editor.insert(lineFeeds(String(text)), own(options).at ?? "end");
  } finally {
    me.document.nextBy = undefined;
  }
}

/** Tells the page of a change that `code =` or `applyChanges()` did not make: the reader's, `insertText()`'s, text from elsewhere. */
export function localChange(
  me: Parts,
  changes: readonly TextChange[],
  code: string,
  by: CodeChange["by"],
): void {
  // Frozen, the changes copied: a listener on the model (a feature's) runs before the element
  // reads the event, and must not rewrite who made the change or what the code is.
  const frozen = Object.freeze(changes.map((change) => Object.freeze({ ...change })));
  const { made } = me.document;
  me.document.made = {
    changes: made ? composeChanges(made.changes, frozen, code) : frozen,
    code,
  };
  // Before the page hears of it: it may write the text back at once, into another playground say.
  if (me.document.provenance === "foreign" && code !== me.document.original)
    foreignTexts.step(code);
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
 * The page hears of that one as `foreign`: a value it bound to the code can follow.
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
  const typed = me.document.lastTyped && me.document.nextBy === undefined;
  me.document.lastTyped = false;
  const { before, after } = trackText(me);
  const set = me.document.setBy;
  if (set !== undefined || remote) {
    // The code set whole (`setCode`): its listeners hear it once, as the setter's, with the edits of
    // a collaborator's change.
    const told = elsewhere ? diffText(was, code) : set === "foreign" ? edits : undefined;
    if (code !== was) codeIs(me, code, set ?? "foreign", "model", told);
    if (elsewhere) {
      localChange(me, diffText(was, code), code, "foreign");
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
  if (!typed && (replacedForeign || code !== original) && foreignTexts.hasWhole(code))
    provenanceIs(me, "foreign");
  else if (me.document.nextBy === undefined) readerWrote(me);
  if (typed) me.session.conn?.admission.carry(before, after);
  else me.session.conn?.admission.dropCarry();
  codeIs(me, code, whose(me), "editor", edits);
}

/** Whose change the editor reports now: the reader's, or the site's while a call of its own makes it. */
export const whose = (me: Parts): "site" | "reader" =>
  me.document.nextBy === "site" ? "site" : "reader";

/**
 * Looks up the code the page's share link and the store hold (the `share` and `storage`
 * features) and takes it unless the site wrote or the reader edited; `force`: only the store
 * is asked, and what it holds replaces the code whatever happened. True if there was some.
 * A read-only playground takes none: its code is the site's text (D117). `asked`: the reader's press
 * asked for it, and the page hears the change as theirs. `only`: this source alone is asked, now that the page is open
 * (D270); it leaves all that the reader has here (`hasWork`).
 */
export async function loadStored(
  me: Parts,
  force = false,
  asked = false,
  only?: StoredSource,
): Promise<boolean> {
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
  const { id, aliases = [] } = l.package.manifest;
  const names = new Set([options.language, id, ...aliases]);
  let found: Awaited<ReturnType<StoredSource["lookup"]>>;
  let from: StoredSource | undefined;
  const sources = only ? [only] : [...me.document.sources].sort((a, b) => a.rank - b.rank);
  for (const source of sources) {
    found = await source.lookup(names, force);
    from = source;
    if (found) break;
  }
  if (!found || me.disposed) return false;
  if (readOnly(me)) {
    ignored(me);
    return false;
  }
  if (!force) {
    const { hostOwned, edited } = me.document;
    if (hostOwned === true || (hostOwned && !only)) return true;
    if (only ? hasWork(me) : edited) {
      only?.left?.();
      return true;
    }
  }
  // What the sources gave is the code now: the reader has not edited it yet.
  me.document.edited = false;
  const { text } = found;
  // Foreign unless the source says `site` or `reader`, as a part of the document is.
  const provenance = vouched(found.provenance) ?? "foreign";
  const { opened, newer } = found;
  told(me, asked, () => load(me, "foreign", text, provenance, { opened, begins: !newer }));
  // The reader's input that came with it (D91).
  if (Object.hasOwn(found, "input")) me.model.installed("input")?.take(found.input);
  me.document.kept = from?.keeps === true;
  me.document.linked = me.document.kept ? undefined : fieldsOf(me.model);
  from?.taken?.();
  touched(me);
  return true;
}

/**
 * Whether the reader has something here that a program in its place would take from them: code that they wrote, chose or
 * kept on an earlier visit, or what they gave a field. The page's own text, as after a Reset, is none of it.
 */
export function hasWork(me: Parts): boolean {
  const { edited, kept, original, linked } = me.document;
  const held = fieldsOf(me.model);
  return ((edited || kept) && me.model.code !== original) || (held.size > 0 && held !== linked);
}

/** The code, which the element just gave this model, is what it had in another one: with `work` of the reader's or without. */
export function hadBefore(me: Parts, work: boolean): void {
  me.document.hostOwned = "before";
  me.document.edited = work;
  me.document.linked = work ? undefined : fieldsOf(me.model);
}

/**
 * Makes `text` the code, as the site's own: what a storage key starts with when nothing is kept
 * under it. The site did not write it, so a stored program may still replace it. A read-only
 * playground ignores it, as it does the store. `asked`: see `loadStored`. `stdin` is the text's own
 * input, `opened` what the program is; what the reader typed belongs to the one they left.
 */
export function fallbackText(
  me: Parts,
  text: string,
  asked = false,
  stdin?: string,
  opened?: Opened,
): void {
  if (readOnly(me)) {
    ignored(me);
    return;
  }
  me.document.edited = false;
  me.document.kept = true;
  told(me, asked, () => load(me, "site", text, "site", { opened, begins: true }));
  const reads = me.model.outputs.filter((o) => o.takes?.includes("stdin"));
  me.model
    .installed("input")
    ?.take(
      stdin === undefined ? undefined : Object.fromEntries(reads.map((o) => [o.id, { stdin }])),
    );
  touched(me);
}

/** Loads a text: where the reader asked for it (an example they chose), the page hears of a change of theirs. */
function told(me: Parts, asked: boolean, take: () => void): void {
  const was = me.model.code;
  take();
  const { code } = me.model;
  if (!asked || code === was) return;
  localChange(me, diffText(was, code), code, "reader");
  me.document.made = undefined;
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
 * looks. `context` holds the texts a run sends beside it that admission covers (the run's
 * own text, D145), in order: the reader's press admits them with the document. The kernel keeps the last
 * one and reads its document again for the state, so the getter never throws.
 */
export function makeWhy(me: Parts, by: By | "auto", context?: readonly string[]): Why {
  return {
    // An output that follows the code is the site's own call: it runs what the reader admitted.
    by: by === "auto" ? "site" : by,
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

/**
 * What a run sends beside the code and its cells, as one text to compare (`pressFor`): the hidden parts and
 * the page's input as the options have them now, and what the reader gave the fields, here or in a store. With
 * `made`, the options that the model was made with: those alone, for nothing was given then.
 */
export function besideCode(me: Parts, made?: PlaygroundOptions): string {
  const {
    setup,
    prelude,
    afterCode,
    files,
    tests,
    stdin,
    argv = "",
    args,
    session,
    dependsOn,
  } = made ?? me.options;
  const typed = made
    ? undefined
    : Object.values(me.model.snapshot.input ?? {}).find((field) => field.argv !== argv);
  return JSON.stringify([
    ...[setup, prelude, afterCode, files, tests, stdin, argv, args, session].map(
      (part) => part ?? null,
    ),
    dependsOn?.map((cell) => (typeof cell === "string" ? cell : cell.id)) ?? null,
    (made ? undefined : me.model.installed("input")?.carried()) ?? null,
    typed?.argv ?? null,
  ]);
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
  me.document.byEdit = from === "editor" && by !== "foreign";
  const edits = changes && Object.freeze(changes.map((edit) => Object.freeze({ ...edit })));
  const change: CodeChange = Object.freeze({
    code,
    by,
    from,
    ...(edits ? { changes: edits } : {}),
  });
  for (const listener of [...me.document.codeListeners]) listener(change);
}
