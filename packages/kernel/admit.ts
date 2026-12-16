/**
 * Admission (docs/plan.md D105, D111, D115): what lets a connection start, sync and produce.
 * It runs inside `Connection.start`, `sync`, `produce` and `action` (`connection.ts`), so a
 * model that forgets cannot skip it.
 *
 * A document that is page or reader text needs nothing: the site's call (`by: "host"`) runs
 * it. A **foreign** document (a share link, another user, a remote change, a foreign cell it
 * builds on: the composed document's most foreign part decides) reaches no worker before the
 * reader's press admits it:
 *
 * - the kernel hashes what it sends and admits that hash, per class: `check` (the language
 *   server starts, text is synced) or `run` (produce, an item's action); `run` includes `check`;
 * - the hash covers the document's text and the context texts that go with it (`admissionKey`),
 *   and a run sends no other context of the roles in `ADMITTED_ROLES` (`admitContext`);
 * - a press admits only if it is the reader's (`reader.ts`), younger than the text (`since`
 *   before its time stamp), on a control that names the act (`data-pg-act`) or the chord
 *   Mod+Enter: a click or focus in the editor admits nothing;
 * - the site's call may repeat only what the reader admitted, for that text;
 * - after the reader's first press on a foreign document their own typing carries the
 *   admission to the new text (`carry`); a change that is not theirs drops it (`dropCarry`).
 *
 * An event is the reader's for one line of connections only: a second use elsewhere is refused.
 * `by` may also be a token that `node.ts` mints for tests under Node (never in a browser).
 *
 * An autorun (D123) is neither: the autorun switch's page side asks the kernel for a token (a
 * `PageHost` call, `mintAutorun`), and the kernel admits it only while `sandbox.autorun` is
 * `"marked"` and only for a document the page wrote whole (provenance `page`): never the
 * reader's edit, never foreign text. It is not a press and admits nothing foreign.
 */
import { documentHash } from "../data/prefix.ts";
import { own } from "../protocol/freeze.ts";
import { type ContextFile, PlaygroundError } from "../protocol/index.ts";
import { sandboxSettings } from "./config.ts";
import { eventOf, inspect, type Act, type Press } from "./reader.ts";

/** Who asks: an event the reader caused, or the site's script (`"host"`); a token stands for the reader under Node. */
export type By = Event | { readonly nativeEvent: Event } | "host" | ReaderToken | AutorunToken;

/** A stand-in for the reader in tests under Node (`node.ts`); refused where `document` exists. */
export interface ReaderToken {
  readonly reader: true;
}

/** The kernel's admission of an autorun (D123); only `mintAutorun` makes one. */
export interface AutorunToken {
  readonly autorun: true;
}

const autoruns = new WeakSet<object>();

/** @internal A new autorun admission; only the kernel's `PageHost` gives it to the autorun switch's page side. */
export function mintAutorun(): AutorunToken {
  const token = Object.freeze({ autorun: true as const });
  autoruns.add(token);
  return token;
}

const isAutorun = (by: unknown): by is AutorunToken =>
  typeof by === "object" && by !== null && autoruns.has(by);

/** Who wrote a text (D105): the page, the reader, or someone else (a share link, another user, a remote change). */
export type Provenance = "page" | "reader" | "foreign";

/** The document an act concerns, as the model composed it. */
export interface WhyDocument {
  /** The composed document's provenance: its most foreign part (the cells it builds on count, D92). */
  provenance: Provenance;
  /** When (`performance.now()`) this text became the playground's: a press before it does not admit it. */
  since: number;
  /** The composed document (setup, prelude, the cells it builds on, the code), as it will be sent. */
  text: string;
  /** The texts a run sends as context beside it, of the roles in `ADMITTED_ROLES`, in order. */
  context?: readonly string[];
}

/**
 * The roles of context that a foreign document's admission covers: text a run evaluates in place of
 * the document, or beside it, that came with the document. `document` is the text a run evaluates
 * in its session (D145). The other roles (`prelude`, `setup`, `tests`) are the page's own.
 */
export const ADMITTED_ROLES: readonly string[] = Object.freeze(["document"]);

/**
 * What an admission is kept under: the hashes of the document's text and of the context texts, in
 * order. The one encoding of both: for a document alone it is the hash of its text.
 */
export const admissionKey = (text: string, context: readonly string[]): string =>
  [text, ...context].map(documentHash).join(" ");

/** The context texts a document names. */
export const contextOf = (document: WhyDocument): readonly string[] => own(document).context ?? [];

/** Why a connection is asked to act: who asks, about which document. */
export interface Why {
  by: By;
  document: WhyDocument;
}

/** What an act is: a check (language server, sync) or a run (produce, an item's action). */
export type Class = "check" | "run";

/** The tokens `node.ts` minted: whether each stands for a press through an element that names the remote's host too. */
const tokens = new WeakMap<object, "label" | "question" | undefined>();

/** @internal A new reader token; only `node.ts` calls this. */
export function mintToken(named?: "label" | "question"): ReaderToken {
  const token = Object.freeze({ reader: true as const });
  tokens.set(token, named);
  return token;
}

const isToken = (by: unknown): by is ReaderToken =>
  typeof by === "object" && by !== null && tokens.has(by);

