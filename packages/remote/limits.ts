// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The limits of a remote (docs/remote.md, "Limits"). What an operator has a reason to change is a
 * row of `LIMITS` or `JAIL_LIMITS`: its schema, its default and what it is for. The schema of
 * `limits` in the settings file and in `serveEngines({ limits })`, the TypeScript types and the
 * document's tables all come from these rows. Every other number is one of `CONSTANTS`, which the
 * document states: a setting can be added later, never taken away.
 *
 * A key that no row names is refused, and so is a number out of its range: a misspelt limit must
 * not leave the default in place unnoticed. Each is an integer. A bound other than 0 is what the
 * code that reads the field needs:
 *
 * - `jails`, `sessionsPerClient` and `startsPerMinute` at least 1: 0 would refuse every session,
 *   which is what maintenance is for.
 * - A jail's `memoryMiB` at most 2^33: the cgroup's `memory.max` takes the bytes as a whole number,
 *   and 2^33 MiB is 2^53 bytes, the largest a number holds exactly.
 * - Seconds at most 2147483 (2^31 - 1 ms): Node fires a longer timer after 1 ms. A jail's at least
 *   1, as the welcome says them and a page asks for them.
 * - `maintenanceRetrySeconds` at most 999999: the close reason's `retry=` holds six digits.
 * - A jail's `pids` from 8 to 2^22 (`JAIL_PIDS`, the engine's request has the same bounds):
 *   bubblewrap's monitor and init and a runtime's own threads come before a worker's first, and
 *   2^22 is the most a cgroup's `pids.max` takes.
 *
 * How many jails run is three budgets, each counted by what a jail asks for (./admission.ts): their
 * number, their memory and their tasks. The last two are by default what the service's own limits
 * leave beside the supervisor (`roomFor`), so a jail meets its own limit, which the page is told,
 * before the service's, which would end a process with no word.
 */
import { own } from "../protocol/freeze.ts";
import { applyLimit, JAIL_PIDS } from "../protocol/remote.ts";
import {
  type Infer,
  number,
  object,
  type Optional,
  optional,
  type Schema,
} from "../protocol/schema.ts";
import type { AdmissionLimits, Need } from "./admission.ts";
import type { JailLimits } from "./sandbox.ts";

const MiB = 1024 * 1024;
/** The longest delay a Node timer keeps, in whole seconds. */
export const MAX_SECONDS = Math.floor((2 ** 31 - 1) / 1000);

const integer = (minimum: number, maximum?: number) =>
  number({ integer: true, minimum, ...(maximum === undefined ? {} : { maximum }) });

/** One limit: its schema, its default (in words where the machine decides), and what it is for. */
interface Row {
  readonly schema: Schema<number>;
  readonly default: number | string;
  readonly description: string;
}

/** The limits of the whole remote. */
export const LIMITS = {
  jails: {
    schema: integer(1),
    default: "twice the CPUs",
    description: "How many jails run at once, where their memory and their processes leave room.",
  },
  totalMemoryMiB: {
    schema: integer(1, 2 ** 33),
    default: "the memory of the service (`MemoryMax=`, or the machine's), less 192 for the remote",
    description:
      "The memory that the running jails may be promised together, each its limit and 12 for what the remote holds of its session. A jail that needs more than all of it runs alone.",
  },
  totalPids: {
    schema: integer(JAIL_PIDS.minimum, JAIL_PIDS.maximum),
    default: "the tasks of the service (`TasksMax=`), less 64 for the remote",
    description:
      "The processes and threads that the running jails may have together, each jail counted by its limit.",
  },
  sessionsPerClient: {
    schema: integer(1),
    default:
      "8, or one less than the jails of `defaults` that run at once, where that is less; at least 2",
    description:
      "How many sessions one reader has, running and waiting. A reader is a ticket's `sub`, else an address (an IPv6 /64).",
  },
  startsPerMinute: {
    schema: integer(1),
    default: 30,
    description: "How many sessions one reader starts in a minute.",
  },
  queuePlaces: {
    schema: integer(0),
    default: 16,
    description: "How many sessions wait for a jail when all are taken. 0: none waits.",
  },
  queueSeconds: {
    schema: integer(0, MAX_SECONDS),
    default: 20,
    description: "How long one of them waits before it is refused.",
  },
  maintenanceRetrySeconds: {
    schema: integer(0, 999_999),
    default: 30,
    description: "When a page that is refused in maintenance is told to try again.",
  },
} as const satisfies Record<string, Row>;

