import { describe, expect, it, vi } from "vitest";
import {
  actOf,
  type Behind,
  emptied,
  eventOf,
  hearPresses,
  inspect,
  isReaderPress,
  lends,
  nameHost,
  ownClick,
  PRESS_MS,
  pressedElsewhere,
  refusal,
  startReader,
} from "./reader.ts";

// There is no document here: the browser specs (tests/reader-action.spec.ts) hold the forgeries
// against real events. These hold what needs none.
describe("the reader's event, outside a browser", () => {
  it("starts nothing without a document, and refuses every event", () => {
    startReader();
    expect(inspect(new Event("click"))).toBe("the reader's action is not started");
  });

  it("reads an event, or a framework's nativeEvent, and nothing else", () => {
    const event = new Event("click");
    expect(eventOf(event)).toBe(event);
    expect(eventOf({ nativeEvent: event })).toBe(event);
    expect(eventOf({ isTrusted: true, type: "click" })).toBeUndefined();
    expect(eventOf("reader")).toBeUndefined();
    expect(eventOf(null)).toBeUndefined();
    expect(
      eventOf({
        get nativeEvent(): never {
          throw new Error("hostile");
        },
      }),
    ).toBeUndefined();
  });

  it("keeps a naming element until it unregisters", () => {
    const off = nameHost({} as Element, "run.example.org");
    expect(typeof off).toBe("function");
    off();
  });

  it("allows an event 5 s", () => {
    expect(PRESS_MS).toBe(5000);
  });
});

describe("the act a press names (D115, D157)", () => {
  // An element as `actOf` reads it: its name and its attributes.
  const el = (localName: string, attributes: Record<string, string> = {}): Element =>
    ({
      localName,
      getAttribute: (name: string) => attributes[name] ?? null,
      hasAttribute: (name: string) => name in attributes,
    }) as unknown as Element;
  const run = { "data-pg-act": "run" };
  const body = el("body");

  it("is the control pressed: a button's own, else its <paidia-control>'s", () => {
    expect(actOf([el("button", run), body])).toBe("run");
    expect(actOf([el("button", { "data-pg-act": "activate" }), body])).toBe("activate");
    expect(actOf([el("span"), el("button"), el("paidia-control", run), body])).toBe("run");
    expect(actOf([el("paidia-control", run), body])).toBe("run");
    // A name that is no act names none.
    expect(actOf([el("button", { "data-pg-act": "delete" }), body])).toBeUndefined();
  });

  it("is never an element's around the control, a field, the editor or a playground", () => {
    // Content that wraps the site's button in a named element.
    expect(actOf([el("button"), el("div", run), body])).toBeUndefined();
    // A button in a button that names the act: the inner one was pressed.
    expect(actOf([el("button"), el("button", run), body])).toBeUndefined();
    // A <paidia-control> names its own act, never a wrapper's.
    expect(actOf([el("paidia-control"), el("div", run), body])).toBeUndefined();
    // A press in the editor or in a field of a playground that content wraps.
    for (const inside of [
      el("div", { contenteditable: "true" }),
      el("textarea"),
      el("input"),
      el("a"),
      el("summary"),
      el("paidia-playground"),
    ])
      expect(actOf([inside, el("paidia-playground"), el("button", run), body])).toBeUndefined();
    // No control at all.
    expect(actOf([el("div", run), body])).toBeUndefined();
    expect(actOf([])).toBeUndefined();
  });
});

