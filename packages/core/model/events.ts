/**
 * The events a playground dispatches (docs/plan.md D137), by name and detail. A feature that
 * emits one of its own declares it here from its own module (interface augmentation), under a
 * name with a dot (`acme.graded`). The element forwards every one of them through
 * `model.onEvent`, so a page and every wrapper hear them typed.
 */

import type { ItemsDetail } from "../../data/snapshot.ts";
import type { TextChange } from "../changes.ts";
import type { CodeRange, Diagnostic, PlaygroundState } from "./types.ts";

/**
 * An event's name the model dispatches and forwards: the framework's own (`playground-…`), or a
 * site feature's, with a dot. Never a platform event's (`click`, `submit`, `command`).
 */
export function forwarded(name: string): boolean {
  return name.startsWith("playground-") || name.includes(".");
}

/** Each event's detail, by the event's name. */
export interface PlaygroundEvents {
  /** The package, the engine, the server or the editor changed state. */
  "playground-state": PlaygroundState;
  /**
   * The code changed here: the reader's edit, a Reset, `insertText()` or a fix. Not the site's own
   * write. `by`: `reader` also for what their press of Reset or of the solution's button changed;
   * `foreign` for text from elsewhere that an editor extension put in the code (D192).
   */
  "playground-change": Readonly<{
    changes: readonly Readonly<TextChange>[];
    code: string;
    by: "site" | "reader" | "foreign";
  }>;
  /** An output's items changed. */
  "playground-items": ItemsDetail;
  /** The language server's diagnostics changed. */
  "playground-diagnostics": { diagnostics: Diagnostic[] };
  /** Ranges of the code were linked or unlinked: from hovering the editor, or a mark. */
  "playground-link": { ranges: CodeRange[] | null; origin: "hover" | "mark" };
  /** The reader changed what an output is given up front (D91): its input text, arguments or options. */
  "playground-input": { output: string };
}

/** The events as `addEventListener` types them. */
export type PlaygroundEventMap = {
  [K in keyof PlaygroundEvents]: CustomEvent<PlaygroundEvents[K]>;
};

/** What a listener of `model.onEvent` is told beside the name and the detail. */
export interface PlaygroundEventInit {
  readonly cancelable: boolean;
}

/** Each event as a listener's arguments: its name, its detail, then `Tail`. */
export type PlaygroundEventArgs<Tail extends unknown[]> = {
  [K in keyof PlaygroundEvents]: [name: K, detail: PlaygroundEvents[K], ...tail: Tail];
}[keyof PlaygroundEvents];

/**
 * Hears every event the playground dispatches (`model.onEvent`): its name, detail and whether
 * it may be cancelled; a test of the name narrows the detail. Returning `false` cancels it for
 * the one that dispatched it.
 */
export type PlaygroundEventListener = (
  ...event: PlaygroundEventArgs<[init: PlaygroundEventInit]>
) => unknown;

/** The same listener of the name and the detail alone. */
export type PlaygroundEventDetailListener = (...event: PlaygroundEventArgs<[]>) => unknown;

/**
 * The same listener written for any event by its name's type (a forwarder), or one of the name
 * alone, or of nothing.
 */
export type PlaygroundEventForwarder = <K extends keyof PlaygroundEvents>(
  name: K,
  detail: PlaygroundEvents[K],
  init: PlaygroundEventInit,
) => unknown;
