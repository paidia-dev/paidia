/**
 * `@paidia/core/conformance`: what a language package's own checks need to
 * drive its workers under Node.js, as the conformance kit does (docs/plan.md
 * D72): start a worker from a package directory, speak JSON-RPC to it, run an
 * engine over it (with a `Launcher` of its own), and read what it printed.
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
export { type NodeWorker, startNodeWorker } from "./node-host.ts";
export { hoverText, printedText } from "./kit.ts";