describe("a click with no press of its own (D157)", () => {
  // An element as `pressedElsewhere` reads it.
  const form = {};
  const button = (given: { labels?: number; form?: object; type?: string } = {}): Element =>
    ({
      localName: "button",
      labels: { length: given.labels ?? 0 },
      form: given.form ?? null,
      type: given.type ?? "submit",
    }) as unknown as Element;
  const pointer = (...path: unknown[]): Behind => ({
    pointer: true,
    press: false,
    held: false,
    path,
  });
  const key = (press: boolean, ...path: unknown[]): Behind => ({
    pointer: false,
    press,
    held: false,
    path,
  });

  it("has one after a pointer went down on its target, or Enter or Space", () => {
    const target = {};
    expect(ownClick(pointer({}, target), target)).toBe(true);
    expect(ownClick(key(true, target, {}), target)).toBe(true);
    // A pointer that went down elsewhere and was left with no click of its own.
    expect(ownClick(pointer({}), target)).toBe(false);
    // Enter in a field: the click on its form's button is not a press of the button.
    expect(ownClick(key(true, {}), target)).toBe(false);
    // Another key, or Enter or Space on a focus that is not the reader's.
    expect(ownClick(key(false, target), target)).toBe(false);
    // The click the browser dispatches after another click, on a label's control.
    expect(ownClick(undefined, target)).toBe(false);
  });

  it("names nothing on a button that a label labels, whatever came before", () => {
    expect(pressedElsewhere(button({ labels: 1 }), undefined)).toBe(true);
    expect(pressedElsewhere(button({ labels: 1, type: "button" }), key(false, {}))).toBe(true);
    // What is no control is pressed for nothing.
    expect(pressedElsewhere({ localName: "progress" } as Element, undefined)).toBe(true);
    expect(pressedElsewhere(undefined, undefined)).toBe(true);
    // A button that cannot say it has no label.
    expect(pressedElsewhere({ localName: "button" } as Element, undefined)).toBe(true);
  });

  it("names nothing on a form's submit button after a key in another field of the form", () => {
    const submit = button({ form });
    // Enter in a field, or a key an input method names otherwise.
    expect(pressedElsewhere(submit, key(true, { form }))).toBe(true);
    expect(pressedElsewhere(submit, key(false, { form }))).toBe(true);
    // A field of another form, a key on the button itself, a button that submits nothing.
    expect(pressedElsewhere(submit, key(true, { form: {} }))).toBe(false);
    expect(pressedElsewhere(submit, key(false, submit))).toBe(false);
    expect(pressedElsewhere(button({ form, type: "button" }), key(true, { form }))).toBe(false);
  });

  it("counts with no press at all: a button's own access key, an assistive tool", () => {
    expect(pressedElsewhere(button(), undefined)).toBe(false);
    // A submit button: the focus has moved since the key (Tab from the form's field), or a
    // pointer went down somewhere.
    expect(pressedElsewhere(button({ form }), undefined)).toBe(false);
    expect(pressedElsewhere(button({ form }), pointer({ form }))).toBe(false);
    expect(pressedElsewhere({ localName: "paidia-control" } as Element, undefined)).toBe(false);
  });

  it("names nothing after a held key, whatever the target (D158)", () => {
    // The repeat of an Enter held since the press that raised a question, on the question's button.
    const send = button({ type: "button" });
    const held: Behind = { pointer: false, press: false, held: true, path: [send] };
    expect(refusal(held, send, undefined)).toBe("held");
    expect(refusal(held, { localName: "paidia-control" } as Element, undefined)).toBe("held");
    // A new press of the same button names what is on its path; a label's click stays forwarded.
    expect(refusal(key(true, send), send, undefined)).toBeUndefined();
    expect(refusal(undefined, send, undefined)).toBeUndefined();
    expect(refusal(held, button({ labels: 1 }), undefined)).toBe("forwarded");
    expect(refusal(undefined, send, send)).toBe("forwarded");
  });

  it("empties a held key's press of everything, Mod+Enter too (D158)", () => {
    const event = {};
    const full = {
      event,
      stamp: 1,
      acts: new Set(["run"] as const),
      chord: true,
      hosts: new Set(["engines.example"]),
      asked: new Set(["engines.example"]),
    };
    expect(emptied(full)).toEqual({
      event,
      stamp: 1,
      acts: new Set(),
      chord: false,
      hosts: new Set(),
      asked: new Set(),
      emptied: true,
    });
    expect(full.chord).toBe(true);
  });
});

