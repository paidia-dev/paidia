import { describe, expect, it } from "vitest";
import { ariaShortcut, shortcutOf } from "./keys.ts";

/** A control's key in `aria-keyshortcuts` (docs/plan.md D137, D140). */
describe("a control's shortcut", () => {
  it("says the chord in ARIA's notation, for the platform", () => {
    expect(ariaShortcut("Mod-Enter", false)).toBe("Control+Enter");
    expect(ariaShortcut("Mod-Enter", true)).toBe("Meta+Enter");
    expect(ariaShortcut("Shift-Alt-f", false)).toBe("Alt+Shift+f");
    expect(ariaShortcut("Mod--", false)).toBe("Control+-");
    expect(ariaShortcut("Alt-Space", false)).toBe("Alt+Space");
    expect(ariaShortcut("Mod-Enter Mod-k", false)).toBeUndefined();
  });

  it("names no key that does nothing on a Mac: Option with a character types it", () => {
    expect(ariaShortcut("Alt-n", true)).toBeUndefined();
    expect(ariaShortcut("Shift-Alt-f", true)).toBeUndefined();
    expect(ariaShortcut("Alt-n", false)).toBe("Alt+n");
    expect(ariaShortcut("Alt-Enter", true)).toBe("Alt+Enter");
    expect(ariaShortcut("Mod-Alt-f", true)).toBe("Alt+Meta+f");
  });

  it("is Run's key, and nothing for a control without one", () => {
    expect(shortcutOf("run")).toMatch(/^(Control|Meta)\+Enter$/);
    expect(shortcutOf("reset")).toBeUndefined();
  });
});
