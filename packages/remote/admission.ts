// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Admission: who may hold a socket and a jail (docs/plan.md D71).
 *
 * - Pre-auth sockets (handshake done, no session yet) are capped per address
 *   and in all, and a hello comes within `helloMs` (`CONSTANTS`, ./limits.ts): a wrong Origin gets its
 *   close after the handshake, so this bounds a hostile page's probing. When all places are taken, the
 *   one that has waited longest makes room, so connections that say nothing keep no reader out (D238).
 * - A hello is one decision. A client's queued and running hellos count
 *   against its cap, and its hellos in a minute against its rate, so a script
 *   cannot park sockets in the queue.
 * - Jails are limited in all, and by the memory and the tasks each applies for (`Need`):
 *   a hello that would take the running jails over one of the three waits in a bounded queue,
 *   first in, first out, until `queueSeconds` pass.
 * - The one thread that serves every session is limited too (D221): reading what a client sends and
 *   relaying what its workers write each have a share of it (`shareMsPerSecond`), over all the
 *   client's sessions. What it does beyond is for the session to say (./session.ts).
 */
import { type Bucket, bucketOf } from "./bucket.ts";
import type { Constants } from "./limits.ts";
import type { JailLimits } from "./sandbox.ts";

export interface AdmissionLimits {
  /** Jails running at once. */
  jails: number;
  /** The memory they may be promised together. */
  totalMemoryMiB: number;
  /** The processes and threads they may have together. */
  totalPids: number;
  /** A client's queued and running hellos. */
  sessionsPerClient: number;
  /** A client's hellos in a minute. */
  startsPerMinute: number;
  /** Hellos that may wait, and how long each. */
  queuePlaces: number;
  queueSeconds: number;
}

/** What a jail takes of the budgets that all share: its limits. */
export type Need = Pick<JailLimits, "memoryMiB" | "pids">;

export type Refusal =
  | { refused: "client-limit" | "rate"; retrySeconds: number }
  | { refused: "queue-full"; retrySeconds: number };

/** The constants that admission counts by. */
export type AdmissionConstants = Pick<
  Constants,
  "greetings" | "greetingsPerAddress" | "shareMsPerSecond" | "shareBurstMs"
>;

/** A socket's place until it has a session. */
export interface Greeting {
  /** Whether its hello is being read: then it is not pushed out. */
  heard: boolean;
  /** Frees the place, once. */
  release(): void;
}

/** A hello's place in the line; `ready` resolves when a jail may start. */
export interface Entry {
  /** The place in the line, 1 for the next one in; 0 once admitted. */
  place(): number;
  ready: Promise<void>;
  /** Calls `handler` when the place changes. */
  onPlace(handler: (place: number) => void): void;
  /** Ends the entry, whatever its state: frees its slot or leaves the queue. */
  release(): void;
  /**
   * What its client may take of the thread, in milliseconds and in all its sessions: for the messages
   * it sends, and for what its workers write.
   */
  readonly reading: Bucket;
  readonly relaying: Bucket;
}

export class QueueTimeout extends Error {}

const MINUTE = 60_000;

/** What is kept of one client. */
interface Client {
  /** Its queued and running hellos, and when those of the last minute came. */
  active: number;
  hellos: number[];
  reading: Bucket;
  relaying: Bucket;
}

interface Waiter {
  /** What this hello's jail is promised. */
  need: Need;
  admit: () => void;
  fail: (error: Error) => void;
  changed: () => void;
}

export class Admission {
  readonly limits: AdmissionLimits;
  #running = 0;
  #promised: Need = { memoryMiB: 0, pids: 0 };
  readonly #constants: AdmissionConstants;
  readonly #queue: Waiter[] = [];
  readonly #clients = new Map<string, Client>();
  /** The sockets with no session yet, the oldest first, and how many each address has. */
  readonly #greetings = new Set<Greeting & { pushOut: () => void }>();
  readonly #perAddress = new Map<string, number>();
  /** When the clients that are gone were last forgotten. */
  #swept = 0;

  constructor(limits: AdmissionLimits, constants: AdmissionConstants) {
    this.limits = limits;
    this.#constants = constants;
  }