describe("a focus that is not the reader's (D157)", () => {
  const target = {};
  const pointer = (...path: unknown[]): Behind => ({
    pointer: true,
    press: false,
    held: false,
    path,
  });
  const key: Behind = { pointer: false, press: false, held: false, path: [{}] };

  it("is the reader's after a pointer went down on the target, or a key", () => {
    expect(lends(target, pointer(target), true, true, true)).toBe(false);
    // Tab, an arrow, an access key: its click is judged by itself.
    expect(lends(target, key, true, true, true)).toBe(false);
  });

  it("is lent by a click the browser gave the target, by the page's address, and stays lent", () => {
    // A label's control, where the click comes before the focus.
    expect(lends(target, undefined, true, false, false)).toBe(true);
    // A link to the target's id, pressed with a pointer or not; the address the page opened at.
    expect(lends(target, undefined, false, true, false)).toBe(true);
    expect(lends(target, pointer({}), false, true, false)).toBe(true);
    // The window comes back to a lent focus.
    expect(lends(target, undefined, false, false, true)).toBe(true);
  });

  it("counts with nothing before it: a script's focus, an assistive tool's", () => {
    expect(lends(target, undefined, false, false, false)).toBe(false);
    expect(lends(target, pointer({}), false, false, false)).toBe(false);
  });
});

describe("one kernel for a page (D135)", () => {
  it("marks the page with its copy, and a second copy does not start", async () => {
    const addEventListener = vi.fn();
    vi.stubGlobal("document", { addEventListener });
    vi.stubGlobal("addEventListener", addEventListener);
    const key = Symbol.for("paidia.kernel");

    // A start that fails leaves no marker, so the next call is not taken for a second copy.
    addEventListener.mockImplementationOnce(() => {
      throw new Error("no listener");
    });
    expect(() => startReader()).toThrow("no listener");
    expect(key in globalThis).toBe(false);
    addEventListener.mockClear();

    // Stored items on a page with no playground hear the presses alone, and leave the page to any copy.
    hearPresses();
    expect(key in globalThis).toBe(false);
    startReader();
    startReader();
    hearPresses();
    // One start's listeners, each once: a command is judged as it is dispatched too.
    expect(addEventListener.mock.calls.map(([type]) => type)).toEqual([
      "click",
      "keydown",
      "pointerdown",
      "focusin",
      "pointerdown",
      "mousedown",
      "pointerup",
      "mouseup",
      "pointercancel",
      "keyup",
      "blur",
      "command",
    ]);

    const marker = Object.getOwnPropertyDescriptor(globalThis, key);
    expect(marker).toEqual({
      value: { version: "unbuilt", tree: "packages/" },
      writable: false,
      enumerable: false,
      configurable: false,
    });
    expect(Object.isFrozen(marker?.value)).toBe(true);

    vi.resetModules();
    const second = await import("./reader.ts");
    for (let call = 0; call < 2; call++)
      expect(() => second.startReader()).toThrow(
        expect.objectContaining({
          code: "two-copies",
          message: expect.stringMatching(
            /unbuilt from packages\/ runs on this page, and a second copy/,
          ),
        }),
      );
    // The second copy added none.
    expect(addEventListener).toHaveBeenCalledTimes(12);
    expect(second.inspect(new Event("click"))).toBe("the reader's action is not started");
    // It may still show stored items.
    second.hearPresses();
    expect(addEventListener).toHaveBeenCalledTimes(24);
  });
});

// After the test above, which started this module's reader on a stand-in document: the getters are
// Node's own. Node makes no trusted click, so the browser spec holds the real presses.
describe("the reader's press, without the use-once rule (D153)", () => {
  it("is what inspect takes for a press: nothing synthetic or forged", () => {
    vi.stubGlobal("document", { addEventListener: vi.fn() });
    startReader();
    const events: [string, unknown][] = [
      ["a synthetic click", new Event("click")],
      ["a synthetic command", new Event("command")],
      ["a plain object", { isTrusted: true, type: "click", timeStamp: performance.now() }],
      ["a forged nativeEvent", { nativeEvent: { isTrusted: true, type: "click" } }],
    ];
    for (const [name, event] of events) {
      expect([name, typeof inspect(event)]).toEqual([name, "string"]);
      expect([name, isReaderPress(event)]).toEqual([name, false]);
    }
  });
});