/** The limits of one jail: `defaults`, `caps` and `floors` hold some of them. */
export const JAIL_LIMITS = {
  memoryMiB: {
    schema: integer(1, 2 ** 33),
    default: 512,
    cap: 4096,
    description: "The memory of the jail, with what it writes to `/work` and `/tmp`; no swap.",
  },
  cpuSeconds: {
    schema: integer(1, MAX_SECONDS),
    default: 300,
    cap: 3600,
    description: "The CPU time of the session, on one CPU.",
  },
  wallSeconds: {
    schema: integer(1, MAX_SECONDS),
    default: 1800,
    cap: 7200,
    description: "How long the session lasts.",
  },
  idleSeconds: {
    schema: integer(1, MAX_SECONDS),
    default: 600,
    cap: 3600,
    description: "How long it lasts with no message either way.",
  },
  busySeconds: {
    schema: integer(1, MAX_SECONDS),
    default: 60,
    cap: 600,
    description:
      "How long it may use more than half a CPU and send nothing. Where the machine is short of CPUs: how much CPU time, while it always wants more.",
  },
  pids: {
    schema: integer(JAIL_PIDS.minimum, JAIL_PIDS.maximum),
    default: 128,
    cap: 512,
    description:
      "The processes and threads. An engine that states a need above the cap is refused, not cut.",
  },
  diskMiB: {
    schema: integer(1, 2 ** 33),
    default: 64,
    cap: 1024,
    description:
      "The size of `/work`, and of the largest file. What is written there counts as memory.",
  },
} as const satisfies Record<
  keyof JailLimits,
  Omit<Row, "default"> & { readonly default: number; readonly cap: number }
>;

/** A table's schemas as an object's shape, each key optional. */
export const shapeOf = <R extends Record<string, { readonly schema: Schema<unknown> }>>(
  rows: R,
): { [K in keyof R]: Optional<Infer<R[K]["schema"]>> } =>
  Object.fromEntries(
    Object.entries(rows).map(([name, row]) => [name, optional(row.schema)]),
  ) as never;

const jailSchema = object(shapeOf(JAIL_LIMITS), { strict: true });
export const limitsSettingSchema = object(
  {
    ...shapeOf(LIMITS),
    defaults: optional(jailSchema),
    caps: optional(jailSchema),
    floors: optional(jailSchema),
  },
  { strict: true },
);

/** What an operator sets: `limits` of the settings file and of `serveEngines()`. */
export type LimitSettings = Infer<typeof limitsSettingSchema>;

/** The limits in force, each with its value. */
export interface RemoteLimits extends AdmissionLimits {
  /** When a refusal in maintenance tells the page to try again. */
  maintenanceRetrySeconds: number;
  /** What a jail gets when its engine asks for nothing. */
  defaults: JailLimits;
  /** The most an engine may ask of a jail. */
  caps: JailLimits;
  /**
   * The least a jail gets, whatever the page or the engine asks (D93): a floor
   * keeps a page from starving the engine it runs. Each is at most its cap.
   */
  floors: Partial<JailLimits>;
}

/**
 * The numbers that are no settings, each with its unit in its name (docs/remote.md, "Limits",
 * states those a reader or an engine can meet).
 */
