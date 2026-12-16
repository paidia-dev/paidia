import { describe, expect, it, vi } from "vitest";
import { defineControl } from "../controls/control.ts";
import type { PlaygroundCore } from "../facade.ts";
import { createModel } from "../model/model.ts";
import { controlOf, keyPresser, strokesOf } from "./keys.ts";

/** A keydown as a browser gives it; `keyCode` is the key's US code. */
const keydown = (key: string, keyCode: number, held: Partial<KeyboardEvent> = {}) =>
  ({
    type: "keydown",
    key,
    keyCode,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    isComposing: false,
    ...held,
  }) as KeyboardEvent;

describe("a key press read as CodeMirror reads a key", () => {
  it("names the modifiers in strokeOf's order; Shift goes with a named key only", () => {
    expect(strokesOf(keydown("Enter", 13, { ctrlKey: true }), "Linux x86_64")).toEqual([
      "Ctrl-Enter",
    ]);
    expect(strokesOf(keydown("F9", 120, { shiftKey: true, altKey: true }), "Linux")).toEqual([
      "Alt-Shift-F9",
    ]);
    expect(strokesOf(keydown("Esc", 27), "Linux")).toEqual(["Escape"]);
  });

  it("reads a shifted character under a modifier as its unshifted key with Shift", () => {
    expect(strokesOf(keydown("(", 57, { ctrlKey: true, shiftKey: true }), "Linux")).toEqual([
      "Ctrl-(",
      "Ctrl-Shift-9",
    ]);
    expect(strokesOf(keydown("K", 75, { shiftKey: true }), "Linux")).toEqual(["K", "Shift-K"]);
    // A Mac's `key` does not show Shift under Cmd+Shift: the key's code does.
    expect(strokesOf(keydown("9", 57, { metaKey: true, shiftKey: true }), "MacIntel")).toEqual([
      "Meta-(",
      "Meta-Shift-9",
    ]);
  });

  it("leaves AltGr on Windows, Alt alone on a Mac and a composition as they are", () => {
    expect(strokesOf(keydown("@", 81, { ctrlKey: true, altKey: true }), "Win32")).toEqual([
      "Alt-Ctrl-@",
    ]);
    expect(strokesOf(keydown("˚", 75, { altKey: true }), "MacIntel")).toEqual(["Alt-˚"]);
    expect(strokesOf(keydown("Enter", 13, { ctrlKey: true, isComposing: true }), "Linux")).toEqual(
      [],
    );
  });
});

describe("a control's key", () => {
  it("finds a site's control by its key, a shifted letter too", () => {
    defineControl({ name: "test.keyed", key: "Mod-Shift-9", state: () => ({ label: "Keyed" }) });
    expect(controlOf(keydown("(", 57, { ctrlKey: true, shiftKey: true }), "Linux")).toBe(
      "test.keyed",
    );
    expect(controlOf(keydown("9", 57, { ctrlKey: true }), "Linux")).toBeUndefined();
    defineControl({ name: "test.letter", key: "Shift-Mod-k", state: () => ({ label: "K" }) });
    expect(controlOf(keydown("K", 75, { metaKey: true, shiftKey: true }), "MacIntel")).toBe(
      "test.letter",
    );
    expect(controlOf(keydown("K", 75, { ctrlKey: true, shiftKey: true }), "Linux")).toBe(
      "test.letter",
    );
  });

  it("gives Run every Enter with Ctrl or Meta, the reader's chord", () => {
    expect(controlOf(keydown("Enter", 13, { ctrlKey: true }), "Linux")).toBe("run");
    expect(controlOf(keydown("Enter", 13, { metaKey: true }), "MacIntel")).toBe("run");
    expect(controlOf(keydown("Enter", 13, { metaKey: true }), "Linux")).toBe("run");
    expect(controlOf(keydown("Enter", 13, { ctrlKey: true, shiftKey: true }), "Linux")).toBe("run");
    expect(controlOf(keydown("Enter", 13, { ctrlKey: true }), "MacIntel")).toBe("run");
  });

  it("leaves a key that types or moves to the editor; a function key is the control's", () => {
    defineControl({ name: "test.f2", key: "F2", state: () => ({ label: "F2" }) });
    expect(controlOf(keydown("a", 65), "Linux")).toBeUndefined();
    expect(controlOf(keydown("Escape", 27), "Linux")).toBeUndefined();
    expect(controlOf(keydown("Enter", 13, { shiftKey: true }), "Linux")).toBeUndefined();
    expect(controlOf(keydown("F2", 113), "Linux")).toBe("test.f2");
    // A key the browser cannot name goes by its keyCode, any key: F2 is the control's, the left
    // arrow moves.
    expect(controlOf(keydown("Unidentified", 113), "Linux")).toBe("test.f2");
    expect(controlOf(keydown("Unidentified", 37), "Linux")).toBeUndefined();
  });

  it("is pressed with the event, and the editor is told the key was taken", async () => {
    const press = vi.fn();
    defineControl({
      name: "test.pressed",
      key: "Mod-Shift-8",
      state: () => ({ label: "P" }),
      press,
    });
    const pg = { snapshot: {} } as unknown as PlaygroundCore;
    const event = keydown("*", 56, { ctrlKey: true, shiftKey: true });
    const onKey = keyPresser(pg);
    // Under Node the platform is no Mac's: Mod is Ctrl.
    expect(onKey(event)).toBe(true);
    expect(onKey(keydown("a", 65))).toBe(false);
    await vi.waitFor(() => expect(press).toHaveBeenCalledTimes(1));
    expect(press.mock.calls[0]?.[0]).toBe(pg);
    expect(press.mock.calls[0]?.[1]).toBe(event);
  });

  it("presses a site's control and Run on a model from createModel(), which the press gets", async () => {
    const model = createModel({ language: "echo", code: 'echo "bare"' });
    const run = vi.spyOn(model, "run").mockResolvedValue(undefined as never);
    const press = vi.fn((pg: PlaygroundCore, event: Event | undefined) => {
      pg.run(undefined, { by: event ?? "host" });
    });
    defineControl({ name: "test.bare", key: "Alt-Shift-b", state: () => ({ label: "B" }), press });
    const site = keydown("B", 66, { altKey: true, shiftKey: true });
    expect(keyPresser(model)(site)).toBe(true);
    await vi.waitFor(() => expect(press).toHaveBeenCalledTimes(1));
    expect(press.mock.calls[0]?.[0]).toBe(model);
    expect(run).toHaveBeenLastCalledWith(undefined, { by: site });
    const chord = keydown("Enter", 13, { ctrlKey: true });
    expect(keyPresser(model)(chord)).toBe(true);
    await vi.waitFor(() => expect(run).toHaveBeenLastCalledWith(undefined, { by: chord }));
  });
});
