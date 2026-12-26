/**
 * Which of the reader's events turns to a playground (docs/plan.md D249), in an editor (`turnsTo`) and as a
 * press that runs or checks it (`Admission.pressed`): the test sends the events to the listeners of
 * `startReader()`. A browser's own are in `tests/remote.spec.ts`.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Admission } from "./admit.ts";

/** An element as the kernel reads it. */
class El {
  readonly localName: string;
  readonly labels: readonly unknown[];
  readonly target: boolean;
  constructor(localName: string, { labels = 0, target = false } = {}) {
    this.localName = localName;
    this.labels = Array.from({ length: labels });
    this.target = target;
  }
  form = null;
  type = "button";
  isConnected = true;
  getAttribute = (name: string) => (name === "data-pg-act" ? "run" : null);
  hasAttribute = (name: string) => name === "data-pg-act";
  /** `:target`: the page's address names it. */
  matches = () => this.target;
}

/** The platform's events: getters on the prototype, `isTrusted` each event's own. */
class FakeEvent {
  readonly init: Record<string, unknown>;
  constructor(init: Record<string, unknown>) {
    this.init = init;
    Object.defineProperty(this, "isTrusted", {
      get: () => init["trusted"] !== false,
      configurable: false,
    });
  }
  composedPath = () => [this.init["on"]];
  get type() {
    return this.init["type"];
  }
  get timeStamp() {
    return this.init["at"];
  }
  get key() {
    return this.init["key"];
  }
  get repeat() {
    return this.init["repeat"] === true;
  }
  get button() {
    return 0;
  }
  get pointerId() {
    return 1;
  }
  get pointerType() {
    return this.init["pointer"];
  }
  get eventPhase() {
    return this.init["phase"] ?? 0;
  }
  get defaultPrevented() {
    return this.init["prevented"] === true;
  }
}

describe("the reader turns to a playground (D249)", () => {
  let now = 1000;
  let send: (type: string, init?: Record<string, unknown>) => FakeEvent;
  let turnsTo: (by: unknown) => boolean;
  let line: () => Admission;
  const editor = new El("div");

  beforeAll(async () => {
    const listeners = new Map<string, ((event: unknown) => void)[]>();
    const addEventListener = (type: string, listener: (event: unknown) => void) =>
      listeners.set(type, [...(listeners.get(type) ?? []), listener]);
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    vi.stubGlobal("document", { addEventListener });
    vi.stubGlobal("addEventListener", addEventListener);
    vi.stubGlobal("Element", El);
    for (const name of ["Event", "KeyboardEvent", "MouseEvent", "PointerEvent"])
      vi.stubGlobal(name, FakeEvent);
    vi.spyOn(performance, "now").mockImplementation(() => now);
    const reader = await import("./reader.ts");
    const { Admission } = await import("./admit.ts");
    reader.startReader();
    turnsTo = (by) => reader.turnsTo(by);
    line = () => new Admission();
    send = (type, init = {}) => {
      const event = new FakeEvent({ type, on: editor, at: ++now, ...init });
      for (const listener of listeners.get(type) ?? []) listener(event);
      return event;
    };
  });
  afterAll(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("in its editor by a click, the mouse or a key going down, and by nothing that is not an act of theirs there", () => {
    expect(turnsTo(send("click"))).toBe(true);
    expect(turnsTo(send("pointerdown", { pointer: "mouse" }))).toBe(true);
    // A finger may scroll past: its tap is a click.
    expect(turnsTo(send("pointerdown", { pointer: "touch" }))).toBe(false);
    expect(turnsTo(send("keydown", { key: "a" }))).toBe(true);
    expect(turnsTo(send("keydown", { key: "a", repeat: true }))).toBe(false);
    for (const key of ["Shift", "Control", "Alt", "Meta", "CapsLock"])
      expect(turnsTo(send("keydown", { key })), key).toBe(false);
    expect(turnsTo(send("keydown", { key: "a", trusted: false }))).toBe(false);
    const late = send("keydown", { key: "a" });
    now += 5000;
    expect(turnsTo(late)).toBe(false);
    // A click on a label of the editor's field, which the browser forwards to it.
    const field = new El("textarea", { labels: 1 });
    expect(turnsTo(send("click", { on: field }))).toBe(false);
    send("pointerdown", { on: field, pointer: "touch" });
    expect(turnsTo(send("click", { on: field }))).toBe(true);
  });

  it("in its editor by the focus that their Tab brings, and by none that a script gives", () => {
    /** The focus that comes after a Tab, whose listeners are done, or that one of them gives. */
    const focusAfter = (tab: Record<string, unknown> = {}) => {
      send("keydown", { key: "Tab", ...tab });
      return send("focusin");
    };
    expect(turnsTo(send("focusin"))).toBe(false);
    expect(turnsTo(focusAfter())).toBe(true);
    // A second one in the same task answers the first.
    expect(turnsTo(send("focusin"))).toBe(false);
    // A listener of the Tab moved it, or took the Tab.
    expect(turnsTo(focusAfter({ phase: 1 }))).toBe(false);
    expect(turnsTo(focusAfter({ prevented: true }))).toBe(false);
    // The Tab's task is over.
    send("keydown", { key: "Tab" });
    vi.runAllTimers();
    expect(turnsTo(send("focusin"))).toBe(false);
  });

  it("by a press of a button that the reader pressed, and by none that the browser made for something else (D157, D158)", () => {
    const pressed = (event: FakeEvent) => line().pressed(event as unknown as Event);
    const button = new El("button");
    const click = (on: El) => send("click", { on });
    send("pointerdown", { on: button, pointer: "mouse" });
    const own = click(button);
    expect(pressed(own)).toBe(true);
    // Its label was clicked, and the browser forwards it.
    expect(pressed(click(new El("button", { labels: 1 })))).toBe(false);
    // The page's address gave it the focus, and Enter went down there.
    const lent = new El("button", { target: true });
    send("focusin", { on: lent });
    expect(pressed(send("keydown", { on: lent, key: "Enter" }))).toBe(false);
    expect(pressed(click(lent))).toBe(false);
    send("keyup", { on: lent, key: "Enter" });
    // Enter was down when the focus came.
    send("keydown", { on: editor, key: "Enter" });
    send("focusin", { on: button });
    send("keydown", { on: button, key: "Enter", repeat: true });
    expect(pressed(click(button))).toBe(false);
    send("keyup", { on: button, key: "Enter" });
    // An event kept from an earlier press.
    now += 5000;
    expect(pressed(own)).toBe(false);
  });
});
