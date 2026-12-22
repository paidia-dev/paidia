// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * A press counts on the button it began on (docs/plan.md D106). The browser clicks what lies under
 * the pointer both when it goes down and when it comes up, so a press is lost when the page changes
 * between the two: the output of a playground above arrives and moves the button, or Run drops its
 * size or is disabled as another playground starts the engine they share. The button therefore
 * captures the pointer, which gives it the click wherever it is at the release, and its view draws
 * it as it was pressed until then (`holdPress`).
 *
 * Moving the pointer off the button before the release still presses nothing: the capture goes to
 * the page's root while the pointer is neither where the button was pressed nor on the button.
 * Letting the capture go is not enough: WebKit then still clicks the button.
 */

const inside = (box: DOMRect, { clientX: x, clientY: y }: PointerEvent): boolean =>
  x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;

/**
 * Keeps the presses of `button`. The function returned says whether the button is pressed now, so
 * that its view leaves it as it is; `after` is called once it no longer is, the click included.
 */
export function holdPress(button: HTMLButtonElement, after: () => void): () => boolean {
  let pointer: number | undefined;
  let press: AbortController | undefined;
  button.addEventListener("pointerdown", (event) => {
    // A script's event has no pointer to capture.
    if (!event.isTrusted || event.button !== 0) return;
    const { pointerId } = event;
    const box = button.getBoundingClientRect();
    const page = button.ownerDocument;
    press?.abort();
    press = new AbortController();
    const during = { capture: true, signal: press.signal };
    pointer = pointerId;
    button.setPointerCapture(pointerId);
    page.addEventListener(
      "pointermove",
      (move) => {
        if (move.pointerId !== pointerId || !button.isConnected) return;
        const on = inside(box, move) || inside(button.getBoundingClientRect(), move);
        const holder = on ? button : page.documentElement;
        if (!holder.hasPointerCapture(pointerId)) holder.setPointerCapture(pointerId);
      },
      during,
    );
    const end = (up: PointerEvent) => up.pointerId === pointerId && press?.abort();
    page.addEventListener("pointerup", end, during);
    page.addEventListener("pointercancel", end, during);
  });
  // The capture ends just before the click, in the same task.
  button.addEventListener("lostpointercapture", () => setTimeout(after));
  // Asked of the browser each time: a button taken out of the page has lost the pointer.
  return () => pointer !== undefined && button.hasPointerCapture(pointer);
}
