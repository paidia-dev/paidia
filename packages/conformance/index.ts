/**
 * `paidia/conformance`: what a language package's own checks need to
 * drive its workers under Node.js, as the conformance kit does (docs/plan.md
 * D72): start a worker from a package directory, speak JSON-RPC to it, run an
 * engine over it, and read what it printed.
 *
 * The kit itself is `paidia check`; this is for a check of a language's
 * own behaviour beyond it.
 */
export { Engine } from "../kernel/engine.ts";
export { Client, RpcError, Timeout } from "../kernel/rpc.ts";
export { Router } from "../kernel/router.ts";
export { type NodeWorker, startNodeWorker } from "./node-host.ts";
export { hoverText, printedText } from "./kit.ts";
