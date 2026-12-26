/**
 * Whether this browser is too old for the framework (docs/plan.md D247). The floor is a date
 * (`docs/browsers.md`); what a page asks is whether the newest thing that no code here can do without is
 * there. Whatever is newer is asked for where it is used, and `packages/build/floor.test.ts` holds that.
 */
import { PlaygroundError } from "../protocol/error.ts";

/** Throws `browser-too-old`: nothing is fetched for a playground that could not run. */
export function checkBrowser(): void {
  // Chrome 116, Safari 17.4 and Firefox 124, of March 2024.
  if (typeof AbortSignal.any !== "function")
    throw new PlaygroundError(
      "browser-too-old",
      "this browser has no AbortSignal.any: Chrome 116, Firefox 124 and Safari 17.4 were the first with it",
    );
}
