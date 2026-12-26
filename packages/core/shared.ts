/**
 * `@paidia/core/shared` (docs/plan.md D192): a playground bound to a document that several people
 * edit at once, its code to a `Y.Text` of Yjs and its last outputs to a `Y.Map`. Yjs is the site's:
 * the types here are the shape of its own, and nothing of it is imported.
 *
 *   const unbind = bindShared(playground, { code: doc.getText("code"), outputs: doc.getMap("outputs") });
 */
import {
  type OutputSnapshot,
  type OutputStatus,
  toStorable,
  validateSnapshot,
} from "../data/snapshot.ts";
import { own } from "../protocol/freeze.ts";
import { applyTextChanges, diffText, type TextChange } from "./changes.ts";
import { lineFeeds } from "./dedent.ts";
import type { Model } from "./facade.ts";
import type { Disposer } from "./model/feature.ts";

/** What the binding uses of a `Y.Doc`. */
export interface SharedDocument {
  transact(change: () => void, origin?: unknown): unknown;
}

/** What the binding uses of a `Y.Text`. */
export interface SharedText {
  readonly doc: SharedDocument | null;
  toString(): string;
  insert(index: number, text: string): void;
  delete(index: number, length: number): void;
  observe(listener: (event: SharedTextEvent) => void): void;
  unobserve(listener: (event: SharedTextEvent) => void): void;
}

/** What a `Y.Text` tells of a change: the parts of the new text, in order. */
export interface SharedTextEvent {
  readonly delta: readonly {
    readonly insert?: unknown;
    readonly delete?: number | undefined;
    readonly retain?: number | undefined;
  }[];
}

/** What the binding uses of a `Y.Map`. */
export interface SharedMap {
  readonly doc: SharedDocument | null;
  get(key: string): unknown;
  set(key: string, value: unknown): unknown;
  forEach(visit: (value: unknown, key: string) => void): void;
  observe(listener: (event: SharedMapEvent) => void): void;
  unobserve(listener: (event: SharedMapEvent) => void): void;
}

/** What a `Y.Map` tells of a change. */
export interface SharedMapEvent {
  readonly keysChanged: ReadonlySet<string | null>;
}

/** What `bindShared()` binds; at least one of the two. */
export interface SharedParts {
  /** The code: from now on the playground's code and this text are one. */
  readonly code?: SharedText | undefined;
  /** The last result of each output, by the output's id: an `OutputSnapshot`. */
  readonly outputs?: SharedMap | undefined;
}

/**
 * Binds `playground` to types of a Yjs document, and gives what ends the binding: call it before
 * the playground is disposed.
 *
 * - **The code** is the shared text from the call on, also an empty one; the call writes nothing
 *   there. What changes the code here, the reader or the site, changes the text, and the other way
 *   round. Text that comes from there is foreign (D105): it runs once the reader pressed Run. The
 *   editor's undo takes back the reader's own edits alone.
 * - **The outputs:** a run that ends here puts its result into the map, and a result that somebody else
 *   puts there is shown, as foreign. The later one stays. One that is deleted there goes from every page.
 *
 * The transactions made here have the playground as their origin.
 */
export function bindShared(playground: Model, parts: SharedParts): Disposer {
  const { code, outputs } = own(parts);
  if (!code && !outputs)
    throw new TypeError("bindShared(playground, { code, outputs }): expected one of the two");
  if (code) inDocument(code, "code");
  if (outputs) inDocument(outputs, "outputs");
  const bound = new AbortController();
  if (code) bindCode(playground, code, bound.signal);
  if (outputs) bindOutputs(playground, outputs, bound.signal);
  return () => bound.abort();
}

/** Throws unless `type` is in a document already: a new `Y.Text` has none to change it in. */
function inDocument(type: SharedText | SharedMap, name: string): void {
  if (typeof type.observe !== "function" || typeof type.doc?.transact !== "function")
    throw new TypeError(
      `bindShared(playground, { ${name} }): expected a type of a Yjs document, as doc.getText() or doc.getMap() gives`,
    );
}

/** `type` with its changes told apart: `write` makes one of ours, `observe` hears the others until `signal`. */
function changesOf<E>(
  playground: Model,
  type: {
    readonly doc: SharedDocument | null;
    observe(listener: (event: E) => void): void;
    unobserve(listener: (event: E) => void): void;
  },
) {
  let writing = false;
  return {
    write(change: () => void): void {
      writing = true;
      try {
        type.doc?.transact(change, playground);
      } finally {
        writing = false;
      }
    },
    observe(theirs: (event: E) => void, signal: AbortSignal): void {
      const listener = (event: E) => {
        if (!writing) theirs(event);
      };
      type.observe(listener);
      signal.addEventListener("abort", () => type.unobserve(listener), { once: true });
    },
  };
}

