/**
 * `@paidia/core/testing/node` (docs/plan.md D111, D148): the kernel's Node entry, for a test that
 * drives the engine itself: an `Engine` with a `Launcher` the test injects, and `readerToken()`,
 * which stands for the reader's action and is refused wherever `document` exists. Its export has
 * the `node` condition and no `default`, so a browser build cannot resolve it, and no browser
 * chunk holds it. A language's own checks use `@paidia/core/conformance` (D155); the browser
 * tests' helpers are `@paidia/core/testing` (./index.ts). Outside the semver guarantee (D150):
 * the names are held, their members are the kernel's.
 */
export {
  Engine,
  type EngineOptions,
  type EngineState,
  type Launched,
  type Launcher,
  type ReaderToken,
  readerToken,
} from "../kernel/node.ts";