export const CONSTANTS = {
  /** The largest frame from the page, and to it. */
  upBytes: 1 * MiB,
  downBytes: 4 * MiB,
  /**
   * Frames a second from the page, pings and pongs among them. A message may come in several, which
   * `ws` does not tell of: Chromium sends 1 MiB in 17, Firefox and WebKit in one.
   */
  framesPerSecond: 100,
  messageFrames: 256,
  /**
   * The pieces that the network may bring without a whole message among them, however many frames
   * they are, pings and pongs too: `ws` counts those of one frame alone. A packet holds 500 bytes and
   * more, so 1 MiB comes in some 2,000 at most.
   */
  messagePieces: 4096,
  /**
   * How long the one thread that serves every session may work for one reader in each second, over
   * all of that reader's sessions, and how much of it may be saved up: once for reading the page's
   * messages and once for relaying what the workers write (D221). A megabyte of text is read in
   * about 3 ms, one of short keys, the slowest that was found, in 40 to 70. So each way takes
   * about a twentieth of a processor, whatever is sent.
   */
  shareMsPerSecond: 50,
  shareBurstMs: 100,
  /**
   * What a piece of a worker's output counts beside the time that relaying it took: Node read it
   * before, in 3 µs for a byte and 20 to 60 for a full pipe. Without it a worker that writes single
   * bytes keeps the thread busy and uses nothing of the share.
   */
  pieceMs: 0.05,
  /**
   * The same for a piece of what a page sends: one of a single byte takes 3 to 10 µs. The packets of
   * a megabyte add 7 ms.
   */
  packetMs: 0.01,
  /**
   * The hello's deadline after the handshake, and all that a connection may send before its welcome:
   * anybody may connect.
   */
  helloMs: 5000,
  helloBytes: 16 * 1024,
  /** Two pings missed end a session: a pong has two of these to come back. */
  pingMs: 25_000,
  /** How long a connection lasts once either side has asked for its end: then it is cut. */
  closeMs: 3000,
  /** The connections with no session yet, of one address and in all. */
  greetingsPerAddress: 8,
  greetings: 256,
  /**
   * What waits for a slow page before its process is made to wait with more, and before a run that
   * the remote would answer itself ends the session (4429 `rate`).
   */
  backlogBytes: 256 * 1024,
  /**
   * What may wait for a process that does not read, as while it computes; more ends the session (4429
   * `rate`). It holds the 1 MiB of the longest message, or 400 versions of a program of 10 KB.
   */
  workerBacklogBytes: 4 * MiB,
  /** What a message that waits counts beside its bytes: the objects that hold it, some 200 to 500 bytes. */
  messageBytes: 512,
  /**
   * The output that a session may save up, and what comes back of it each second: one that has used
   * it up ends (4507 `output`). Four of the longest messages fit in at once.
   */
  outputBurstBytes: 16 * MiB,
  outputPerSecondBytes: 1 * MiB,
  /**
   * How often a jail's CPU time is read: a jail runs on one CPU, so it outruns its CPU limit by one
   * tick at most, a quarter of the smallest (1 s).
   */
  monitorMs: 250,
};
export type Constants = typeof CONSTANTS;

const jailDefaults = (which: "default" | "cap"): JailLimits =>
  Object.fromEntries(
    Object.entries(JAIL_LIMITS).map(([name, row]) => [name, row[which]]),
  ) as unknown as JailLimits;

/** The fields of `over` that are given: one set to `undefined` is absent, as the schema reads it. */
const given = <T extends object>(over: T | undefined): Partial<T> =>
  Object.fromEntries(
    Object.entries(over ?? {}).filter(([, value]) => value !== undefined),
  ) as Partial<T>;

/** What the service, or the jails of a sandbox, may use in all (`serviceBudget`, ./cgroup.ts; `Sandbox.budget`). */
export interface ServiceBudget {
  memoryMiB: number;
  /** Processes and threads; `Infinity` where nothing limits them. */
  tasks: number;
}

/**
 * What the supervisor keeps of it: its own memory, with the connections that have no session yet, and
 * its threads with the shells that start jails.
 */
export const SUPERVISOR: ServiceBudget = { memoryMiB: 192, tasks: 64 };

/**
 * The most that its process holds of one session besides: a message of each side that is not whole yet,
 * or that the other side has not read, behind what waits there already; and 2 MiB for the objects
 * around them and what the allocator keeps (11.3 in all were measured, both ways full). The system's
 * buffers for the connection are not in it.
 */
export const SESSION_MIB = Math.ceil(
  (CONSTANTS.upBytes +
    CONSTANTS.workerBacklogBytes +
    CONSTANTS.downBytes +
    CONSTANTS.backlogBytes +
    2 * MiB) /
    MiB,
);

/** What the machine holds of jails, where no setting says. */
export type Room = Pick<RemoteLimits, "jails" | "totalMemoryMiB" | "totalPids">;

/** The room for at most `jails` within what the service may use. Throws where there is none. */
export function roomFor(service: ServiceBudget, jails: number): Room {
  const totalPids = Math.min(service.tasks - SUPERVISOR.tasks, JAIL_PIDS.maximum);
  const totalMemoryMiB = Math.floor(service.memoryMiB - SUPERVISOR.memoryMiB);
  if (totalPids < JAIL_PIDS.minimum)
    throw new Error(
      `the service's pids.max (${service.tasks}) holds no jail beside the remote's own ${SUPERVISOR.tasks} tasks: raise TasksMax=`,
    );
  if (totalMemoryMiB < 1)
    throw new Error(
      `the service's memory (${Math.floor(service.memoryMiB)} MiB) holds no jail beside the remote's own ${SUPERVISOR.memoryMiB} MiB: raise MemoryMax=`,
    );
  return { jails, totalMemoryMiB, totalPids };
}