function bindCode(playground: Model, text: SharedText, signal: AbortSignal): void {
  const shared = changesOf(playground, text);
  /** The code when it and the text last were one: one that the site set, which no event tells, differs. */
  let agreed: string;
  const push = (code: string, changes?: readonly TextChange[]): void => {
    const now = text.toString();
    const edits = changes && makes(now, changes, code) ? changes : diffText(now, code);
    agreed = code;
    // From the last, so that the places of the others hold.
    if (edits.length > 0)
      shared.write(() => {
        for (const { from, to, insert } of [...edits].reverse()) {
          if (to > from) text.delete(from, to - from);
          if (insert) text.insert(from, insert);
        }
      });
  };
  const pull = (changes: readonly TextChange[] = []): void => {
    const { code } = playground;
    const next = lineFeeds(text.toString());
    playground.applyChanges(makes(code, changes, next) ? changes : diffText(code, next));
    // What the playground made of it: an extension of the site's may filter what the editor takes.
    agreed = playground.code;
  };

  // No share link and no stored program takes the code's place from here on. An empty text is nobody's.
  if (text.toString() === "") playground.loadText("", { provenance: "site" });
  pull();
  shared.observe((event) => pull(textChanges(event.delta)), signal);
  playground.addEventListener(
    "playground-change",
    ({ detail }) => push(detail.code, detail.changes),
    { signal },
  );
  const unsubscribe = playground.subscribe(() => {
    if (playground.code !== agreed) push(playground.code);
  });
  signal.addEventListener("abort", unsubscribe, { once: true });
}

/** Whether `changes` of `before` make `after`. */
function makes(before: string, changes: readonly TextChange[], after: string): boolean {
  try {
    return applyTextChanges(before, changes) === after;
  } catch {
    return false;
  }
}

/** The changes a delta says, their places in the text before it. What is not text is not in the code. */
function textChanges(delta: SharedTextEvent["delta"]): TextChange[] {
  const changes: TextChange[] = [];
  let at = 0;
  for (const part of delta) {
    const from = at;
    at += part.retain ?? part.delete ?? 0;
    if (part.delete !== undefined) changes.push({ from, to: at, insert: "" });
    else if (typeof part.insert === "string") changes.push({ from, to: from, insert: part.insert });
  }
  return changes;
}

/** How a run ends that says something of the program: a stopped one, and an engine that failed, do not. */
const RESULTS: readonly OutputStatus[] = ["ok", "error", "timeout"];

function bindOutputs(playground: Model, map: SharedMap, signal: AbortSignal): void {
  const shared = changesOf(playground, map);
  /** By key of the map: what it held when it was last shown or written here, and what takes a shown one back. */
  const last = new Map<string, { value: unknown; back?: Disposer | undefined }>();
  /** Shows what the map holds for an output, if that is new. Not while the output runs here: its end asks again. */
  const follow = (id: string) => {
    const value = map.get(id);
    const had = last.get(id) ?? { value: undefined };
    const { value: before, back } = had;
    const { snapshot, output, language, status } = playground.output(id);
    if (signal.aborted || value === before || status === "running") return;
    // Foreign, whatever it says of itself.
    const given = { ...(value as OutputSnapshot), foreign: true };
    // One that is no snapshot leaves the one before; the console says why.
    const shows = value === undefined || validateSnapshot(given).snapshot !== undefined;
    // Right before `seed()` works, a microtask after its call: so the output changes once, and the older one is
    // gone first, since a Reset shows the first it was given. A run that began since keeps both out: its end asks again.
    queueMicrotask(() => {
      if (playground.output(id).status === "running") last.set(id, had);
      else if (shows) back?.();
    });
    if (value !== undefined) {
      const next = playground.seed(given);
      last.set(id, { value, back: shows ? next : back });
      return;
    }
    last.delete(id);
    // Somebody took it out of the map: it goes, also on the page that ran it.
    if (status !== "idle")
      playground.seed({ snapshot, output, language, status: "idle", items: [], foreign: true });
  };
  // Not at once: a run that begins in the same turn, or in the place of another, is under way by then.
  const soon = (id: string): void => queueMicrotask(() => follow(id));
  map.forEach((_, id) => void soon(id));
  shared.observe(({ keysChanged }) => {
    for (const id of keysChanged) if (id !== null) soon(id);
  }, signal);
  playground.addEventListener(
    "playground-items",
    ({ detail }) => {
      if (!detail.final) return;
      const id = detail.output;
      if (!RESULTS.includes(detail.status)) return soon(id);
      shared.write(() => void map.set(id, toStorable(detail)));
      const back = last.get(id)?.back;
      last.set(id, { value: map.get(id) });
      back?.();
    },
    { signal },
  );
}
