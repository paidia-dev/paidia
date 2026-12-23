// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Admission: who may hold a socket and a jail (docs/plan.md D71).
 *
 * - Pre-auth sockets (handshake done, no hello yet) are capped per address
 *   and in all, and each lives at most `helloMs`: a wrong Origin gets its
 *   close after the handshake, so this bounds a hostile page's probing.
 * - A hello is one decision. A client's queued and running hellos count
 *   against its cap, and its hellos in a minute against its rate, so a script
 *   cannot park sockets in the queue.
 * - Jails are limited in all, and, when a memory budget is given, by the memory
 *   each applies for (its `memoryMiB`): a hello that would take the running
 *   jails over either waits in a bounded queue, first in, first out, until
 *   `queueMs` passes.
 */

export interface AdmissionLimits {
  /** Jails running at once. */
  jails: number;
  /** A client's queued and running hellos. */
  perClient: number;
  /** A client's hellos in a minute. */
  perMinute: number;
  /** Hellos that may wait. */
  queueMax: number;
  queueMs: number;
  preauthPerAddress: number;
  preauthTotal: number;
}

export type Refusal =
  | { refused: "client-limit" | "rate"; retrySeconds: number }
  | { refused: "queue-full"; retrySeconds: number };

/** A hello's place in the line; `ready` resolves when a jail may start. */
export interface Entry {
  /** The place in the line, 1 for the next one in; 0 once admitted. */
  place(): number;
  ready: Promise<void>;
  /** Calls `handler` when the place changes. */
  onPlace(handler: (place: number) => void): void;
  /** Ends the entry, whatever its state: frees its slot or leaves the queue. */
  release(): void;
}

export class QueueTimeout extends Error {}

const MINUTE = 60_000;

interface Waiter {
  /** The memory this hello's jail takes, in MiB (0 without a budget). */
  memoryMiB: number;
  admit: () => void;
  fail: (error: Error) => void;
  changed: () => void;
}

export class Admission {
  readonly limits: AdmissionLimits;
  #running = 0;
  #usedMiB = 0;
  /** What the running jails' memory may sum to, in MiB; undefined: only their count is limited. */
  readonly #budgetMiB: number | undefined;
  readonly #queue: Waiter[] = [];
  readonly #clients = new Map<string, { active: number; hellos: number[] }>();
  readonly #preauth = new Map<string, number>();
  #preauthTotal = 0;

  constructor(limits: AdmissionLimits, budgetMiB?: number) {
    this.limits = limits;
    this.#budgetMiB = budgetMiB;
  }

  /** Whether a jail of `memoryMiB` may start beside the running ones. */
  #fits(memoryMiB: number): boolean {
    return (
      this.#running < this.limits.jails &&
      (this.#budgetMiB === undefined || this.#usedMiB + memoryMiB <= this.#budgetMiB)
    );
  }

  get running(): number {
    return this.#running;
  }

  get waiting(): number {
    return this.#queue.length;
  }

  /** A slot for a socket before its hello; undefined when the address or the server is full. */
  preauth(address: string): (() => void) | undefined {
    const mine = this.#preauth.get(address) ?? 0;
    if (mine >= this.limits.preauthPerAddress || this.#preauthTotal >= this.limits.preauthTotal)
      return undefined;
    this.#preauth.set(address, mine + 1);
    this.#preauthTotal++;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.#preauthTotal--;
      const left = (this.#preauth.get(address) ?? 1) - 1;
      if (left <= 0) this.#preauth.delete(address);
      else this.#preauth.set(address, left);
    };
  }

  /**
   * Decides one hello from `client`. `memoryMiB` is what its jail will apply for; it counts
   * against the budget, at most the whole budget (a jail larger than it runs alone).
   */
  enter(client: string, memoryMiB = 0): Entry | Refusal {
    const weight = Math.min(memoryMiB, this.#budgetMiB ?? 0);
    const now = Date.now();
    // Addresses are kept in memory for the rate windows only.
    if (this.#clients.size > 1024)
      for (const [key, s] of this.#clients)
        if (s.active === 0 && s.hellos.every((t) => now - t >= MINUTE)) this.#clients.delete(key);
    const state = this.#clients.get(client) ?? { active: 0, hellos: [] };
    state.hellos = state.hellos.filter((t) => now - t < MINUTE);
    this.#clients.set(client, state);
    const oldest = state.hellos[0];
    if (state.hellos.length >= this.limits.perMinute && oldest !== undefined) {
      this.#forgetIdle(client);
      return { refused: "rate", retrySeconds: (oldest + MINUTE - now) / 1000 };
    }
    state.hellos.push(now);
    if (state.active >= this.limits.perClient) return { refused: "client-limit", retrySeconds: 10 };
    if (!this.#fits(weight) && this.#queue.length >= this.limits.queueMax)
      return { refused: "queue-full", retrySeconds: 10 };
    state.active++;

    let status: "waiting" | "running" | "done" = "waiting";
    let handler: ((place: number) => void) | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const waiter = { memoryMiB: weight } as Waiter;
    const ready = new Promise<void>((resolve, reject) => {
      waiter.admit = () => {
        clearTimeout(timer);
        status = "running";
        this.#running++;
        this.#usedMiB += weight;
        resolve();
      };
      waiter.fail = reject;
      waiter.changed = () => handler?.(place());
    });
    ready.catch(() => {});
    const place = () => (status === "waiting" ? this.#queue.indexOf(waiter) + 1 : 0);
    const release = () => {
      if (status === "done") return;
      if (status === "running") {
        this.#running--;
        this.#usedMiB -= weight;
      } else {
        const at = this.#queue.indexOf(waiter);
        if (at >= 0) this.#queue.splice(at, 1);
        clearTimeout(timer);
        waiter.fail(new QueueTimeout("released while waiting"));
        for (const w of this.#queue.slice(at)) w.changed();
      }
      status = "done";
      state.active--;
      this.#forgetIdle(client);
      this.#drain();
    };
    if (this.#queue.length === 0 && this.#fits(weight)) waiter.admit();
    else {
      this.#queue.push(waiter);
      timer = setTimeout(() => {
        const at = this.#queue.indexOf(waiter);
        if (at < 0) return;
        this.#queue.splice(at, 1);
        waiter.fail(new QueueTimeout("the wait passed queueMs"));
        for (const w of this.#queue.slice(at)) w.changed();
      }, this.limits.queueMs);
    }
    return {
      place,
      ready,
      onPlace: (h) => {
        handler = h;
      },
      release,
    };
  }

  #drain(): void {
    // First in, first out: a head that does not fit holds the ones behind it.
    for (let next = this.#queue[0]; next && this.#fits(next.memoryMiB); next = this.#queue[0]) {
      this.#queue.shift();
      next.admit();
      for (const w of this.#queue) w.changed();
    }
  }

  #forgetIdle(client: string): void {
    const state = this.#clients.get(client);
    if (state && state.active === 0 && state.hellos.length === 0) this.#clients.delete(client);
  }
}
