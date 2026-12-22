/**
 * When a press began (docs/plan.md D115), over the reader's input in any order. A model of the
 * browser sends the events, the clicks it makes of them included, to the listeners of
 * `startReader()`: the real ones are in `tests/reader-action.spec.ts`.
 */
import * as fc from "fast-check";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Press } from "./reader.ts";

/** An element as the kernel reads it, in what it is in. */
class El {
  readonly localName: string;
  readonly parent: El | undefined;
  readonly act: string | undefined;
  constructor(localName: string, parent?: El, act?: string) {
    this.localName = localName;
    this.parent = parent;
    this.act = act;
  }
  labels = [];
  form = null;
  type = "button";
  isConnected = true;
  getAttribute = (name: string) => (name === "data-pg-act" ? (this.act ?? null) : null);
  hasAttribute = (name: string) => name === "data-pg-act" && this.act !== undefined;
  matches = () => false;
  path(): El[] {
    return [this, ...(this.parent?.path() ?? [])];
  }
}

const body = new El("body");
const run = new El("button", body, "run");
const label = new El("span", run);
const other = new El("button", body);
const text = new El("p", body);
const PLACES = { run, label, other, text };
type Place = keyof typeof PLACES;

/** The platform's events: getters on the prototype, `isTrusted` each event's own. */
class FakeEvent {
  readonly #init: Record<string, unknown>;
  constructor(init: Record<string, unknown>) {
    this.#init = init;
    Object.defineProperty(this, "isTrusted", { get: () => true, configurable: false });
  }
  composedPath = () => (this.#init["on"] as El | undefined)?.path() ?? [];
  get type() {
    return this.#init["type"];
  }
  get timeStamp() {
    return this.#init["at"];
  }
  get target() {
    return this.#init["on"] ?? globalThis;
  }
  get key() {
    return this.#init["key"];
  }
  get repeat() {
    return this.#init["repeat"];
  }
  get button() {
    return this.#init["button"] ?? 0;
  }
  get pointerId() {
    // As the platform's, on an event that is no `PointerEvent`.
    if (this.#init["id"] === undefined) throw new TypeError("Illegal invocation");
    return this.#init["id"];
  }
}

type Step =
  | { do: "press" | "chord"; on: Place }
  | { do: "release" | "unchord" | "lift" | "slide" | "scroll" | "leave" | "assist" }
  | { do: "touch" | "shift"; on: Place }
  | { do: "key"; key: string }
  | { do: "keyup"; key: string }
  | { do: "focus"; on: "run" | "other" }
  | { do: "wait"; ms: number };

/** What the browser says of one click: whether the reader's input made it, and when that began. */
interface Click {
  press: Press;
  /** When the first of the events that made it came; undefined for an assistive tool's. */
  since: number | undefined;
  /** Made by a key that did not go down on it, or that the focus moved under. */
  stale: boolean;
  /** The browser said that no pointer made it. */
  unpointed: boolean;
}

/** A reader's hands, and a browser that sends what they do. */
class Browser {
  now = 100;
  readonly clicks: Click[] = [];
  readonly #send: (init: Record<string, unknown>) => FakeEvent;
  readonly #inspect: (by: unknown, now: number) => Press | string;
  /** Its clicks are plain `MouseEvent`s, which do not say what made them. */
  readonly #plain: boolean;
  #focus: El = body;
  /** The mouse's main button and another one, a finger, and a tap whose click is still to come. */
  #left: { on: El; at: number } | undefined;
  #middle = false;
  #finger: { on: El; over: El; at: number; id: number } | undefined;
  #tap: { over: El; at: number; id: number } | undefined;
  #touches = 10;
  /** Enter and Space as they are down: since when, whether a keydown came to the focus, unmoved. */
  readonly #keys = new Map<string, { at: number; here: boolean; first: boolean }>();

  constructor(
    send: (init: Record<string, unknown>) => FakeEvent,
    inspect: (by: unknown, now: number) => Press | string,
    plain: boolean,
  ) {
    this.#send = send;
    this.#inspect = inspect;
    this.#plain = plain;
  }

  #event(type: string, init: Record<string, unknown> = {}): FakeEvent {
    return this.#send({ type, at: this.now, ...init });
  }

  /** A click of the pointer `id`; -1: of a key or an assistive tool. */
  #click(on: El, id: number, since: number | undefined, stale = false): void {
    const click = this.#event("click", { on, id: this.#plain ? undefined : id });
    const press = this.#inspect(click, this.now);
    if (typeof press === "string") throw new Error(press);
    this.clicks.push({ press, since, stale, unpointed: id === -1 && !this.#plain });
  }

  /** A tap's mouse events and click come after the finger is up, before another pointer goes down. */
  settle(): void {
    const tap = this.#tap;
    this.#tap = undefined;
    if (!tap) return;
    this.#event("mousedown", { on: tap.over });
    this.#event("mouseup", { on: tap.over });
    this.#click(tap.over, tap.id, tap.at);
  }

  #moved(): void {
    for (const key of this.#keys.values()) {
      key.here = false;
      key.first = false;
    }
  }

  step(step: Step): void {
    if (["press", "chord", "touch", "assist"].includes(step.do)) this.settle();
    if (step.do === "wait") this.pass(step.ms);
    else if (step.do === "press" && !this.#left && !this.#finger) {
      const on = PLACES[step.on];
      this.#left = { on, at: this.now };
      if (!this.#middle) this.#event("pointerdown", { on, id: 1 });
      this.#event("mousedown", { on });
    } else if (step.do === "chord" && !this.#middle && !this.#finger) {
      const on = PLACES[step.on];
      this.#middle = true;
      if (!this.#left) this.#event("pointerdown", { on, id: 1, button: 1 });
      this.#event("mousedown", { on, button: 1 });
    } else if (step.do === "release" && this.#left) {
      const { on, at } = this.#left;
      this.#left = undefined;
      if (!this.#middle) this.#event("pointerup", { on, id: 1 });
      this.#event("mouseup", { on });
      this.#click(on, 1, at);
    } else if (step.do === "unchord" && this.#middle) {
      this.#middle = false;
      if (!this.#left) this.#event("pointerup", { on: body, id: 1, button: 1 });
      this.#event("mouseup", { on: body, button: 1 });
    } else if (step.do === "touch" && !this.#finger && !this.#left && !this.#middle) {
      const on = PLACES[step.on];
      this.#finger = { on, over: on, at: this.now, id: this.#touches++ };
      this.#event("pointerdown", { on, id: this.#finger.id });
    } else if (step.do === "shift" && this.#finger) {
      // The page moves under the finger: a tap is clicked where it lifts.
      this.#finger.over = PLACES[step.on];
    } else if (step.do === "lift" && this.#finger) {
      this.#event("pointerup", { on: this.#finger.on, id: this.#finger.id });
      this.#tap = this.#finger;
      this.#finger = undefined;
    } else if (step.do === "slide" && this.#finger) {
      this.#event("pointerup", { on: body, id: this.#finger.id });
      this.#finger = undefined;
    } else if (step.do === "scroll" && this.#finger) {
      this.#event("pointercancel", { on: this.#finger.on, id: this.#finger.id });
      this.#finger = undefined;
    } else if (step.do === "key") {
      const held = this.#keys.get(step.key);
      const key = held ?? { at: this.now, here: true, first: true };
      this.#keys.set(step.key, key);
      key.here = true;
      this.#event("keydown", { on: this.#focus, key: step.key, repeat: held !== undefined });
      if (step.key === "Enter" && this.#focus !== body)
        this.#click(this.#focus, -1, key.at, held !== undefined);
    } else if (step.do === "keyup") {
      const key = this.#keys.get(step.key);
      if (!key) return;
      this.#keys.delete(step.key);
      this.#event("keyup", { on: this.#focus, key: step.key });
      if (step.key === " " && key.here && this.#focus !== body)
        this.#click(this.#focus, -1, key.at, !key.first);
    } else if (step.do === "focus" && this.#focus !== PLACES[step.on]) {
      this.#focus = PLACES[step.on];
      this.#moved();
      this.#event("focusin", { on: this.#focus });
    } else if (step.do === "leave") {
      // Keys stay down in the reader's hand; their next keydown here is a repeat.
      this.#moved();
      this.#event("blur");
    } else if (step.do === "assist") this.#click(run, -1, undefined);
  }

  pass(ms: number): void {
    // A tap's click is 300 ms later at most, where the page takes a double tap to zoom.
    if (this.#tap && ms >= 300) {
      this.now += 300;
      this.settle();
      this.now += ms - 300;
    } else this.now += ms;
  }
}

const place = fc.constantFrom<Place[]>("run", "label", "other", "text");
const key = fc.constantFrom(" ", "Enter", "Shift");
const steps = fc.array(
  fc.oneof<fc.Arbitrary<Step>[]>(
    fc.record({ do: fc.constantFrom("press", "chord", "touch", "shift"), on: place }),
    fc.record({
      do: fc.constantFrom("release", "unchord", "lift", "slide", "scroll", "leave", "assist"),
    }),
    fc.record({ do: fc.constantFrom("key", "keyup"), key }),
    fc.record({ do: fc.constant("focus"), on: fc.constantFrom("run", "other") }),
    fc.record({ do: fc.constant("wait"), ms: fc.constantFrom(300, 6000) }),
  ),
  { maxLength: 24 },
);

const LET_GO: Step[] = [
  { do: "release" },
  { do: "unchord" },
  { do: "lift" },
  { do: "keyup", key: " " },
  { do: "keyup", key: "Enter" },
  { do: "keyup", key: "Shift" },
];

/** Orders that random ones seldom hit. */
const RARE: [Step[], boolean][] = [
  // Space came with the focus to Run, and Shift between does not make it a press.
  [
    [
      { do: "key", key: " " },
      { do: "focus", on: "run" },
      { do: "key", key: " " },
      { do: "key", key: "Shift" },
      { do: "keyup", key: " " },
    ],
    false,
  ],
  // The page moves Run under a finger while Space is down on it.
  [
    [
      { do: "touch", on: "other" },
      { do: "focus", on: "run" },
      { do: "shift", on: "run" },
      { do: "key", key: " " },
      { do: "lift" },
    ],
    false,
  ],
  // Enter clicks Run between a finger's lift and its click.
  [
    [
      { do: "touch", on: "run" },
      { do: "focus", on: "run" },
      { do: "lift" },
      { do: "key", key: "Enter" },
    ],
    false,
  ],
  // Run moves under the finger and Space comes up elsewhere: the tap's click is not Space's.
  [
    [
      { do: "focus", on: "run" },
      { do: "touch", on: "text" },
      { do: "key", key: " " },
      { do: "shift", on: "run" },
      { do: "lift" },
      { do: "leave" },
    ],
    true,
  ],
  [
    [
      { do: "focus", on: "run" },
      { do: "touch", on: "text" },
      { do: "key", key: " " },
      { do: "focus", on: "other" },
      { do: "keyup", key: " " },
      { do: "shift", on: "run" },
      { do: "lift" },
    ],
    true,
  ],
];

describe("when a press began (D115)", () => {
  let browser: (plain: boolean) => Browser;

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
    const { startReader, inspect } = await import("./reader.ts");
    startReader();
    const send = (init: Record<string, unknown>) => {
      const event = new FakeEvent(init);
      for (const listener of listeners.get(init["type"] as string) ?? []) listener(event);
      return event;
    };
    let last = 0;
    browser = (plain) => {
      // The module keeps what it saw: a session is later than the one before, which let go of all.
      const made = new Browser(send, inspect, plain);
      made.now = last += 1_000_000;
      return made;
    };
  });
  afterAll(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const play = (session: readonly Step[], plain = false): Click[] => {
    const made = browser(plain);
    vi.spyOn(performance, "now").mockImplementation(() => made.now);
    for (const step of session) {
      made.step(step);
      made.pass(10);
    }
    made.settle();
    const clicks = [...made.clicks];
    for (const step of LET_GO) made.step(step);
    made.settle();
    return clicks;
  };

  it("dates no click later than the first of the events that made it, and always one that no pointer made; a stale key's names nothing", async () => {
    await fc.assert(
      fc.property(steps, fc.boolean(), (session, plain) => {
        for (const { press, since, stale, unpointed } of play(session, plain)) {
          const names = press.acts.size > 0;
          if (names && since !== undefined) expect(press.stamp).toBeLessThanOrEqual(since);
          if (unpointed) expect(press.stamp).toBeGreaterThan(0);
          if (stale) expect(names).toBe(false);
        }
      }),
      // The same orders each time: a failure prints them, and the seed. Another seed finds others.
      { seed: 20261222, numRuns: 20000, examples: RARE },
    );
  });

  it.each<[string, Step[], number, plain?: boolean]>([
    ["a click", [{ do: "press", on: "label" }, { do: "release" }], 0],
    [
      "Shift, and the window losing the focus, during the press",
      [{ do: "press", on: "run" }, { do: "key", key: "Shift" }, { do: "leave" }, { do: "release" }],
      0,
    ],
    [
      "the main button while another one is down, and an assistive tool between",
      [
        { do: "chord", on: "run" },
        { do: "press", on: "run" },
        { do: "unchord" },
        { do: "assist" },
        { do: "wait", ms: 6000 },
        { do: "release" },
      ],
      10,
    ],
    ["a tap", [{ do: "touch", on: "label" }, { do: "lift" }], 0],
    [
      "a tap that began beside Run, never on a foreign text",
      [{ do: "touch", on: "text" }, { do: "shift", on: "run" }, { do: "lift" }],
      Number.NEGATIVE_INFINITY,
    ],
    [
      "Space, held on and with Shift during it",
      [
        { do: "focus", on: "run" },
        { do: "key", key: " " },
        { do: "key", key: " " },
        { do: "key", key: "Shift" },
        { do: "keyup", key: " " },
      ],
      10,
    ],
    [
      "the main button while another one is down, after a finger that slid off",
      [
        { do: "touch", on: "text" },
        { do: "slide" },
        { do: "chord", on: "run" },
        { do: "press", on: "run" },
        { do: "wait", ms: 6000 },
        { do: "release" },
      ],
      30,
    ],
    [
      "an assistive tool, after a click",
      [{ do: "press", on: "run" }, { do: "release" }, { do: "assist" }],
      20,
    ],
    [
      "an assistive tool, after a finger that began a scroll on Run",
      [{ do: "touch", on: "run" }, { do: "scroll" }, { do: "assist" }],
      20,
    ],
    [
      "an assistive tool while the mouse is down elsewhere",
      [{ do: "press", on: "text" }, { do: "assist" }],
      10,
    ],
    [
      "that click never on a foreign text, in a browser that does not say what made it",
      [{ do: "press", on: "text" }, { do: "assist" }],
      Number.NEGATIVE_INFINITY,
      true,
    ],
    [
      "it, long after a finger whose lift never came",
      [{ do: "touch", on: "text" }, { do: "wait", ms: 6000 }, { do: "assist" }],
      6020,
      true,
    ],
    [
      "an assistive tool, long after a press that slid off",
      [{ do: "touch", on: "run" }, { do: "slide" }, { do: "wait", ms: 6000 }, { do: "assist" }],
      6030,
    ],
    [
      "the mouse after Enter, whose keyup never came",
      [
        { do: "focus", on: "run" },
        { do: "key", key: "Enter" },
        { do: "press", on: "run" },
        { do: "release" },
      ],
      20,
    ],
    [
      "the next press after one that slid off",
      [{ do: "touch", on: "run" }, { do: "slide" }, { do: "touch", on: "run" }, { do: "lift" }],
      20,
    ],
  ])("counts %s", (_, session, since, plain) => {
    const { press } = play(session, plain).at(-1) as Click;
    expect([...press.acts]).toEqual(["run"]);
    expect(since < 0 ? press.stamp : press.stamp % 1_000_000).toBe(since);
  });
});
