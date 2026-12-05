/**
 * `paidia/testing` under Node (the `node` export condition, docs/plan.md D111): the browser
 * tests' helpers (./index.ts), and the kernel's Node entry for a package's own tests of its
 * workers: an `Engine` with a `Launcher` the test injects, and `readerToken()`, which stands
 * for the reader's action and is refused wherever `document` exists. No browser chunk holds it.
 */
export * from "./index.ts";
export {
  Engine,
  type EngineOptions,
  type EngineState,
  type Launched,
  type Launcher,
  type ReaderToken,
  readerToken,
} from "../kernel/node.ts";
