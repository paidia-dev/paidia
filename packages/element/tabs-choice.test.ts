/** What is kept of a choice of tabs (docs/plan.md D196). */
import { afterEach, expect, test, vi } from "vitest";

afterEach(() => vi.unstubAllGlobals());

/** A page of its own, on a site whose storage holds `kept`. */
async function visit(kept: Map<string, string>) {
  vi.resetModules();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
  });
  const { configure } = await import("../kernel/index.ts");
  return { configure, ...(await import("./tabs-choice.ts")) };
}

test("the latest choice comes first on the next page; rememberSettings: false keeps it to this one", async () => {
  const kept = new Map<string, string>();
  const first = await visit(kept);
  for (const name of ["python", "ruby", "python"]) first.choose("language", name);
  const next = await visit(kept);
  expect(next.choices("language")).toEqual(["python", "ruby"]);
  expect(next.choices("version")).toEqual([]);

  const before = [...kept];
  const off = await visit(kept);
  off.configure({ rememberSettings: false });
  expect(off.choices("language")).toEqual([]);
  off.choose("language", "go");
  expect(off.choices("language")).toEqual(["go"]);
  expect([...kept]).toEqual(before);

  // What another script of the site left there is no choice.
  for (const other of ["{", '{"0":"x"}', "[1, null]"]) {
    const { choices } = await visit(new Map([["paidia:tabs:language", other]]));
    expect(choices("language")).toEqual([]);
  }
});
