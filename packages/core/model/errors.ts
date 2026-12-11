/** An error from below the model (the kernel, a package, an import) as the `PlaygroundError` a site gets. */

import { PlaygroundError } from "../../protocol/index.ts";

export function asError(error: unknown): PlaygroundError {
  if (error instanceof PlaygroundError) return error;
  return new PlaygroundError(
    "worker-failed",
    error instanceof Error ? error.message : String(error),
    {},
    { cause: error },
  );
}
