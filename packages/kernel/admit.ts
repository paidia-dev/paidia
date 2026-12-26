/**
 * Admission (docs/plan.md D105, D111, D115): what lets a connection start, sync and produce.
 * It runs inside `Connection.start`, `sync`, `initialize` and `call` (`connection.ts`), so a
 * model that forgets cannot skip it.
 *
 * A document that is the site's or the reader's needs nothing: the site's call (`by: "site"`) runs
 * it. A **foreign** document (a share link, another user, a remote change, a foreign cell it
 * builds on: the composed document's most foreign part decides) reaches no worker before the
 * reader's press admits it:
 *
 * - the kernel digests what it sends and admits that digest, per class: `check` (the language
 *   server starts, text is synced) or `run` (produce, an item's action); `run` includes `check`;
 * - the digest is SHA-256 of the document's text and the context texts that go with it
 *   (`admissionKey`), computed synchronously, so no other text has the same key; a run that sends
 *   another text to evaluate, or whose workers hold another file, is refused (`admitContext`);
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
 * `"marked"` and only for a document the site wrote whole (provenance `site`): never the
 * reader's edit, never foreign text, never a foreign package's page code (the connection refuses
 * it there, D109 row 4). It is not a press and admits nothing foreign.
 */
import { own } from "../protocol/freeze.ts";
import { PlaygroundError } from "../protocol/index.ts";
import { sandboxSettings } from "./config.ts";
import { eventOf, inspect, type Act, type Press } from "./reader.ts";

/** Who asks: an event the reader caused, or the site's script (`"site"`); a token stands for the reader under Node. */
export type By = Event | { readonly nativeEvent: Event } | "site" | ReaderToken | AutorunToken;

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

/** Whether `by` is an autorun admission the kernel minted. */
export const isAutorun = (by: unknown): by is AutorunToken =>
  typeof by === "object" && by !== null && autoruns.has(by);

/** The call that each run of what a check shows belongs to (`shownBy`). */
const shows = new WeakMap<object, By>();

/**
 * @internal The call `by`, for a run that shows what a check by it has reached, as a step shows the goals at its
 * place: it admits a foreign text as `by` does, and is no run of the reader's (D249).
 */
export function shownBy(by: By): By {
  const token = Object.freeze({}) as AutorunToken;
  shows.set(token, by);
  return token;
}

/** Whether `by` is a run of what a check shows. */
export const isShown = (by: unknown): boolean =>
  typeof by === "object" && by !== null && shows.has(by);

/**
 * Who wrote the code a playground holds (D105): `site` (an attribute,
 * a template, a `<pre>`, the `code` its script set), `reader` (typed over it, or
 * kept from the reader's own earlier edits) or `foreign` (a share link, another
 * user's stored program, a collaborator's change, the framed embed's page
 * `embed/`). Foreign code stays foreign through the reader's edits, stored ones
 * too, until `reset()` or other text from the site; the site's own `run()` of it
 * waits for the reader (D115).
 */
export type Provenance = "site" | "reader" | "foreign";

/** The document an act concerns, as the model composed it. */
export interface WhyDocument {
  /** The composed document's provenance: its most foreign part (the cells it builds on count, D92). */
  provenance: Provenance;
  /** When (`performance.now()`) this text became the playground's: a press before it does not admit it. */
  since: number;
  /** The composed document (setup, prelude, the cells it builds on, the code), as it will be sent. */
  text: string;
  /**
   * The keys of what a run evaluates besides it, in order: the text it sends to evaluate in its place
   * (D145), then each file beside the code (`fileKey`).
   */
  context?: readonly string[];
}

/**
 * What an admission, and the reader's agreement to send a foreign text to a remote, is kept
 * under: the SHA-256 of the document's text and the context texts, in order, as one JSON array.
 * A collision-resistant digest, so no text the reader did not press for shares the key; computed
 * here, synchronously, so admission decides before anything is awaited. A text's `documentHash`
 * marks staleness only.
 */
export function admissionKey(text: string, context: readonly string[]): string {
  const same = (k: Keyed) =>
    k.text === text &&
    k.context.length === context.length &&
    k.context.every((c, i) => c === context[i]);
  const known = recent.find(same);
  if (known) return known.key;
  const key = sha256(JSON.stringify([text, ...context]));
  recent.unshift({ text, context: [...context], key });
  recent.length = Math.min(recent.length, RECENT_KEYS);
  return key;
}

interface Keyed {
  readonly text: string;
  readonly context: readonly string[];
  readonly key: string;
}

