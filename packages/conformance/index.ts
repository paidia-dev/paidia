/**
 * `@paidia/core/conformance` (D155): what a language package's own checks need under Node.js,
 * under the semver guarantee. `checkPackage` runs the conformance kit (`paidia check`);
 * `startPackage` starts the package's workers and drives them as a page does (./language.ts), for
 * a check of the language's own behaviour beyond the kit; `itemsToText` and `hoverText` read what
 * they answered. A run past its limit rejects with the page's `PlaygroundError` `timeout`. The
 * kernel's engine, router, client and launcher are not part of it.
 */
export type { Finding } from "../protocol/finding.ts";
export type { DocumentContext, Position, Role } from "../protocol/index.ts";
export { itemsToText } from "../protocol/items-text.ts";
export type { ContextProbe } from "./checks/files.ts";
export {
  checkPackage,
  hoverText,
  type KitOptions,
  type RemoteOptions,
} from "./kit.ts";
export {
  type PackageClient,
  type Produced,
  type Ran,
  RpcError,
  type ProduceOptions,
  type RunError,
  type RunTextOptions,
  type Shown,
  type StartFeatures,
  type StartOptions,
  startPackage,
} from "./language.ts";
export type { Verdict } from "./verdicts.ts";
