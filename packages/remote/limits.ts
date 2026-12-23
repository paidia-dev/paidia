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
 *   2^22 is the most a cgroup's `pids.max` takes. What the service's `TasksMax=` holds is checked
 *   at start (`checkTasks`): `jails` times `caps.pids`, and the supervisor's own.
 */
import { own } from "../protocol/freeze.ts";
import { JAIL_PIDS } from "../protocol/remote.ts";
import {
  type Infer,
  number,
  object,
  type Optional,
  optional,
  type Schema,
} from "../protocol/schema.ts";
import type { AdmissionLimits } from "./admission.ts";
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
    default: "twice the CPUs, or fewer where the memory or the tasks of the service hold fewer",
    description: "How many jails run at once.",
  },
  totalMemoryMiB: {
    schema: integer(1, 2 ** 33),
    default: "`jails` times `defaults.memoryMiB`",
    description:
      "The memory that the running jails may be promised together. A jail that asks for more than all of it runs alone.",
  },
  sessionsPerClient: {
    schema: integer(1),
    default: 8,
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
    // As the default: every jail may reach its cap, and the service's TasksMax= holds them all.
    cap: 128,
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
  /** Frames a second from the page. */
  framesPerSecond: 100,
  /** The hello's deadline after the handshake. */
  helloMs: 5000,
  /** Two pings missed end a session: a pong has two of these to come back. */
  pingMs: 25_000,
  /** The connections with no hello yet, of one address and in all. */
  greetingsPerAddress: 8,
  greetings: 256,
  /** Output buffered for a slow page before the process is made to wait. */
  backlogBytes: 256 * 1024,
  /** Output a second that ends a session (4507 `output`) once it has lasted `outputSeconds`. */
  outputPerSecondBytes: 1 * MiB,
  outputSeconds: 5,
  /** More than this in any one second ends a session at once. */
  outputBurstBytes: 32 * MiB,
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

/**
 * The limits in force: `settings` over the built-in ones, `defaults`, `caps` and `floors` field by
 * field, on a machine that holds `room` jails of the default memory and tasks.
 */
export function limitsWith(
  settings: LimitSettings,
  room: (jail: { defaults: JailLimits; caps: JailLimits }) => number,
): RemoteLimits {
  const defaults = { ...jailDefaults("default"), ...given(settings.defaults) } as JailLimits;
  const caps = { ...jailDefaults("cap"), ...given(settings.caps) } as JailLimits;
  const jails = settings.jails ?? Math.max(1, room({ defaults, caps }));
  return {
    totalMemoryMiB: jails * defaults.memoryMiB,
    sessionsPerClient: LIMITS.sessionsPerClient.default,
    startsPerMinute: LIMITS.startsPerMinute.default,
    queuePlaces: LIMITS.queuePlaces.default,
    queueSeconds: LIMITS.queueSeconds.default,
    maintenanceRetrySeconds: LIMITS.maintenanceRetrySeconds.default,
    ...given(settings),
    jails,
    defaults,
    caps,
    floors: given(settings.floors),
  };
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

/** The tasks the supervisor keeps beside its jails: its own threads, and the shells that start jails. */
export const SUPERVISOR_TASKS = 64;

/** How many jails of `pids` tasks each fit `tasks` (`tasksBudget`, ./cgroup.ts) beside the supervisor. */
export const jailsWithin = (pids: number, tasks: number): number =>
  Math.floor((tasks - SUPERVISOR_TASKS) / pids);

/**
 * Fails, naming the limits, when `jails` jails at `caps.pids` each and the supervisor's own tasks
 * are more than `tasks`, the service's `pids.max` (`TasksMax=`): the service's limit would then
 * fail a jail's process before the jail's own does.
 */
export function checkTasks(limits: Pick<RemoteLimits, "jails" | "caps">, tasks: number): void {
  if (limits.jails > jailsWithin(limits.caps.pids, tasks))
    throw new Error(
      `limits.jails (${limits.jails}) times limits.caps.pids (${limits.caps.pids}), and the supervisor's ${SUPERVISOR_TASKS}, are more than the service's pids.max (${tasks}): raise TasksMax=, or lower one of them`,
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
