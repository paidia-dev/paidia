import { readFileSync } from "node:fs";
import { mkdtemp, readFile, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build, createBuilder, createServer, type InlineConfig, preview } from "vite";
import { describe, expect, it, onTestFinished } from "vitest";
import { echoDirectory } from "../build/fixtures.ts";
import paidia, { type ViteOptions } from "./vite.ts";

describe("the Vite plugin", () => {
  it("has each of its options in docs/building.md", () => {
    const source = readFileSync(join(import.meta.dirname, "vite.ts"), "utf8");
    const body = /interface ViteOptions \{([\s\S]*?)\n\}/.exec(source)?.[1] ?? "";
    const options = [...body.matchAll(/^ {2}(\w+)\??:/gm)].map((m) => m[1]);
    expect(options.length).toBeGreaterThan(5);
    const doc = readFileSync(join(import.meta.dirname, "..", "..", "docs", "building.md"), "utf8");
    for (const option of options) expect(doc, option).toContain(`| \`${option}\` |`);
  });

  /** A site of one page and one server module, and what Vite is told of it. */
  async function site(options: Partial<ViteOptions> = {}) {
    const dir = await echoDirectory();
    const root = await mkdtemp(join(tmpdir(), "pg-vite-"));
    await writeFile(join(root, "index.html"), "<p>page</p>");
    await writeFile(join(root, "server.js"), "export default 1;");
    const config = {
      configFile: false,
      logLevel: "silent",
      root,
      base: "/sub/",
      plugins: [paidia({ dir, ...options })],
    } satisfies InlineConfig;
    return { config, dir, at: (...path: string[]) => join(root, ...path) };
  }
  const there = (path: string) =>
    stat(path).then(
      () => true,
      () => false,
    );

  it("copies the directory into the output at its base, with the header rules for Vite's base", async () => {
    const { config, at } = await site();
    await build(config);
    expect(await readFile(at("dist", "paidia", "index.json"), "utf8")).toContain('"echo"');
    expect(await readFile(at("dist", "_headers"), "utf8")).toContain("/sub/paidia/frame/wasm/*");
  });

  it("writes no headers when told not to", async () => {
    const { config, at } = await site({ headers: false, base: "/p" });
    await build({ ...config, build: { outDir: "out" } });
    expect(await there(at("out", "p", "index.json"))).toBe(true);
    expect(await there(at("out", "_headers"))).toBe(false);
  });

  it("copies it once, into the output for browsers, where a build has a server's part too", async () => {
    const { config, at } = await site();
    const builder = await createBuilder({
      ...config,
      builder: {},
      environments: {
        client: { build: { outDir: "out/client" } },
        ssr: { build: { outDir: "out/server", rollupOptions: { input: "server.js" } } },
      },
    });
    await builder.buildApp();
    expect(await there(at("out", "server"))).toBe(true);
    expect(await there(at("out", "client", "paidia", "index.json"))).toBe(true);
    const rules = await readFile(at("out", "client", "_headers"), "utf8");
    expect(rules.match(/# Paidia/g)).toHaveLength(1);
    expect(await there(at("out", "server", "paidia"))).toBe(false);
    expect(await there(at("out", "server", "_headers"))).toBe(false);
  });

  it("serves it in development and in a preview with the host's headers, and writes nothing", async () => {
    const policies = async (options: Partial<ViteOptions>) => {
      const { config, dir, at } = await site(options);
      const server = await createServer({ ...config, server: { port: 0, host: "127.0.0.1" } });
      onTestFinished(() => server.close());
      await server.listen();
      const index = JSON.parse(await readFile(join(dir, "index.json"), "utf8")) as {
        frames: { wasm: string };
      };
      const ask = async (urls: { local: string[] } | null) => {
        const url = new URL(`paidia/${index.frames.wasm}`, urls?.local[0]);
        const { status, headers } = await fetch(url);
        expect(status).toBe(200);
        return headers.get("content-security-policy");
      };
      const developed = await ask(server.resolvedUrls);
      await server.close();
      expect(await there(at("dist"))).toBe(false);
      await build(config);
      const built = await preview({ ...config, preview: { port: 0, host: "127.0.0.1" } });
      onTestFinished(() => built.close());
      return [developed, await ask(built.resolvedUrls)];
    };
    const [developed, previewed] = await policies({ frameAncestors: "https://a.example" });
    expect(developed).toContain("frame-ancestors https://a.example");
    expect(previewed).toBe(developed);
    expect(await policies({ host: "none" })).toEqual([null, null]);
  });
});
