import { readFileSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { echoDirectory } from "../build/fixtures.ts";
import paidia from "./vite.ts";

describe("the Vite plugin", () => {
  it("has each of its options in docs/building.md", () => {
    const source = readFileSync(join(import.meta.dirname, "vite.ts"), "utf8");
    const body = /interface ViteOptions \{([\s\S]*?)\n\}/.exec(source)?.[1] ?? "";
    const options = [...body.matchAll(/^ {2}(\w+)\??:/gm)].map((m) => m[1]);
    expect(options.length).toBeGreaterThan(5);
    const doc = readFileSync(join(import.meta.dirname, "..", "..", "docs", "building.md"), "utf8");
    for (const option of options) expect(doc, option).toContain(`| \`${option}\` |`);
  });

  it("copies the directory into the output at its base, with the header rules for Vite's base", async () => {
    const dir = await echoDirectory();
    const root = await mkdtemp(join(tmpdir(), "pg-vite-"));
    const plugin = paidia({ dir });
    plugin.configResolved({ base: "/sub/", root, build: { outDir: "dist" } });
    await plugin.closeBundle();
    expect(await readFile(join(root, "dist", "paidia", "index.json"), "utf8")).toContain('"echo"');
    expect(await readFile(join(root, "dist", "_headers"), "utf8")).toContain(
      "/sub/paidia/frame/wasm/*",
    );
  });

  it("writes no headers when told not to, and nothing before it knows the build", async () => {
    const dir = await echoDirectory();
    const root = await mkdtemp(join(tmpdir(), "pg-vite-"));
    const plugin = paidia({ dir, headers: false, base: "/p" });
    await plugin.closeBundle();
    await expect(stat(join(root, "dist"))).rejects.toThrow();
    plugin.configResolved({ base: "/", root, build: { outDir: join(root, "out") } });
    await plugin.closeBundle();
    expect((await stat(join(root, "out", "p", "index.json"))).isFile()).toBe(true);
    await expect(stat(join(root, "out", "_headers"))).rejects.toThrow();
  });
});