/**
 * The last keys made, newest first. A keystroke on a foreign document asks for the keys of the text
 * before and after it several times (the carry, the sync's admission, the remote's consent, what the
 * engine holds); each text is digested once. Bounded: no key per keystroke is kept here.
 */
const RECENT_KEYS = 4;
const recent: Keyed[] = [];

/** The round constants of SHA-256 (FIPS 180-4, 4.2.2). */
const K = /* @__PURE__ */ Uint32Array.from(
  "428a2f98 71374491 b5c0fbcf e9b5dba5 3956c25b 59f111f1 923f82a4 ab1c5ed5 d807aa98 12835b01 243185be 550c7dc3 72be5d74 80deb1fe 9bdc06a7 c19bf174 e49b69c1 efbe4786 0fc19dc6 240ca1cc 2de92c6f 4a7484aa 5cb0a9dc 76f988da 983e5152 a831c66d b00327c8 bf597fc7 c6e00bf3 d5a79147 06ca6351 14292967 27b70a85 2e1b2138 4d2c6dfc 53380d13 650a7354 766a0abb 81c2c92e 92722c85 a2bfe8a1 a81a664b c24b8b70 c76c51a3 d192e819 d6990624 f40e3585 106aa070 19a4c116 1e376c08 2748774c 34b0bcb5 391c0cb3 4ed8aa4a 5b9cca4f 682e6ff3 748f82ee 78a5636f 84c87814 8cc70208 90befffa a4506ceb bef9a3f7 c67178f2"
    .split(" ")
    .map((word) => Number.parseInt(word, 16)),
);

const rotr = (x: number, n: number): number => (x >>> n) | (x << (32 - n));

/** SHA-256 (FIPS 180-4) of a string's UTF-8 bytes, as 64 hex digits. */
export function sha256(text: string): string {
  const bytes = new TextEncoder().encode(text);
  const size = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(size);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(size - 8, Math.floor(bytes.length / 0x20000000));
  view.setUint32(size - 4, (bytes.length * 8) >>> 0);
  const h = Uint32Array.of(
    0x6a09e667,
    0xbb67ae85,
    0x3c6ef372,
    0xa54ff53a,
    0x510e527f,
    0x9b05688c,
    0x1f83d9ab,
    0x5be0cd19,
  );
  const w = new Uint32Array(64);
  for (let block = 0; block < size; block += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(block + i * 4);
    for (let i = 16; i < 64; i++) {
      const x = w[i - 15] ?? 0;
      const y = w[i - 2] ?? 0;
      w[i] =
        (rotr(x, 7) ^ rotr(x, 18) ^ (x >>> 3)) +
        (w[i - 7] ?? 0) +
        (rotr(y, 17) ^ rotr(y, 19) ^ (y >>> 10)) +
        (w[i - 16] ?? 0);
    }
    let [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0, g = 0, k = 0] = h;
    for (let i = 0; i < 64; i++) {
      const t1 =
        (k +
          (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) +
          ((e & f) ^ (~e & g)) +
          (K[i] ?? 0) +
          (w[i] ?? 0)) |
        0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      k = g;
      g = f;
      f = e;
      e = (d + t1) | 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) | 0;
    }
    h.set(Array.from([a, b, c, d, e, f, g, k], (x, i) => ((h[i] ?? 0) + x) >>> 0));
  }
  return Array.from(h, (word) => word.toString(16).padStart(8, "0")).join("");
}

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

const refusal = (cls: Class) => {
  const [what, press, does] =
    cls === "run"
      ? ["run() was refused", "run it yet", "runs when the reader presses Run"]
      : [
          "the language server was not started",
          "activated or run it yet",
          "starts when the reader presses Run, Activate, Step, Format, Rename or Code actions",
        ];
  return new PlaygroundError(
    "foreign-code",
    `${what}: the code, or a cell it builds on, came from a share link, another user or a remote change, or the site set such a text again, and the reader has not ${press}; it ${does}. A text of the site's own that a link held too: loadText(text, { provenance: "site" }) says it is the site's`,
  );
};

/**
 * Refuses a run of a foreign document that evaluates, beside it, what its admission does not cover:
 * each of `keys` (the text it sends, a `fileKey`) is one `why.document.context` names.
 */
export function admitContext(why: Why, keys: readonly string[]): void {
  if (why.document.provenance !== "foreign") return;
  const covered = contextOf(why.document);
  if (keys.some((key) => !covered.includes(key))) throw refusal("run");
}

/** The line an event was first used in: one press, one admission. */
const claimed = new WeakMap<object, Admission>();

