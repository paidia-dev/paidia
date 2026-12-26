/**
 * What a playground could not load, asked for again (docs/plan.md D247): the package, the features
 * its options ask for, their parts of the editor, the editor, and what a view misses (`../not-come.ts`).
 * When: at the reader's next turn to the playground (a run, `activate()`, a press, a key or the focus anywhere in it), and once when
 * the browser says `online`. Files alone: no run starts from here, and an autorun that could not
 * be enlisted when the playground was made waits for the reader's Run.
 */
import { logOnce } from "../../data/log-once.ts";
import { onceOnline } from "../../data/online.ts";
import { askEditor } from "./editor-attach.ts";
import { askFeatures } from "./hosts.ts";
import type { AskAgain } from "../not-come.ts";
import type { Parts } from "./parts.ts";
import { askPackage } from "./session.ts";

/** How long after a failure a key asks for nothing, in ms: typing is not one turn a letter. */
const TYPING_MS = 5000;

/** What a playground knows of the files it misses. */
export class AgainState {
  /** Something did not load since it was last asked for. */
  missed = false;
  /** When, by `performance.now()`. */
  at = 0;
  /** Stops waiting for the browser's `online`. */
  offOnline: (() => void) | undefined;
  /** Stops listening for the reader's turn. */
  returning: AbortController | undefined;
  /** How to ask for each thing that a view misses. */
  readonly views = new Set<AskAgain>();
  /** What the console was told, so that a failure that repeats is said once. */
  readonly said = new Set<string>();
}

/**
 * Something of this playground did not load. `error` goes to the console, once, after `before`; none
 * where another place says it.
 */
export function missed(me: Parts, error?: Error, before = ""): void {
  if (me.disposed) return;
  const text = `${before}${error?.message}`;
  if (error && !me.again.said.has(text)) {
    me.again.said.add(text);
    logOnce(error, text);
  }
  me.again.missed = true;
  me.again.at = performance.now();
  if (!me.again.returning) watchMissed(me);
  me.again.offOnline ??= onceOnline(() => {
    me.again.offOnline = undefined;
    askAgain(me);
  });
}

/**
 * What a playground asks for is on its way, the first time or again, and `asked` settles with it. Where the browser
 * comes online before it is known that this failed, what is missing is asked for once more: the requests may be from before.
 */
export function onItsWay(me: Parts, asked: readonly Promise<unknown>[]): void {
  let online = false;
  const off = onceOnline(() => {
    online = true;
  });
  void Promise.allSettled([me.session.ready, me.document.loaded, ...asked]).then(() => {
    off();
    if (online) askAgain(me);
  });
}

/** Asks again for all that did not load, if there is something. */
export function askAgain(me: Parts): void {
  if (!me.again.missed || me.disposed) return;
  me.again.missed = false;
  me.again.offOnline?.();
  me.again.offOnline = undefined;
  unwatchMissed(me);
  askPackage(me);
  askFeatures(me);
  const views = [...me.again.views];
  me.again.views.clear();
  onItsWay(me, [askEditor(me), ...views.map((ask) => ask())]);
}

/** No longer watches for the reader's turn. */
export function unwatchMissed(me: Parts): void {
  me.again.returning?.abort();
  me.again.returning = undefined;
}

/**
 * Watches for the reader's turn while something is missing: in the whole element, where the sentence
 * that says so stands too, or for a model with none in the host of its code.
 */
export function watchMissed(me: Parts): void {
  unwatchMissed(me);
  // The element of a page without a DOM hears nothing.
  const at = [me.options.element, me.attach.host].find(
    (place): place is HTMLElement =>
      typeof (place as Partial<HTMLElement>)?.addEventListener === "function",
  );
  if (!at || !me.again.missed) return;
  me.again.returning = new AbortController();
  const options = { signal: me.again.returning.signal, capture: true, passive: true };
  const back = () => askAgain(me);
  at.addEventListener("focusin", back, options);
  at.addEventListener("pointerdown", back, options);
  at.addEventListener(
    "keydown",
    () => {
      if (performance.now() - me.again.at > TYPING_MS) back();
    },
    options,
  );
}
