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
 *
 * Space clicks where the focus is when it comes up, and a button that is disabled loses the focus:
 * the button stays as it was pressed for Space too. A finger's tap is clicked where the finger
 * lifts, whatever is captured, so for a finger only the button's own changes wait.
 */

const inside = (box: DOMRect, { clientX: x, clientY: y }: PointerEvent): boolean =>
  x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;

/** How long after the finger or the pen is up its click may come: up to 300 ms where a double tap zooms. */
const TAP_MS = 350;

/** What a button's view asks of its press. */
export interface Hold {
  /** The button is pressed now, and its view leaves it as it is. A disabled button is not. */
  readonly held: boolean;
  /** When that press began (`timeStamp`), its click included; undefined for a click with no press. */
  readonly began: number | undefined;
}

/** Keeps the presses of `button`; `after` is called once one is over, its click included. */
export function holdPress(button: HTMLButtonElement, after: () => void): Hold {
  let pointer: number | undefined;
  let press: AbortController | undefined;
  let key: AbortController | undefined;
  let space = false;
  let tapped = false;
  let began: number | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const over = (ms = 0) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      space = tapped = false;
      began = undefined;
      after();
    }, ms);
  };
  button.addEventListener("pointerdown", (event) => {
    // A script's event has no pointer to capture.
    if (!event.isTrusted || event.button !== 0 || button.disabled) return;
    const { pointerId } = event;
    const box = button.getBoundingClientRect();
    const page = button.ownerDocument;
    // A tap before it that got no click is over.
    clearTimeout(timer);
    tapped = false;
    press?.abort();
    press = new AbortController();
    const during = { capture: true, signal: press.signal };
    pointer = pointerId;
    began = event.timeStamp;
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
    const end = (up: PointerEvent) => {
      if (up.pointerId !== pointerId) return;
      press?.abort();
      lifted(up);
    };
    page.addEventListener("pointerup", end, during);
    page.addEventListener("pointercancel", end, during);
  });
  // The click comes in the task that ends the press, but a tap's in one of its own. The page hears of
  // the release also when the button was moved in it meanwhile, which took the capture away.
  const lifted = (event: PointerEvent) => {
    tapped = event.pointerType !== "mouse";
    over(tapped ? TAP_MS : 0);
  };
  button.addEventListener("lostpointercapture", (event) => {
    // Slid off, the pointer still down: the button is drawn as it is, and the press is as old as it was.
    if (press?.signal.aborted === false) after();
    else lifted(event);
  });
  button.addEventListener("click", () => tapped && over());
  const released = () => {
    key?.abort();
    if (space) over();
  };
  button.addEventListener("keydown", (event) => {
    if (!event.isTrusted || event.key !== " " || space) return;
    space = true;
    began ??= event.timeStamp;
    key?.abort();
    key = new AbortController();
    const during = { capture: true, signal: key.signal };
    button.ownerDocument.addEventListener("keyup", (up) => up.key === " " && released(), during);
  });
  button.addEventListener("blur", released);
  return {
    get held() {
      // The browser may tell a disabled button of no release.
      if (button.disabled) {
        space = tapped = false;
        began = undefined;
        return false;
      }
      // Asked of the browser each time: a button taken out of the page has lost the pointer.
      return space || tapped || (pointer !== undefined && button.hasPointerCapture(pointer));
    },
    get began() {
      return began;
    },
  };
}
