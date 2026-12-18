// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What an operator may set of the remote's limits (docs/remote.md, "Limits"): the schema of
 * `--limits-file` and of `serveEngines({ limits })`, and how the settings go over the defaults.
 * A key the schema does not know is refused, and so is a number out of its range: a misspelt
 * limit must not leave the default in place unnoticed.
 *
 * Each field is an integer. A bound other than 0 is what the code that reads the field needs:
 *
 * - `up` and `down` at least 1: `ws` reads a `maxPayload` of 0 as no limit, and the welcome
 *   tells the page both as integers of 1 or more (`welcomeSchema`).
 * - `memoryMiB` and `cpuSeconds` of a jail at least 1: the welcome of wire version 2 says both,
 *   and `defaults.memoryMiB` divides the service's memory into jails.
 * - `memoryMiB` at most 2^33: the cgroup's `memory.max` takes the bytes as a whole number, and
 *   2^33 MiB is 2^53 bytes, the largest a number holds exactly.
 * - `jails`, `perClient`, `perMinute`, `preauthPerAddress`, `preauthTotal` and `framesPerSecond`
 *   at least 1: 0 would refuse every session, which is what maintenance is for, and `perMinute`
 *   would act as 1.
 * - `outputSeconds` at least 1: 0 acts as 1.
 * - A duration that sets a timer at most 2^31 - 1 ms: Node fires a longer timer after 1 ms.
 * - A jail's `cpuSeconds`, `wallSeconds` and `idleSeconds` at most 2147483 (2^31 - 1 ms in whole
 *   seconds), its `busyMs` at most 2^31 - 1: no session outlasts its timer, and a jail runs on
 *   one CPU, so a larger budget is no limit at all.
 * - `pingMs` at least 1000: two pings missed end a session, so a pong has two of them to come
 *   back; and 0 would ping every millisecond.
 * - `monitorMs` from 10 to 250: CPU time and `busyMs` are read at each tick, and a jail runs on
 *   one CPU, so it outruns its CPU limit by one tick at most, a quarter of the smallest (1 s);
 *   below 10 the supervisor reads the cgroups without pause.
 * - `maintenanceRetrySeconds` at most 999999: the close reason's `retry=` holds six digits.
 * - A jail's `pids` from 8 to 2^22 (`JAIL_PIDS`, the engine's request has the same bounds):
 *   bubblewrap's monitor and init and a runtime's own threads come before a worker's first, and
 *   2^22 is the most a cgroup's `pids.max` takes. What the service's `TasksMax=` holds is checked
 *   at start (`checkTasks`, ./server.ts): `jails` times `caps.pids`, and the supervisor's own.
 */
import { own } from "../protocol/freeze.ts";
import { JAIL_PIDS } from "../protocol/remote.ts";
import { type Infer, number, object, optional, validate } from "../protocol/schema.ts";
import type { RemoteLimits } from "./server.ts";

/** The longest delay a Node timer keeps: 2^31 - 1 ms. */
const MAX_TIMER_MS = 2 ** 31 - 1;

const integer = (minimum: number, maximum?: number) =>
  optional(number({ integer: true, minimum, ...(maximum === undefined ? {} : { maximum }) }));
const timer = integer(0, MAX_TIMER_MS);
/** A jail's budget in seconds: no session lasts longer than a timer keeps. */
const MAX_SECONDS = Math.floor(MAX_TIMER_MS / 1000);

/** Some of a jail's limits (`JailLimits`): what `caps`, `defaults` and `floors` hold. */
const jailSettings = object(
  {
    memoryMiB: integer(1, 2 ** 33),
    cpuSeconds: integer(1, MAX_SECONDS),
    wallSeconds: integer(0, MAX_SECONDS),
    idleSeconds: integer(0, MAX_SECONDS),
    busyMs: timer,
    pids: integer(JAIL_PIDS.minimum, JAIL_PIDS.maximum),
  },
  { strict: true },
);

/** Any field of `RemoteLimits`; `caps`, `defaults` and `floors` with some of their fields. */
export const limitSettingsSchema = object(
  {
    jails: integer(1),
    perClient: integer(1),
    perMinute: integer(1),
    queueMax: integer(0),
    queueMs: timer,
    preauthPerAddress: integer(1),
    preauthTotal: integer(1),
    up: integer(1),
    down: integer(1),
    helloMs: timer,
    idleMs: timer,
    sessionMs: timer,
    pingMs: integer(1000, MAX_TIMER_MS),
    framesPerSecond: integer(1),
    backlogBytes: integer(0),
    outputPerSecond: integer(0),
    outputSeconds: integer(1),
    outputBurstBytes: integer(0),
    monitorMs: integer(10, 250),
    caps: optional(jailSettings),
    defaults: optional(jailSettings),
    floors: optional(jailSettings),
    maintenanceRetrySeconds: integer(0, 999_999),
  },
  { strict: true },
);

/** What an operator sets: the limits file, and `limits` of `serveEngines()`. */
export type LimitSettings = Infer<typeof limitSettingsSchema>;

/** An object's own keys, each getter read once (`own`); anything else as it is. */
const copy = (value: unknown): unknown =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? own(value) : value;

/**
 * `value` as settings: a copy of its own keys, and of those of `caps`, `defaults` and `floors`,
 * checked, so that what was checked is what applies. A fault throws, one line per problem, each
 * after `name`: the file's path, or the option's name.
 */
export function readSettings(value: unknown, name: string): LimitSettings {
  const settings = copy(value);
  if (typeof settings === "object" && settings !== null && !Array.isArray(settings))
    for (const key of ["caps", "defaults", "floors"] as const)
      if (Object.hasOwn(settings, key))
        (settings as Record<string, unknown>)[key] = copy(
          (settings as Record<string, unknown>)[key],
        );
  const checked = validate(limitSettingsSchema, settings);
  if (checked.ok) return checked.value;
  throw new Error(
    checked.issues
      .map((issue) => `${name}: ${issue.path || "(root)"}: ${issue.message}`)
      .join("\n"),
  );
}

/** The fields of `over` that are given: one set to `undefined` is absent, as the schema reads it. */
const given = <T extends object>(over: T | undefined): Partial<T> =>
  Object.fromEntries(
    Object.entries(over ?? {}).filter(([, value]) => value !== undefined),
  ) as Partial<T>;

/** `settings` over `base`, field by field; `caps`, `defaults` and `floors` over the base's own. */
export function withSettings(base: RemoteLimits, settings: LimitSettings): RemoteLimits {
  return {
    ...base,
    ...given(settings),
    caps: { ...base.caps, ...given(settings.caps) },
    defaults: { ...base.defaults, ...given(settings.defaults) },
    floors: { ...base.floors, ...given(settings.floors) },
  };
}