  /** Whether a jail may start beside the running ones. */
  #fits({ memoryMiB, pids }: Need): boolean {
    return (
      this.#running < this.limits.jails &&
      this.#promised.memoryMiB + memoryMiB <= this.limits.totalMemoryMiB &&
      this.#promised.pids + pids <= this.limits.totalPids
    );
  }

  get running(): number {
    return this.#running;
  }

  /** What the running jails are promised together. */
  get promised(): Need {
    return { ...this.#promised };
  }

  get waiting(): number {
    return this.#queue.length;
  }

  /**
   * A place for a socket until it has a session. Undefined when its address has all of its own. When all
   * places are taken, the socket that has waited longest is pushed out for it, but for those whose
   * hello is being read.
   */
  preauth(address: string, pushOut: () => void): Greeting | undefined {
    const mine = this.#perAddress.get(address) ?? 0;
    if (mine >= this.#constants.greetingsPerAddress) return undefined;
    if (this.#greetings.size >= this.#constants.greetings) {
      const oldest = [...this.#greetings].find((greeting) => !greeting.heard);
      if (!oldest) return undefined;
      oldest.release();
      oldest.pushOut();
    }
    const greeting = {
      heard: false,
      pushOut,
      release: () => {
        if (!this.#greetings.delete(greeting)) return;
        const left = (this.#perAddress.get(address) ?? 1) - 1;
        if (left <= 0) this.#perAddress.delete(address);
        else this.#perAddress.set(address, left);
      },
    };
    this.#greetings.add(greeting);
    this.#perAddress.set(address, mine + 1);
    return greeting;
  }

  /**
   * Decides one hello from `client`. `asked` is what its jail applies for: it counts against each
   * budget, at most the whole of it (a jail larger than that runs alone).
   */
  enter(client: string, asked: Need): Entry | Refusal {
    const need: Need = {
      memoryMiB: Math.min(asked.memoryMiB, this.limits.totalMemoryMiB),
      pids: Math.min(asked.pids, this.limits.totalPids),
    };
    const now = Date.now();
    // Addresses are kept in memory for the rate windows only.
    if (this.#clients.size > 1024 && now - this.#swept >= 1000) {
      this.#swept = now;
      for (const [key, s] of this.#clients)
        if (s.active === 0 && s.hellos.every((t) => now - t >= MINUTE)) this.#clients.delete(key);
    }
    const { shareMsPerSecond, shareBurstMs } = this.#constants;
    const share = () => bucketOf(shareMsPerSecond, shareBurstMs);
    const state: Client = this.#clients.get(client) ?? {
      active: 0,
      hellos: [],
      reading: share(),
      relaying: share(),
    };
    state.hellos = state.hellos.filter((t) => now - t < MINUTE);
    this.#clients.set(client, state);
    const oldest = state.hellos[0];
    if (state.hellos.length >= this.limits.startsPerMinute && oldest !== undefined) {
      this.#forgetIdle(client);
      return { refused: "rate", retrySeconds: (oldest + MINUTE - now) / 1000 };
    }
    state.hellos.push(now);
    if (state.active >= this.limits.sessionsPerClient)
      return { refused: "client-limit", retrySeconds: 10 };
    // One that would fit waits too behind those that came before it.
    const waits = this.#queue.length > 0 || !this.#fits(need);
    if (waits && this.#queue.length >= this.limits.queuePlaces)
      return { refused: "queue-full", retrySeconds: 10 };
    state.active++;

    let status: "waiting" | "running" | "done" = "waiting";
    let handler: ((place: number) => void) | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const waiter = { need } as Waiter;
    const ready = new Promise<void>((resolve, reject) => {
      waiter.admit = () => {
        clearTimeout(timer);
        status = "running";
        this.#running++;
        this.#promised.memoryMiB += need.memoryMiB;
        this.#promised.pids += need.pids;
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
        this.#promised.memoryMiB -= need.memoryMiB;
        this.#promised.pids -= need.pids;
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
    if (!waits) waiter.admit();
    else {
      this.#queue.push(waiter);
      timer = setTimeout(() => {
        const at = this.#queue.indexOf(waiter);
        if (at < 0) return;
        this.#queue.splice(at, 1);
        waiter.fail(new QueueTimeout("the wait passed queueSeconds"));
        for (const w of this.#queue.slice(at)) w.changed();
      }, this.limits.queueSeconds * 1000);
    }
    return {
      place,
      ready,
      onPlace: (h) => {
        handler = h;
      },
      release,
      reading: state.reading,
      relaying: state.relaying,
    };
  }

  #drain(): void {
    // First in, first out: a head that does not fit holds the ones behind it.
    for (let next = this.#queue[0]; next && this.#fits(next.need); next = this.#queue[0]) {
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
