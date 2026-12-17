/**
 * `@paidia/core/conformance`: what a language package's own checks need to
 * drive its workers under Node.js, as the conformance kit does (docs/plan.md
 * D72): start a worker from a package directory, speak JSON-RPC to it, run an
 * engine over it (with a `Launcher` of its own), and read what it printed.
 * `startPackage` starts a package's workers and drives them as a page does (D155).
 *
 * The kit itself is `paidia check`; this is for a check of a language's
 * own behaviour beyond it. Outside the semver guarantee (D150): the names are held, their members
 * are the kernel's and may change in a minor release.
 */
export {
  Client,
  Engine,
  type Launched,
  type Launcher,
  Router,
  RpcError,
  Timeout,
} from "../kernel/node.ts";
export type { Finding } from "../protocol/finding.ts";
export {
  checkPackage,
  hoverText,
  type KitOptions,
  printedText,
  type RemoteOptions,
} from "./kit.ts";
export {
  type PackageClient,
  type Produced,
  type RunOptions,
  type StartOptions,
  startPackage,
} from "./language.ts";
export { type NodeWorker, startNodeWorker } from "./node-host.ts";