/** One line of connections' consents: what the reader admitted, per hash and class. */
export class Admission {
  /** Hashes the reader admitted to run (a run includes a check), and to check. */
  readonly #ran = new Set<string>();
  readonly #checked = new Set<string>();
  /**
   * The text the reader last admitted in this stretch of a foreign document (its key with no
   * context), and each context admitted with it, for what: a run with the files beside the code
   * and the language server's check without them both follow the reader's typing.
   */
  #carry:
    | { text: string; with: Map<string, { context: readonly string[]; run: boolean }> }
    | undefined;
  readonly #presses = new WeakMap<object, Press | undefined>();

  /**
   * The reader's press behind `by`, verified once and kept for this line: an event another line
   * used counts for nothing here.
   */
  press(by: By): Press | undefined {
    if (isToken(by)) return PRESSES[tokens.get(by) ?? "none"];
    if (by === "site") return undefined;
    if (typeof by === "string")
      throw new TypeError(
        `by: ${JSON.stringify(by)} must be the event that caused the call (run(output, { by: event })), or "site" for the site's own call`,
      );
    const event = eventOf(by);
    if (!event) return undefined;
    if (this.#presses.has(event)) return this.#presses.get(event);
    const found = inspect(event);
    const now = typeof found === "string" ? undefined : found;
    const other = claimed.get(event);
    // Marked used whenever it is passed, admitted or not.
    claimed.set(event, other ?? this);
    const press = other && other !== this ? undefined : now;
    this.#presses.set(event, press);
    return press;
  }

  /** Whether `by` is the reader's press. */
  reader(by: By): boolean {
    return this.press(by) !== undefined;
  }

  /**
   * Whether `by` is the reader's press now, also one that another line used: it admits nothing. One press
   * may run several of the page's playgrounds. Not one that names nothing (`Press.emptied`), as a click
   * that a `<label>` forwards.
   */
  pressed(by: By): boolean {
    if (isToken(by)) return true;
    const event = eventOf(by);
    const press = event && inspect(event);
    return typeof press === "object" && !press.emptied;
  }

  #has(cls: Class, hash: string): boolean {
    return this.#ran.has(hash) || (cls === "check" && this.#checked.has(hash));
  }

  /**
   * An act on `text` of class `cls`, with the document's context: refused with `foreign-code`
   * unless the document is not foreign, the reader admitted both for this class, or this press
   * does now. With `foreignText`, `text` is judged as foreign whatever the document is (a text an
   * engine of foreign code holds in place of the call's).
   */
  admit(cls: Class, why: Why, text: string = why.document.text, foreignText = false): void {
    const d = why.document;
    if (isAutorun(why.by)) {
      if (sandboxSettings().autorun !== "marked" || d.provenance !== "site")
        throw new PlaygroundError(
          "foreign-code",
          "autorun was refused: it runs only the site's own text, and only where the site has not turned autorun off",
        );
      return;
    }
    if (d.provenance !== "foreign" && !foreignText) return;
    const context = contextOf(d);
    const hash = admissionKey(text, context);
    if (this.#has(cls, hash)) return;
    const press = this.press(shows.get(why.by as object) ?? why.by);
    const names =
      press !== undefined &&
      (press.chord || press.acts.has("run") || (cls === "check" && press.acts.has("activate")));
    if (!press || !names || !(d.since < press.stamp)) throw refusal(cls);
    (cls === "run" ? this.#ran : this.#checked).add(hash);
    const key = admissionKey(text, []);
    if (this.#carry?.text !== key) this.#carry = { text: key, with: new Map() };
    const run = cls === "run" || this.#carry.with.get(hash)?.run === true;
    this.#carry.with.set(hash, { context, run });
  }

  /**
   * The reader typed or pasted in the editor, taking the document from `before` to `after`:
   * after their first press on this foreign document, if `before` is the text they last
   * admitted, `after` carries the admission (D115). Any other start drops it.
   */
  carry(before: string, after: string): void {
    const from = this.#carry;
    if (!from) return;
    if (from.text !== admissionKey(before, [])) {
      this.#carry = undefined;
      return;
    }
    const next = new Map<string, { context: readonly string[]; run: boolean }>();
    for (const { context, run } of from.with.values()) {
      const hash = admissionKey(after, context);
      this.#checked.add(hash);
      if (run) this.#ran.add(hash);
      next.set(hash, { context, run });
    }
    this.#carry = { text: admissionKey(after, []), with: next };
  }

  /** A change that is not the reader's typing: the admission no longer follows the text. */
  dropCarry(): void {
    this.#carry = undefined;
  }
}
