// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The error of a part of the framework that a start needs and that did not load (docs/plan.md D226):
 * `network`, as for a package's file, so that the reader is told to check their connection. The
 * browser's own text for it, which has the address, is the developer's.
 */
import { PlaygroundError } from "../protocol/error.ts";

/** `what` did not load, for `cause`. */
export const notLoaded = (what: string, cause: unknown): PlaygroundError =>
  new PlaygroundError(
    "network",
    `${what} did not load: ${cause instanceof Error ? cause.message : String(cause)}`,
    {},
    { cause },
  );
