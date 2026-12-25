/**
 * What a worker was given and has not finished, in the order it was sent (docs/plan.md D208): each
 * document's text, and each request without an answer. A worker takes its messages up one after the
 * other, so when it says nothing more, or crashes, it is at the first of them.
 *
 * A text has no answer. The worker is past it when it publishes the diagnostics of that version or a
 * later one, or when it answers, or says something of, a request that was sent after it.
 */
import { type Id, isRequest, isResponse, type Message, METHOD } from "../protocol/index.ts";
import { member } from "../protocol/freeze.ts";
import { rowOf } from "./engine/rows.ts";

/** One thing the worker was given. */
interface Item {
  readonly text: boolean;
  readonly run: boolean;
  readonly uri: string | undefined;
  readonly version: number;
  /** A run the worker said something of: its program is under way. */
  begun?: boolean;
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

  /** Whether the worker ever got through a text, or answered a run. */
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
    if (text) this.#versions.set(uri, (member(document, "version") as number | undefined) ?? 0);
    else if (!isRequest(message)) return;
    if (this.#given.size === 0) this.woke();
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
          (typeof version === "number" ? its.version <= version : last === undefined)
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
    const [first] = this.#given.values();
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

  /** The worker came to `key`, and is through with it if `done`: it has checked each text before it. */
  #past(key: unknown, done = false): void {
    this.woke();
    const item = this.#given.get(key);
    if (!item) return;
    for (const [its, { text }] of this.#given) {
      if (its === key) break;
      if (!text) continue;
      this.#given.delete(its);
      this.#through = true;
    }
    if (!done) {
      item.begun = item.run;
      return;
    }
    this.#given.delete(key);
    if (item.text || item.run) this.#through = true;
  }
}
