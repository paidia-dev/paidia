/**
 * What a worker was given and has not finished, in the order it was sent (docs/plan.md D208): each
 * document's text, and each request without an answer. A worker takes its messages up one after the
 * other, so when it says nothing more, or crashes, it is at the first of them.
 *
 * A text has no answer. The worker is through with it when it publishes the diagnostics of that version
 * or a later one. When it answers, or says something of, a request that was sent after it, it has only
 * left the text: it may check it later (`diagnoseAfter` of `serve()`), or beside its other work. So
 * such a text is what the worker is at where nothing else on the line can be, or only a newer text of
 * its document: the check of the old one may have begun before that came. It goes once the worker is
 * past the newer one.
 */
import { type Id, isRequest, isResponse, type Message, METHOD } from "../protocol/index.ts";
import { member } from "../protocol/freeze.ts";
import { rowOf } from "./engine/rows.ts";

/** One thing the worker was given. */
interface Item {
  readonly text: boolean;
  readonly run: boolean;
  readonly uri: string | undefined;
  /** -1 once its document was closed: one that is opened again under the name counts from anew. */
  version: number;
  /** A run the worker said something of: its program is under way. */
  begun?: boolean;
  /** A text that the worker went on from without its diagnostics. */
  left?: boolean;
}

/** A text of a document, or a request about one, that a worker was given. */
export interface Given {
  readonly uri: string;
  /** The version of the document it was given with. */
  readonly version: number;
}

export class Line {
  /** A request by the id the worker saw, a text by itself. */
  readonly #given = new Map<unknown, Item>();
  readonly #versions = new Map<unknown, number>();
  #since = performance.now();
  #through = false;

  /** Whether the worker ever published a text's diagnostics, or answered a run. */
  get through(): boolean {
    return this.#through;
  }

  /** How long the worker has said nothing of what it was given, in ms. */
  get silent(): number {
    return performance.now() - this.#since;
  }

  /** The worker had a reason to say nothing until now: it waited for a file of its own (D189). */
  woke(): void {
    this.#since = performance.now();
  }

  /** The page sent the worker `message`. */
  sent(message: Message): void {
    if (isResponse(message)) return;
    const row = rowOf(message.method);
    const document = member(message.params, "textDocument");
    const uri = member(document, "uri") as string | undefined;
    const text = row === METHOD.didOpen || row === METHOD.didChange;
    if (row === METHOD.didClose)
      for (const [key, its] of this.#given) {
        if (its.uri !== uri) continue;
        its.version = -1;
        // Nobody waits for its check.
        if (its.left) this.#given.delete(key);
      }
    if (text) this.#versions.set(uri, (member(document, "version") as number | undefined) ?? 0);
    else if (!isRequest(message)) return;
    if (![...this.#given.values()].some(({ left }) => !left)) this.woke();
    const version = this.#versions.get(uri) ?? 0;
    const given: Item = { text, run: row?.admits === "run", uri, version };
    this.#given.set(isRequest(message) ? message.id : given, given);
  }

  /** The worker said `message`. */
  heard(message: Message): void {
    const row = isResponse(message) ? undefined : rowOf(message.method);
    if (isResponse(message)) this.#past(message.id, true);
    else if (row?.during) this.#past(member(message.params, "request"));
    else if (row === METHOD.diagnostics) {
      const uri = member(message.params, "uri");
      const version = member(message.params, "version");
      let last: unknown;
      for (const [key, its] of this.#given)
        if (
          its.text &&
          its.uri === uri &&
          // Without a version they may be those of the first text that waits, and of no later one.
          (typeof version === "number"
            ? its.version <= version
            : last === undefined || this.#given.get(last)?.left)
        )
          last = key;
      this.#past(last, true);
    }
  }

  /**
   * The document whose text or question the worker is at, if it says nothing more. None if it is
   * through with all it was given, at a run, or at what is about no document.
   */
  get at(): Given | undefined {
    const given = [...this.#given.values()];
    let first = given.find(({ left }) => !left);
    // Nothing waits, or a run that has not begun: a text it left may be what it checks now.
    if (!first || (first.run && !given.some(({ begun }) => begun)))
      first = given.find(({ left }) => left);
    // A newer text waits: the worker may be at the one before it, which it left.
    else if (first.text) first = given.find(({ left, uri }) => left && uri === first?.uri) ?? first;
    return first && !first.run && first.uri !== undefined ? (first as Given) : undefined;
  }

  /**
   * The same as the worker crashed. None while a run is under way, also behind a question that waits:
   * a worker may take up a run beside one, and the program is at fault then (D233).
   */
  get crashedAt(): Given | undefined {
    return [...this.#given.values()].some(({ begun }) => begun) ? undefined : this.at;
  }

  /** The same while the request `id` waits; none if that has another line. */
  before(id: Id): Given | undefined {
    return this.#given.has(id) ? this.at : undefined;
  }

  /**
   * Whether what the worker is `at` came before the text that its document has since the version `since`, and that
   * text still waits: the worker cannot have begun a run of it, which was sent later.
   */
  overtaken({ uri, version }: Given, since: number): boolean {
    const waits = (its: Item) => its.text && !its.left && its.uri === uri && its.version >= since;
    return version < since && [...this.#given.values()].some(waits);
  }

  /**
   * The worker came to `key`, and is through with it if `done`: it has left each text before it, and is
   * through with those that a newer one of their document followed.
   */
  #past(key: unknown, done = false): void {
    this.woke();
    const item = this.#given.get(key);
    if (!item) return;
    const texts = new Map<string | undefined, unknown>();
    for (const [its, { text, uri }] of this.#given) {
      if (text) {
        this.#given.delete(texts.get(uri));
        texts.set(uri, its);
      }
      if (its === key) break;
    }
    for (const its of texts.values()) (this.#given.get(its) as Item).left = its !== key;
    if (!done) {
      item.begun = item.run;
      return;
    }
    this.#given.delete(key);
    if (item.text || item.run) this.#through = true;
  }
}
