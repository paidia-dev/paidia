/**
 * An error from below the model (the kernel, a package, an import) as the `PlaygroundError` a site gets
 * (docs/plan.md D226). The kernel gives each failure it knows its code, a worker's own words
 * `worker-failed` among them. What comes without one is nobody's words for a reader: it is `protocol`,
 * which reads as the general sentence, with the text on the console.
 */

import { PlaygroundError } from "../../protocol/index.ts";

export function asError(error: unknown): PlaygroundError {
  if (error instanceof PlaygroundError) return error;
  return new PlaygroundError(
    "protocol",
    error instanceof Error ? error.message : String(error),
    {},
    { cause: error },
  );
}

/** What each call on a playground ends with once `dispose()` was called, whatever was under way (D229). */
export const disposedError = (): PlaygroundError =>
  new PlaygroundError("cancelled", "the playground was disposed");
