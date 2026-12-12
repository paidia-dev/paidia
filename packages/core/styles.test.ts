import { afterEach, beforeAll, describe, expect, test } from "vitest";
import {
  addDefaultSheet,
  addStyleSheet,
  adoptStyles,
  setDefaultStyles,
  sheetOf,
} from "./styles.ts";

class FakeSheet {
  css = "";
  replaceSync(css: string): void {
    this.css = css;
  }
}
const root = () => ({ adoptedStyleSheets: [] as unknown[] }) as unknown as ShadowRoot;
const css = (r: ShadowRoot) => r.adoptedStyleSheets.map((s) => (s as unknown as FakeSheet).css);

beforeAll(() => {
  (globalThis as unknown as { CSSStyleSheet: unknown }).CSSStyleSheet = FakeSheet;
});
afterEach(() => setDefaultStyles(true));

const plan = (unstyled?: () => boolean) => ({
  required: sheetOf("required"),
  defaults: sheetOf("defaults"),
  ...(unstyled ? { unstyled } : {}),
});

describe("added stylesheets", () => {
  test("a root adopts what function needs, the default look, then the page's sheets in order", () => {
    const r = root();
    adoptStyles(r, plan());
    const first = addStyleSheet("first");
    const second = addStyleSheet(sheetOf("second") as CSSStyleSheet);
    expect(css(r)).toEqual(["required", "defaults", "first", "second"]);
    first();
    expect(css(r)).toEqual(["required", "defaults", "second"]);
    second();
    expect(css(r)).toEqual(["required", "defaults"]);
  });

  test("a sheet added before a root exists reaches it", () => {
    const remove = addStyleSheet("early");
    const r = root();
    adoptStyles(r, plan());
    expect(css(r)).toEqual(["required", "defaults", "early"]);
    remove();
  });

  test("sheets that are not the playground's stay, ahead of its own", () => {
    const r = root();
    const foreign = sheetOf("codemirror");
    r.adoptedStyleSheets = [foreign];
    adoptStyles(r, plan());
    const remove = addStyleSheet("page");
    expect(css(r)).toEqual(["codemirror", "required", "defaults", "page"]);
    remove();
    expect(css(r)).toEqual(["codemirror", "required", "defaults"]);
  });

  test("the default look can be dropped for every root or for one, never what function needs", () => {
    const a = root();
    const b = root();
    let unstyled = true;
    adoptStyles(
      a,
      plan(() => unstyled),
    );
    adoptStyles(b, plan());
    expect(css(a)).toEqual(["required"]);
    expect(css(b)).toEqual(["required", "defaults"]);
    setDefaultStyles(false);
    expect(css(b)).toEqual(["required"]);
    setDefaultStyles(true);
    unstyled = false;
    setDefaultStyles(true);
    expect(css(a)).toEqual(["required", "defaults"]);
  });

  test("a part of the default look comes after it, once for each sheet or text, and goes with it", () => {
    const r = root();
    adoptStyles(r, plan());
    const part = sheetOf("part");
    addDefaultSheet(part);
    addDefaultSheet(part);
    addDefaultSheet("lazy part");
    addDefaultSheet("lazy part");
    const remove = addStyleSheet("page");
    expect(css(r)).toEqual(["required", "defaults", "part", "lazy part", "page"]);
    setDefaultStyles(false);
    expect(css(r)).toEqual(["required", "page"]);
    remove();
  });
});
