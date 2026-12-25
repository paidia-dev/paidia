// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The remote's log (docs/remote.md, "The log"): one JSON object a line, each with `event`, what it
 * is, and `time`. A later release may add an event or a field, never change one. No line holds an
 * address, a ticket, a session's id or a message of the page. Of what a page wrote it holds the
 * names its hello asked for, the origin that was refused, and the reason it closed with, each cut
 * short. What an engine wrote to stderr is in it only where `logStderr` says so, or where the worker
 * ended by itself before it answered and after one message at most: a page's first is
 * `initialize`, which holds nothing of the reader.
 */
import type { CloseWord, TicketResult } from "../protocol/remote.ts";

/** The remote listens. */
export interface StartEvent {
  event: "start";
  time: string;
  version: string;
  /** Where it listens, and where pages reach it. */
  listen: string;
  publicUrl: string;
  jail: string;
  /** `off`: anyone may start an engine. */
  tickets: "required" | "optional" | "off";
  maintenance: boolean;
  /** `<id>.<build>` of each engine. */
  engines: string[];
  /** The limits that decide how many jails run at once (docs/remote.md, "Limits"). */
  jails: number;
  totalMemoryMiB: number;
  totalPids: number;
  /** How many jails of each engine run at once if no other does, by its worker that asks for most. */
  fit: Record<string, number>;
}

/** A connection was turned away before it was given a place. */
export interface RefusedEvent {
  event: "refused";
  time: string;
  /**
   * What the page was told (docs/protocol.md §8.1). A frame that the WebSocket itself refuses, one
   * over the size, is told the code alone and is `protocol` here.
   */
  code: number;
  reason: CloseWord;
  /** The page's origin, where that is the reason, cut to 256 characters. */
  origin?: string;
  /** What was wrong with the ticket, where that is the reason. */
  ticket?: "missing" | Extract<TicketResult, { ok: false }>["reason"];
  /** Why the remote's own program could not take the hello (`start`); the page is told the word alone. */
  error?: string;
  /** What the page asked for, once its hello was read. */
  package?: string;
  build?: string;
  worker?: string;
  /** How many refusals for this reason since its last line have no line of their own. */
  unlogged?: number;
}

/** A session that was taken in ended, also one that the reader left while it waited. */
export interface SessionEvent {
  event: "session";
  time: string;
  package: string;
  build: string;
  worker: string;
  /** How long it waited for a jail, and how long it ran. */
  waitSeconds: number;
  wallSeconds: number;
  cpuSeconds: number;
  /** The most memory its jail held. */
  memoryMiB: number;
  upBytes: number;
  downBytes: number;
  /** The close code sent or received. */
  code: number;
  /** A word of the fixed list; the page's own, cut to 64 characters, if it closed first. */
  reason: string;
  /**
   * What the remote's own program said, where its failure ended the session: the jail could not be
   * started (the page is told `start` alone), or reading or passing on a message failed (1011).
   */
  error?: string;
  /** How much the engine wrote to stderr. */
  stderrBytes: number;
  /** The last 4 KiB of it: with `logStderr`, or if the worker did not start. */
  stderr?: string;
}

/**
 * Something the operator should know: an engine whose every session is refused, or that asks for a
 * limit this remote does not know; what a directory of engines holds beside them; a kernel without
 * Landlock.
 */
export interface WarningEvent {
  event: "warning";
  time: string;
  message: string;
}

/** The remote has ended. */
export interface StopEvent {
  event: "stop";
  time: string;
  /** How long it ran. */
  wallSeconds: number;
}

export type LogEvent = StartEvent | RefusedEvent | SessionEvent | WarningEvent | StopEvent;

/** An event before its time is on it. */
type Untimed<E> = E extends LogEvent ? Omit<E, "time"> : never;
/** Writes one event; the time is the call's. */
export type Log = (event: Untimed<LogEvent>) => void;

/** The log of a remote whose program takes no events: warnings only, on the console. */
const console_ = (event: LogEvent) => {
  if (event.event === "warning") console.warn(event.message);
};

/** Puts the time on each event, second in its line. */
export function logTo(sink: ((event: LogEvent) => void) | undefined): Log {
  const write = sink ?? console_;
  return ({ event, ...rest }) =>
    write({ event, time: new Date().toISOString(), ...rest } as LogEvent);
}

/**
 * An event as its line. JSON leaves the control characters above ASCII and the Unicode line ends as
 * they are, and a page chooses some of the text: a terminal must not read a command in it (U+009B),
 * nor a reader of the log a second line.
 */
export const logLine = (event: LogEvent): string =>
  JSON.stringify(event).replace(
    /[\u007f-\u009f\u2028\u2029]/g,
    (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );

/** Seconds from milliseconds, to the millisecond. */
export const seconds = (ms: number): number => Math.max(0, Math.round(ms)) / 1000;

const MINUTE = 60_000;
/** The lines a minute that one reason of a refusal writes. */
const LINES = 20;

/**
 * Counts the refusals by their word, and says which get a line: a client can be refused as fast as
 * it connects, so each reason has `LINES` a minute, and its next line says how many had none.
 */
export class Refusals {
  readonly counts: Partial<Record<CloseWord, number>> = {};
  #windows = new Map<CloseWord, { start: number; lines: number; unlogged: number }>();

  /** Counts one; what its line says of those before it, or undefined where it gets none. */
  add(word: CloseWord, now = Date.now()): { unlogged?: number } | undefined {
    this.counts[word] = (this.counts[word] ?? 0) + 1;
    let window = this.#windows.get(word);
    if (!window || now - window.start >= MINUTE) {
      window = { start: now, lines: 0, unlogged: window?.unlogged ?? 0 };
      this.#windows.set(word, window);
    }
    if (window.lines >= LINES) {
      window.unlogged++;
      return undefined;
    }
    window.lines++;
    const { unlogged } = window;
    window.unlogged = 0;
    return unlogged > 0 ? { unlogged } : {};
  }
}
