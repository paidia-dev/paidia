/**
 * The way to the diagnosis of a frame that never spoke (`diagnose.ts`): a chunk loaded when a frame
 * fails, or when a page asks (docs/plan.md D69, D134).
 */
import { PlaygroundError } from "../protocol/error.ts";

const diagnosis = { load: () => import("./diagnose.ts") };

/**
 * Fetches a frame document as the page and says why a frame on it never spoke: `frame-blocked`,
 * `frame-headers` or `frame-silent`. Without the chunk it is `frame-silent`, which then says that the
 * cause was not looked for.
 */
export const diagnoseSandbox = (url: string): Promise<PlaygroundError> =>
  diagnosis.load().then(
    ({ diagnoseSandbox }) => diagnoseSandbox(url),
    (cause: unknown) =>
      new PlaygroundError(
        "frame-silent",
        `the sandbox frame ${url} never spoke, and why is not known: the script that looks for the cause did not load (${cause instanceof Error ? cause.message : String(cause)})`,
        { url },
        { cause },
      ),
  );
