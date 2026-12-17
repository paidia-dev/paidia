/**
 * Whether an event is the reader's press (docs/plan.md D91, D115), for the controls that act on
 * the page and reach no worker: Copy and Download. A trusted click, Enter or Space younger than
 * 5 s, or a `command` (a `commandfor` button's) by the kernel's rule: its source took a trusted
 * click in the same task, so a script's `click()` on the button is none. A script's
 * `dispatchEvent` is never trusted, and no call without an event (`undefined`, a test, the
 * site's own code) is a press.
 */
import { isReaderCommand } from "../../kernel/index.ts";

export function isPress(event: Event | undefined): event is Event {
  if (!event?.isTrusted || performance.now() - event.timeStamp > 5000) return false;
  if (event.type === "command") return isReaderCommand(event);
  if (event.type === "click") return true;
  const key = (event as KeyboardEvent).key;
  return event.type === "keydown" && (key === "Enter" || key === " ");
}
