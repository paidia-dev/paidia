import { readFileSync } from "node:fs";
import { mkdtemp, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build, createBuilder, createServer, type InlineConfig, preview } from "vite";
import { describe, expect, it, onTestFinished } from "vitest";
import { run } from "../build/cli.ts";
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

  it("tells the elements in the bundle and in development where the directory is", async () => {
    const kernel = join(import.meta.dirname, "..", "kernel", "index.ts");
    const told = async (vite: string, own?: string) => {
      const { config, at } = await site(own === undefined ? {} : { base: own });
      await writeFile(at("index.html"), '<script type="module" src="./main.js"></script>');
      await writeFile(
        at("main.js"),
        `import { defaultBase } from ${JSON.stringify(kernel)};\ndocument.title = defaultBase();`,
      );
      await build({ ...config, base: vite, build: { minify: false } });
      const files = (await readdir(at("dist", "assets"))).filter((name) => name.endsWith(".js"));
      const code = await Promise.all(
        files.map((name) => readFile(at("dist", "assets", name), "utf8")),
      );
      return /function defaultBase\(\) \{[^}]*\}/.exec(code.join("\n"))?.[0];
    };
    expect(await told("/sub/")).toContain('return "/sub/paidia/"');
    expect(await told("/sub/", "/play")).toContain('return "/sub/play/"');
    // A relative base says no path: the site is taken to be at its origin's root.
    expect(await told("./", "/play/")).toContain('return "/play/"');

    // An address is for the assets: the site is at its own origin's root.
    expect(await told("https://cdn.example.org/assets/")).toContain('return "/paidia/"');
  });

  it.each([
    ["/sub/", "/sub/paidia/", "/sub/paidia/"],
    ["./", "/paidia/", "/paidia/"],
    // Vite's dev server has the site at the address's path; a preview's bundle was told the built site's.
    ["https://cdn.example.org/assets/", "/assets/paidia/", "/paidia/"],
  ])(
    "serves the directory where the elements are told, with Vite's base %s",
    async (base, developed, built) => {
      const { config } = await site();
      const at = { port: 0, host: "127.0.0.1" };
      const server = await createServer({ ...config, base, server: at });
      onTestFinished(() => server.close());
      await server.listen();
      const local = server.resolvedUrls?.local[0];
      // Vite's client defines the constant for every module, a prepared package's too.
      const client = new URL("@vite/client", local);
      const environment = /import "([^"]*env\.mjs)"/.exec(await (await fetch(client)).text())?.[1];
      expect(await (await fetch(new URL(environment ?? "", client))).text()).toContain(
        `"__PAIDIA_BASE__": "${developed}"`,
      );
      expect((await fetch(new URL(`${developed}index.json`, local))).status).toBe(200);
      await build({ ...config, base });
      const previewed = await preview({ ...config, base, preview: at });
      onTestFinished(() => previewed.close());
      const { headers, status } = await fetch(
        new URL(`${built}index.json`, previewed.resolvedUrls?.local[0]),
      );
      // By the plugin, with the rules' headers, and not from Vite's copy in the output.
      expect([status, headers.get("x-content-type-options")]).toEqual([200, "nosniff"]);
    },
  );

  it("refuses an option there is not, and a directory there is not before it bundles", async () => {
    const { config, dir, at } = await site();
    expect(() => paidia({ dir, host: "none", bsae: "/play/" } as ViteOptions)).toThrow(
      new TypeError(
        'paidia(): unknown option "bsae": the options are dir, sandbox, base, headers, host, hostFile, frameAncestors, xFrameOptions',
      ),
    );
    const wrong = { ...config, plugins: [paidia({ dir: at("nowhere") })] };
    const sentence =
      /nowhere is not a directory: build the playgrounds directory first \(paidia site/;
    await expect(build(wrong)).rejects.toThrow(sentence);
    expect(await there(at("dist"))).toBe(false);
    await expect(createServer(wrong)).rejects.toThrow(sentence);
  });

  it("writes no headers when told not to", async () => {
    const { config, at } = await site({ headers: false, base: "/p" });
    await build({ ...config, build: { outDir: "out" } });
    expect(await there(at("out", "p", "index.json"))).toBe(true);
    expect(await there(at("out", "_headers"))).toBe(false);
  });

  it("fails a build whose site file does not hold the rules, and names the command that joins them (D254)", async () => {
    const { config, dir, at } = await site();
    const hostFile = at("vercel.json");
    const plugins = [paidia({ dir, host: "vercel", hostFile })];
    const built = () => build({ ...config, plugins });
    const command = /run paidia (headers \S+ --base \/sub\/paidia\/ --host vercel --into \S+),/;
    const said = await built().then(
      () => "",
      (error: Error) => error.message,
    );
    const io = { out: () => {}, err: () => {} };
    expect(await run(command.exec(said)?.[1]?.split(" ") ?? [], io), said).toBe(0);
    await built();
    expect(await there(at("dist", "_headers"))).toBe(false);
  });

  it("copies the directory once, with the header rules for Vite's base, into the output for browsers where a build has a server's part too", async () => {
    const { config, at } = await site();
    const builder = await createBuilder({
      ...config,
      builder: {},
      environments: {
        client: { build: { outDir: "out/client" } },
        ssr: { build: { outDir: "out/server", rolldownOptions: { input: "server.js" } } },
      },
    });
    await builder.buildApp();
    expect(await there(at("out", "server"))).toBe(true);
    expect(await readFile(at("out", "client", "paidia", "index.json"), "utf8")).toContain('"echo"');
    const rules = await readFile(at("out", "client", "_headers"), "utf8");
    expect(rules.match(/# Paidia/g)).toHaveLength(1);
    expect(rules).toContain("/sub/paidia/frame/wasm/*");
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
