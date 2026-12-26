/**
 * Whether an engine's sandbox frame still lives (docs/plan.md D231). The process that runs the
 * frames of a page can end alone, by a program that takes all memory or by the system, and the browser tells the
 * page nothing. So the frame is asked: before a restart keeps it, before a run goes to it, and while a start
 * or a run is under way in it. Nothing is asked while nothing is.
 *
 * A frame answers whatever its workers compute, for they have threads of their own. A program that sends
 * without end can hold its answer back, so where a start or a run is at stake each word of the frame counts too,
 * and it has longer (`BUSY_MS`).
 *
 * A frame that a script of the page took out of it is gone at once, and the page can see that itself (D247):
 * nothing is waited for, and the console is told so, or nothing where nothing was under way.
 */

import { PlaygroundError } from "../../protocol/index.ts";
import type { Launcher } from "../sandbox.ts";

/** How often the frame is asked while a start or a run is under way, in ms. */
export const ASK_MS = 3_000;

/**
 * How long a frame has to answer while nothing is under way in it, in ms: one wrongly taken for dead costs
 * the compilation of its modules.
 */
export const ANSWER_MS = 2_000;

/** How long it has while a start or a run is, in ms: one wrongly taken for dead would end that. */
export const BUSY_MS = 6_000;

export class FrameWatch {
  /** Rejects once the frame is gone under what was under way. */
  readonly lost: Promise<never>;
  readonly #ask: (ms: number) => Promise<boolean>;
  readonly #removed: () => boolean;
  readonly #onLost: (fault: PlaygroundError) => void;
  #reject!: (fault: PlaygroundError) => void;
  /** How many starts and runs are under way. */
  #under = 0;
  /** The round of questions that goes on: one ends as nothing is under way any more. */
  #round = 0;
  #timer: ReturnType<typeof setTimeout> | undefined;

  /** `onLost` is told once that the frame is gone under what was under way. */
  constructor(
    ask: NonNullable<Launcher["alive"]>,
    onLost: (fault: PlaygroundError) => void,
    { removed = () => false, onRemoved }: Pick<Launcher, "removed" | "onRemoved"> = {},
  ) {
    this.#ask = ask;
    this.#removed = removed;
    onRemoved?.(() => {
      if (this.busy) this.#lose();
    });
    this.#onLost = onLost;
    this.lost = new Promise((_, reject) => {
      this.#reject = reject;
    });
    this.lost.catch(() => {});
  }

  /** Whether a start or a run is under way, and the frame is asked for it. */
  get busy(): boolean {
    return this.#under > 0;
  }

  /** Whether a script of the page took the frame out of it. */
  get removed(): boolean {
    return this.#removed();
  }

  /** Whether the frame answers now, with nothing under way in it. */
  answers(): Promise<boolean> {
    return this.#ask(ANSWER_MS);
  }

  /** A start or a run begins: the frame is asked until each that began is over, which calling the result says. */
  begin(): () => void {
    if (this.#under++ === 0) void this.#look(++this.#round);
    return () => {
      if (--this.#under === 0) this.end();
    };
  }

  /** Asks no more: nothing is under way, or the frame was closed. */
  end(): void {
    this.#round++;
    clearTimeout(this.#timer);
  }

  async #look(round: number): Promise<void> {
    while (await this.#ask(BUSY_MS)) {
      if (round !== this.#round) return;
      await new Promise((resolve) => {
        this.#timer = setTimeout(resolve, ASK_MS);
      });
    }
    if (round === this.#round) this.#lose();
  }

  #lose(): void {
    this.end();
    const fault = frameGone(this.removed);
    this.#onLost(fault);
    this.#reject(fault);
  }
}

/** What the console is told of a frame that is gone. `removed`: a script of the page took it out. */
export const frameGone = (removed: boolean) =>
  new PlaygroundError(
    "engine-restarted",
    removed
      ? "a script of this page removed the sandbox frame (an <iframe> beside the <body>), and what ran in it ended"
      : "the sandbox frame does not answer: the browser ended its process, as when a program takes too much memory, or a program keeps the frames of this page busy",
  );

/** What `work` of a start in the watched frame gives, or the loss of the frame if that comes first. */
export async function starting<T>(watch: FrameWatch | undefined, work: Promise<T>): Promise<T> {
  if (!watch) return work;
  const over = watch.begin();
  try {
    return await Promise.race([work, watch.lost]);
  } finally {
    over();
  }
}
