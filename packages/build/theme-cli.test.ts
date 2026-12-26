import { describe, expect, it } from "vitest";
import { run } from "./cli.ts";

const capture = () => {
  const out: string[] = [];
  const err: string[] = [];
  return { io: { out: (t: string) => out.push(t), err: (t: string) => err.push(t) }, out, err };
};

describe("paidia theme", () => {
  it("writes a preset with tokens set, and lists the presets", async () => {
    const a = capture();
    expect(await run(["theme", "nord", "--set", "blue=#0a7", "--set", "radius=0"], a.io)).toBe(0);
    const css = a.out.join("\n");
    // As the shipped sheet does: whose colours they are, and by which licence.
    expect(css).toMatch(/^\/\*!\n.*Sven Greb.*Permission is hereby granted.*\*\/\n/s);
    expect(css).toContain("@layer paidia.themes");
    expect(css).toContain("--pgt-blue: #0a7;");
    expect(css).toContain("--pgt-radius: 0;");
    expect(css).not.toMatch(/--pg-[a-z]+\s*:/);
    const list = capture();
    expect(await run(["theme", "--list"], list.io)).toBe(0);
    expect(list.out.join("\n")).toContain("tokyo-night");
    const scoped = capture();
    expect(await run(["theme", "--name", "mine"], scoped.io)).toBe(0);
    expect(scoped.out.join("\n")).toContain('[data-pg-theme="mine"] {');
  });

  it("refuses a value that is not a colour, length, number or font", async () => {
    for (const set of [
      "red=red; } body { display: none",
      "blue=url(https://example.test/x)",
      "radius=var(--pg-x)",
      "font-mono=monospace; x: y",
      "editor-border=1px solid red",
      "nothing=red",
    ]) {
      const a = capture();
      expect(await run(["theme", "--set", set], a.io), set).toBe(1);
      expect(a.out).toEqual([]);
      expect(a.err.join("")).not.toBe("");
    }
    expect(await run(["theme", "nope"], capture().io)).toBe(1);
  });
});