/** A set that holds everything: what a token's press shows. */
class Everything extends Set<string> {
  override has(): boolean {
    return true;
  }
}

/** What a token stands for: every act named; with `named`, every host shown too, by a label or by the question's button. */
const tokenPress = (named: "label" | "question" | undefined): Press =>
  Object.freeze({
    event: {},
    stamp: Infinity,
    acts: new Set<Act>(["run", "activate"]),
    chord: true,
    hosts: named ? new Everything() : new Set<string>(),
    asked: named === "question" ? new Everything() : new Set<string>(),
  });
const PRESSES = {
  none: tokenPress(undefined),
  label: tokenPress("label"),
  question: tokenPress("question"),
};

const refusal = (cls: Class) =>
  new PlaygroundError(
    "foreign-code",
    cls === "run"
      ? "run() was refused: the code, or a cell it builds on, came from a share link, another user or a remote change, and the reader has not run it yet; it runs when the reader presses Run"
      : "the language server was not started: the code, or a cell it builds on, came from a share link, another user or a remote change, and the reader has not activated or run it yet; it starts when the reader presses Activate or Run",
  );

/**
 * Refuses a run of a foreign document that sends context its admission does not cover: each entry
 * of `roles` is one of the texts `why.document.context` names.
 */
export function admitContext(
  why: Why,
  context: readonly ContextFile[],
  roles: readonly string[] = ADMITTED_ROLES,
): void {
  if (why.document.provenance !== "foreign") return;
  const covered = contextOf(why.document);
  if (context.some((file) => roles.includes(file.role) && !covered.includes(file.text)))
    throw refusal("run");
}

/** The line an event was first used in: one press, one admission. */
const claimed = new WeakMap<object, Admission>();

/** One line of connections' consents: what the reader admitted, per hash and class. */
export class Admission {
  /** Hashes the reader admitted to run (a run includes a check), and to check. */
  readonly #ran = new Set<string>();
  readonly #checked = new Set<string>();
  /** The hash the reader last admitted in this stretch of a foreign document, and for what. */
  #carry: { hash: string; run: boolean; context: readonly string[] } | undefined;
  readonly #presses = new WeakMap<object, Press | undefined>();

  /**
   * The reader's press behind `by`, verified once and kept for this line: an event another line
   * used counts for nothing here.
   */
  press(by: By): Press | undefined {
    if (isToken(by)) return PRESSES[tokens.get(by) ?? "none"];
    if (by === "host") return undefined;
    if (typeof by === "string")
      throw new TypeError(
        `by: ${JSON.stringify(by)} is gone: pass the event that caused the call (run(output, { by: event })), or "host" for the site's own call`,
      );
    const event = eventOf(by);
    if (!event) return undefined;
    if (this.#presses.has(event)) return this.#presses.get(event);
    const other = claimed.get(event);
    // Marked used whenever it is passed, admitted or not.
    claimed.set(event, other ?? this);
    const found = other && other !== this ? undefined : inspect(by);
    const press = typeof found === "string" ? undefined : found;
    this.#presses.set(event, press);
    return press;
  }

  /** Whether `by` is the reader's press. */
  reader(by: By): boolean {
    return this.press(by) !== undefined;
  }

  #has(cls: Class, hash: string): boolean {
    return this.#ran.has(hash) || (cls === "check" && this.#checked.has(hash));
  }

  /**
   * An act on `text` of class `cls`, with the document's context: refused with `foreign-code`
   * unless the document is not foreign, the reader admitted both for this class, or this press
   * does now.
   */
  admit(cls: Class, why: Why, text: string = why.document.text): void {
    const d = why.document;
    if (isAutorun(why.by)) {
      if (sandboxSettings().autorun !== "marked" || d.provenance !== "page")
        throw new PlaygroundError(
          "foreign-code",
          "autorun was refused: it runs only the page's own text, and only where the site has not turned autorun off",
        );
      return;
    }
    if (d.provenance !== "foreign") return;
    const context = contextOf(d);
    const hash = admissionKey(text, context);
    if (this.#has(cls, hash)) return;
    const press = this.press(why.by);
    const names =
      press !== undefined &&
      (press.chord || press.acts.has("run") || (cls === "check" && press.acts.has("activate")));
    if (!press || !names || !(d.since < press.stamp)) throw refusal(cls);
    (cls === "run" ? this.#ran : this.#checked).add(hash);
    const run = cls === "run" || (this.#carry?.hash === hash && this.#carry.run);
    this.#carry = { hash, run, context };
  }

  /**
   * The reader typed or pasted in the editor, taking the document from `before` to `after`:
   * after their first press on this foreign document, if `before` is the text they last
   * admitted, `after` carries the admission (D115). Any other start drops it.
   */
  carry(before: string, after: string): void {
    const from = this.#carry;
    if (!from) return;
    if (from.hash !== admissionKey(before, from.context)) {
      this.#carry = undefined;
      return;
    }
    const hash = admissionKey(after, from.context);
    this.#checked.add(hash);
    if (from.run) this.#ran.add(hash);
    this.#carry = { ...from, hash };
  }

  /** A change that is not the reader's typing: the admission no longer follows the text. */
  dropCarry(): void {
    this.#carry = undefined;
  }
}
