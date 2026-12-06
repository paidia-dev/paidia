/**
 * Whether an event is the reader's press (docs/plan.md D91, D115), for the controls that act on
 * the page and reach no worker: Copy and Download. A trusted click, Enter or Space, or a
 * `command` (a `commandfor` button's) younger than 5 s. A script's `dispatchEvent` is never
 * trusted, and no call without an event (`undefined`, a test, the site's own code) is a press.
 */
export function isPress(event: Event | undefined): event is Event {
  if (!event?.isTrusted || performance.now() - event.timeStamp > 5000) return false;
  if (event.type === "click" || event.type === "command") return true;
  const key = (event as KeyboardEvent).key;
  return event.type === "keydown" && (key === "Enter" || key === " ");
}
