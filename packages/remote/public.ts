// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The package's root (`@paidia/remote`; docs/plan.md D71, D150): what an operator or a program
 * that starts a remote uses, listed by hand. `index.ts` is every module, for this repository's own
 * tools; the test harness is `./testing`, outside the semver guarantee.
 */
export type { AdmissionLimits } from "./admission.ts";
export { type BubblewrapOptions, bubblewrap } from "./bubblewrap.ts";
export type { LimitSettings } from "./limits.ts";
export { type Listening, type ListenOptions, listen } from "./listen.ts";
export {
  type Jail,
  type JailExit,
  type JailLimits,
  type JailSpec,
  type Limit,
  type Sandbox,
  unsafeProcess,
} from "./sandbox.ts";
export { readLimits, readSecretFile } from "./sandboxes.ts";
export {
  type LogEvent,
  type Remote,
  type RemoteLimits,
  type RemoteOptions,
  SOURCE,
  serveEngines,
  VERSION,
} from "./server.ts";