/** The most sessions of one reader, where no setting says. */
const SESSIONS_PER_CLIENT = 8;

/**
 * The limits in force: `settings` over the built-in ones, `defaults`, `caps` and `floors` field by
 * field, on a machine with `room` for jails.
 */
export function limitsWith(settings: LimitSettings, room: Room): RemoteLimits {
  const limits: RemoteLimits = {
    ...room,
    sessionsPerClient: SESSIONS_PER_CLIENT,
    startsPerMinute: LIMITS.startsPerMinute.default,
    queuePlaces: LIMITS.queuePlaces.default,
    queueSeconds: LIMITS.queueSeconds.default,
    maintenanceRetrySeconds: LIMITS.maintenanceRetrySeconds.default,
    ...given(settings),
    defaults: { ...jailDefaults("default"), ...given(settings.defaults) } as JailLimits,
    caps: { ...jailDefaults("cap"), ...given(settings.caps) } as JailLimits,
    floors: given(settings.floors),
  };
  // One reader leaves room for another on a small machine too, but has a session for each of two workers.
  if (settings.sessionsPerClient === undefined)
    limits.sessionsPerClient = Math.max(2, Math.min(SESSIONS_PER_CLIENT, fitting(limits, {}) - 1));
  return limits;
}

/**
 * A jail's limits: each is `max(floor, min(page, engine, cap))`, the engine's value being what it
 * asked for or the default (D93). Its processes are at most those of all jails together.
 */
export function jailLimits(
  limits: RemoteLimits,
  engine: Partial<JailLimits>,
  page: Partial<JailLimits> = {},
): JailLimits {
  const all = Object.fromEntries(
    (Object.keys(JAIL_LIMITS) as (keyof JailLimits)[]).map((key) => [
      key,
      applyLimit({
        floor: limits.floors[key],
        page: page[key],
        engine: engine[key] ?? limits.defaults[key],
        cap: limits.caps[key],
      }),
    ]),
  ) as unknown as JailLimits;
  return { ...all, pids: Math.min(all.pids, limits.totalPids) };
}

/** The most processes that an engine may state a need of: one that needs more would fail in its jail. */
export const mostPids = (limits: RemoteLimits): number =>
  Math.min(limits.caps.pids, limits.totalPids);

/** What a jail takes of the budgets that all share: its limits, and what the remote holds of its session. */
export const needOf = ({ memoryMiB, pids }: JailLimits): Need => ({
  memoryMiB: memoryMiB + SESSION_MIB,
  pids,
});

/** How many jails for `engine` run at once, if no other does. */
export function fitting(limits: RemoteLimits, engine: Partial<JailLimits>): number {
  if ((engine.pids ?? 0) > mostPids(limits)) return 0;
  const { memoryMiB, pids } = needOf(jailLimits(limits, engine));
  const together = Math.min(limits.totalMemoryMiB / memoryMiB, limits.totalPids / pids);
  // One that asks for more than there is runs alone.
  return Math.max(1, Math.min(limits.jails, Math.floor(together)));
}

/** What is wrong with floors that could never be met, one line each; the caps are those in force. */
export function floorFaults(settings: LimitSettings): string[] {
  const caps = { ...jailDefaults("cap"), ...given(settings.caps) } as JailLimits;
  return (Object.entries(given(settings.floors)) as [keyof JailLimits, number][])
    .filter(([key, floor]) => floor > caps[key])
    .map(
      ([key, floor]) =>
        `limits.floors.${key} (${floor}) is above its cap limits.caps.${key} (${caps[key]})`,
    );
}

/** An object's own keys, each getter read once (`own`); anything else as it is. */
const copy = (value: unknown): unknown =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? own(value) : value;

/**
 * A copy of `limits` with its own keys, and those of `defaults`, `caps` and `floors`, so that what
 * is checked is what applies.
 */
export function copyLimits(value: unknown): unknown {
  const limits = copy(value);
  if (typeof limits === "object" && limits !== null && !Array.isArray(limits))
    for (const key of ["defaults", "caps", "floors"] as const)
      if (Object.hasOwn(limits, key))
        (limits as Record<string, unknown>)[key] = copy((limits as Record<string, unknown>)[key]);
  return limits;
}
