// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The package's root (`@paidia/remote`; docs/plan.md D71, D150): what an operator or a program
 * that starts a remote uses, listed by hand. `index.ts` is every module, for this repository's own
 * tools; the test harness is `./testing`, outside the semver guarantee.
 */
export type { AdmissionLimits } from "./admission.ts";
export { type BubblewrapOptions, bubblewrap } from "./bubblewrap.ts";
export { listenOptions, readSecretFile } from "./configure.ts";
export type { LimitSettings, RemoteLimits, ServiceBudget } from "./limits.ts";
export { type Listening, type ListenOptions, listen } from "./listen.ts";
export type {
  LogEvent,
  RefusedEvent,
  SessionEvent,
  StartEvent,
  StopEvent,
  WarningEvent,
} from "./log.ts";
export {
  type Jail,
  type JailExit,
  type JailLimits,
  type JailSpec,
  type Limit,
  type Sandbox,
  unsafeProcess,
} from "./sandbox.ts";
export {
  type Remote,
  type RemoteOptions,
  type RemoteStatus,
  SOURCE,
  serveEngines,
  type Tickets,
  VERSION,
} from "./server.ts";
export { readSettingsFile, type Settings } from "./settings.ts";
