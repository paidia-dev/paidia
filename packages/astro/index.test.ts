import { createHash } from "node:crypto";
import { chmod, mkdir, mkdtemp, readFile, stat, writeFile } from "node:fs/promises";
import type { IncomingMessage } from "node:http";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { join } from "node:path";
import { createServer, type InlineConfig, preview, type ViteDevServer } from "vite";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { echoDirectory } from "../build/fixtures.ts";
import { verifySite } from "../build/verify.ts";
import { copyInto, joinBase } from "../build/copy-site.ts";
import { pagePolicy } from "../headers/index.ts";
import { fencesFor } from "../markdown/fences.ts";
import { remarkPlaygrounds } from "../markdown/remark.ts";
import { renderStatic } from "../static/index.ts";
import paidia from "./index.ts";

/** A playgrounds directory with the echo language. */
async function playgroundsDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "pg-astro-"));
  await mkdir(join(dir, "packages", "echo.abc"), { recursive: true });
  await mkdir(join(dir, "headers"));
  await writeFile(
    join(dir, "index.json"),
    JSON.stringify({ packages: [{ id: "echo", aliases: ["ech"], path: "packages/echo.abc/" }] }),
  );
  await writeFile(
    join(dir, "packages", "echo.abc", "manifest.json"),
    JSON.stringify({ grammar: { path: "g.json" } }),
  );
  await writeFile(
    join(dir, "packages", "echo.abc", "g.json"),
    JSON.stringify({
      name: "echo",
      scopeName: "source.echo",
      patterns: [{ match: "\\becho\\b", name: "keyword.control.echo" }],
    }),
  );
  await writeFile(
    join(dir, "headers", "_headers"),
    "/paidia/frame/x.html\n  ! Content-Security-Policy\n",
  );
  return dir;
}

/** The module `<Playground>` reads is registered at every setup; the tests count the rest. */
const isVite = (update: unknown) =>
  typeof update === "object" && update !== null && "vite" in update;

describe("the remark plugin", () => {
  it("gives a prelude or setup fence to the next playground of its language, as templates", async () => {
    const plugin = remarkPlaygrounds({ dir: await playgroundsDir(), base: "/paidia" });
    const tree = {
      type: "root",
      children: [
        { type: "code", lang: "echo", meta: "setup", value: "echo <s>" },
        { type: "code", lang: "ech", meta: "prelude", value: "echo p" },
        { type: "code", lang: "echo", meta: "playground", value: "echo code" },
        { type: "code", lang: "echo", meta: "playground", value: "echo second" },
      ],
    };
    plugin(tree);
    const [setup, prelude, first, second] = tree.children as { type: string; value: string }[];
    // The part fences leave nothing on the page.
    expect(setup).toEqual({ type: "html", value: "" });
    expect(prelude).toEqual({ type: "html", value: "" });
    expect(first?.value).toContain("<template data-prelude>echo p</template>");
    expect(first?.value).toContain("<template data-setup>echo &lt;s&gt;</template>");
    // Taken once: the next playground has none.
    expect(second?.value).not.toContain("<template");
  });

  it("turns playground fences into elements, highlighted, with one script per page", async () => {
    const plugin = remarkPlaygrounds({ dir: await playgroundsDir(), base: "/paidia" });
    const tree = {
      type: "root",
      children: [
        { type: "code", lang: "ech", meta: "playground", value: 'echo "<b>"' },
        { type: "code", lang: "echo", meta: 'playground readonly label="Second"', value: "echo 2" },
        { type: "code", lang: "echo", meta: null, value: "not a playground" },
        { type: "code", lang: "cobol", meta: "playground", value: "unknown language" },
      ],
    };
    plugin(tree);
    const [first, second, plain, unknown] = tree.children as { type: string; value: string }[];
    expect(first?.type).toBe("html");
    expect(first?.value).toContain(
      '<script type="module" src="/paidia/element/define.js"></script>',
    );
    expect(first?.value).toContain(
      '<paidia-playground language="echo" base="/paidia/" data-pg-name="echo">',
    );
    expect(first?.value).toContain('<span class="pg-t-keyword">echo</span>');
    expect(first?.value).toContain("&lt;b&gt;");
    expect(first?.value).not.toMatch(/style=/);
    expect(second?.value).not.toContain("<script");
    expect(second?.value).toContain('label="Second" readonly data-pg-name="echo">');
    expect(plain?.type).toBe("code");
    expect(unknown?.type).toBe("code");
  });

  it("reads a label with spaces, and escapes it into the attribute", async () => {
    const plugin = remarkPlaygrounds({ dir: await playgroundsDir(), base: "/paidia/" });
    const tree = {
      type: "root",
      children: [
        { type: "code", lang: "echo", meta: 'label="a <b> "x" readonly" playground', value: "x" },
        { type: "code", lang: "echo", meta: 'label="a playground"', value: "y" },
      ],
    };
    plugin(tree);
    const [first, second] = tree.children as { type: string; value: string }[];
    expect(first?.value).toContain('label="a &lt;b&gt;"');
    expect(first?.value).not.toContain(" readonly>");
    expect(second?.type).toBe("code");
  });
});

describe("the build hook", () => {
  it("copies the playgrounds under base and appends their headers, rendered for the URL base", async () => {
    const from = await echoDirectory();
    const site = await mkdtemp(join(tmpdir(), "pg-site-"));
    await writeFile(join(site, "_headers"), "/*\n  X-Frame-Options: DENY\n");
    await copyInto(from, site, "/paidia/", true, { base: "/sub/paidia/" });
    expect(await readFile(join(site, "paidia", "index.json"), "utf8")).toContain('"echo"');
    const headers = await readFile(join(site, "_headers"), "utf8");
    expect(headers.startsWith("/*\n  X-Frame-Options: DENY\n")).toBe(true);
    expect(headers).toMatch(
      /\n\n# Paidia \(packages\/headers\)\n(?:#.*\n)+\n\/sub\/paidia\/frame\/wasm\/\*/,
    );
    expect(headers).not.toContain("X-Frame-Options: DENY\n  X-Frame");
  });

  it("writes no header file for a host that sends none", async () => {
    const from = await echoDirectory();
    const site = await mkdtemp(join(tmpdir(), "pg-site-"));
    await copyInto(from, site, "/paidia/", true, { host: "none" });
    expect(await readFile(join(site, "paidia", "index.json"), "utf8")).toContain('"echo"');
    await expect(stat(join(site, "_headers"))).rejects.toThrow();
    await expect(stat(join(site, "paidia", "headers", "nginx.conf"))).rejects.toThrow();
  });

  it("puts Apache's file where Apache reads it, among the names a deploy copies last", async () => {
    const site = await mkdtemp(join(tmpdir(), "pg-site-"));
    await copyInto(await echoDirectory(), site, "/paidia/", true, { host: "apache" });
    const paidia = join(site, "paidia");
    expect(await readFile(join(paidia, ".htaccess"), "utf8")).toContain("'/paidia/frame/wasm/*'");
    expect(await readFile(join(paidia, "fixed-names.txt"), "utf8")).toContain("/.htaccess\n");
  });

  it("renders nginx's file into the copy instead, and with the options", async () => {
    const from = await echoDirectory();
    const site = await mkdtemp(join(tmpdir(), "pg-site-"));
    await copyInto(from, site, "/paidia/", true, {
      host: "nginx",
      frameAncestors: "'self' https://example.org",
    });
    const conf = await readFile(join(site, "paidia", "headers", "nginx.conf"), "utf8");
    expect(conf).toContain("location ^~ /paidia/frame/wasm/");
    expect(conf).toContain("frame-ancestors 'self' https://example.org");
    await expect(stat(join(site, "_headers"))).rejects.toThrow();
  });

  it("builds a site that verifies, and fails the build when it does not", async () => {
    const from = await echoDirectory();
    const site = await mkdtemp(join(tmpdir(), "pg-site-"));
    const hooks = paidia({ dir: from, precompute: false }).hooks;
    const context = { dir: pathToFileURL(`${site}/`) };
    await writeFile(join(site, "index.html"), "<p>no playground</p>");
    await hooks["astro:build:done"](context);
    expect((await verifySite(site, { base: "/paidia/" })).filter((f) => !f.ok)).toEqual([]);
    // A site that turns the rules off has frames with the site's own policy.
    const other = await mkdtemp(join(tmpdir(), "pg-site-"));
    await writeFile(join(other, "_headers"), "/*\n  Content-Security-Policy: default-src 'none'\n");
    await expect(
      paidia({ dir: from, precompute: false, headers: false }).hooks["astro:build:done"]({
        dir: pathToFileURL(`${other}/`),
      }),
    ).rejects.toThrow(/does not serve the playgrounds as cloudflare would/);
    await expect(
      paidia({ dir: from, precompute: false, headers: false, verify: "warn" }).hooks[
        "astro:build:done"
      ]({ dir: pathToFileURL(`${other}/`) }),
    ).resolves.toBeUndefined();
  });

  it.each(["none", "cloudflare"] as const)(
    "judges a page of islands that the site names, for %s, and warns once of one it does not",
    async (host) => {
      const from = await echoDirectory();
      const built = async (frames: string, options: object) => {
        const site = await mkdtemp(join(tmpdir(), "pg-site-"));
        const policy = `default-src 'self'; img-src 'self' blob:; frame-src ${frames}`;
        await writeFile(
          join(site, "index.html"),
          `<!doctype html><meta http-equiv="Content-Security-Policy" content="${policy}"><astro-island></astro-island>`,
        );
        const warn = vi.fn();
        const { hooks } = paidia({ dir: from, base: "/", host, execute: false, ...options });
        await hooks["astro:build:done"]({
          dir: pathToFileURL(`${site}/`),
          logger: { warn, info: () => {} },
        });
        return warn.mock.calls.flat().join("\n");
      };
      const said = await built("'none'", {});
      expect(said.match(/shows no playground in its HTML/g)).toHaveLength(1);
      expect(said).toContain("with the option `page`");
      const page = ["index.html"];
      expect(await built("'self'", { page })).toBe("");
      await expect(built("'none'", { page })).rejects.toThrow(
        /page \/: its policy does not allow 'self' in frame-src/,
      );
    },
  );

  it("tells an island's elements where the directory is, and refuses an option there is not", async () => {
    const dir = await playgroundsDir();
    const defined: unknown[] = [];
    await paidia({ dir, base: "/play/" }).hooks["astro:config:setup"]({
      config: { base: "/docs" },
      updateConfig: (update: { vite?: { define?: unknown } }) =>
        void defined.push(update.vite?.define),
    });
    expect(defined).toContainEqual({ __PAIDIA_BASE__: '"/docs/play/"' });
    expect(() => paidia({ dir, bsae: "/play/" } as never)).toThrow(
      /^paidia\(\): unknown option "bsae"/,
    );
  });

  it("starts no worker for a page's code where the site says so (D243)", async () => {
    const dir = await echoDirectory();
    const site = await mkdtemp(join(tmpdir(), "pg-site-"));
    const document = fencesFor({ dir, base: "/paidia/", allow: ["notes"] }).document();
    const page = [
      { lang: "echo playground states", value: "a" },
      { lang: "echo playground precompute", value: "b" },
      { lang: "echo playground notes", value: "abcd\n// ^?" },
    ]
      .map((fence) => document.convert(fence))
      .join("\n");
    const threads = vi.fn();
    process.on("worker", threads);
    onTestFinished(() => void process.off("worker", threads));
    const built = async (options: object) => {
      await writeFile(join(site, "index.html"), page);
      const { hooks } = paidia({ dir, verify: false, ...options });
      await hooks["astro:build:done"]({ dir: pathToFileURL(`${site}/`) }).catch(() => {});
      return threads.mock.calls.length > 0;
    };
    expect(await built({ notes: true, execute: false })).toBe(false);
    expect(await readFile(join(site, "index.html"), "utf8")).toBe(
      page.replace(' data-build="states"', ""),
    );
    expect(await built({ precompute: false, runs: false })).toBe(true);
    for (const more of [{ runs: true }, { precompute: "all" }, { execute: "no" }] as object[])
      expect(() => paidia({ dir, execute: false, ...more } as never)).toThrow(TypeError);
  });

  it("adds the hash of each inline script the site names to a site with a CSP", async () => {
    const dir = await echoDirectory();
    const text = "window._$HY||(_$HY={events:[]});";
    const given = `sha256-${createHash("sha256").update("other").digest("base64")}`;
    /** What a setup writes beside the module `<Playground>` reads. */
    const written = async (options: object, config: object) => {
      const updates: unknown[] = [];
      await paidia({ dir, ...options }).hooks["astro:config:setup"]({
        config: {
          markdown: { processor: { name: "unified", options: { remarkPlugins: [] } } },
          ...config,
        },
        updateConfig: (c: unknown) => updates.push(c),
      } as never);
      return updates.filter((u) => !isVite(u));
    };
    const hashes = [`sha256-${createHash("sha256").update(text).digest("base64")}`, given];
    // A text is hashed as the browser hashes the script's content; a hash is taken as it is.
    expect(
      await written({ inlineScripts: [text, given] }, { security: { csp: { directives: [] } } }),
    ).toEqual([{ security: { csp: { scriptDirective: { hashes, resources: [] } } } }]);
    // Without a policy, nothing is written.
    expect(await written({ inlineScripts: [text] }, {})).toEqual([]);
  });

  it("adds the sources a page with playgrounds needs to a site with a CSP, and says which", async () => {
    const dir = await echoDirectory();
    /** The site's `csp` with the integration's update joined as Astro joins it, and what was logged. */
    const added = async (csp: object | true) => {
      const said: string[] = [];
      let update = {} as { directives?: string[]; scriptDirective: { resources: unknown[] } };
      await paidia({ dir }).hooks["astro:config:setup"]({
        config: { security: { csp } },
        updateConfig: (c: { security?: { csp: typeof update } }) => {
          if (c.security) update = c.security.csp;
        },
        logger: { info: (m: string) => said.push(m) },
      } as never);
      const { directives } = csp === true ? update : (csp as { directives: string[] });
      return { directives, resources: update.scriptDirective.resources, said };
    };
    // Astro's own `script-src` has 'self'; nothing limits an image or a connection.
    expect(await added(true)).toEqual({
      directives: ["frame-src 'self'"],
      resources: [],
      said: ["added to security.csp, for the playgrounds: frame-src 'self'"],
    });
    const strict = {
      directives: ["default-src 'none'", "img-src 'self'", "connect-src https://api.example"],
      scriptDirective: { resources: ["https://cdn.example"] },
    };
    const full = await added(strict);
    expect(full).toEqual({
      directives: [
        "default-src 'none'",
        "img-src 'self' blob:",
        "connect-src https://api.example 'self'",
        "frame-src 'self'",
      ],
      resources: [{ resource: "'self'", kind: "default" }],
      said: [
        "added to security.csp, for the playgrounds: img-src 'self' blob:; connect-src https://api.example 'self'; frame-src 'self'; script-src 'self'",
      ],
    });
    // A policy that has them stays.
    strict.scriptDirective.resources.push("'self'");
    expect(await added(strict)).toEqual({
      directives: full.directives,
      resources: [],
      said: [],
    });
  });

  it.each([
    { command: "dev", base: "/sub" },
    { command: "dev", base: "/" },
    { command: "preview", base: "/sub" },
  ])(
    "serves the directory in $command below $base with the host's headers",
    async ({ command, base }) => {
      const dir = await echoDirectory();
      const sent = async (host: "netlify" | "none") => {
        const vite: InlineConfig[] = [];
        const { hooks } = paidia({ dir, host, frameAncestors: "https://a.example" });
        await hooks["astro:config:setup"]({
          config: { base },
          updateConfig: (c: { vite?: InlineConfig }) => c.vite && vite.push(c.vite),
          command,
        } as never);
        const root = await mkdtemp(join(tmpdir(), "pg-site-"));
        await copyInto(dir, join(root, "dist"), "/paidia/", true, { host: "none" });
        // The servers as Astro starts them: a preview without the site's plugins, and in development a
        // handler before all others that takes the base off.
        const development = {
          name: "astro",
          configureServer(server: ViteDevServer) {
            hooks["astro:server:setup"]({ server });
            return () => {
              server.middlewares.stack.unshift({
                route: "",
                handle: (request: IncomingMessage, _: unknown, next: () => void) => {
                  request.url = request.url?.replace(base, "/").replace("//", "/") ?? "/";
                  next();
                },
              });
            };
          },
        };
        const site: InlineConfig = { configFile: false, logLevel: "silent", root, base };
        const bind = { port: 0, host: "127.0.0.1" };
        const server =
          command === "preview"
            ? await preview({ ...site, preview: { ...vite.at(-1)?.preview, ...bind } })
            : await createServer({ ...site, plugins: [development], server: bind });
        onTestFinished(() => server.close());
        if ("listen" in server) await server.listen();
        const { frames } = JSON.parse(await readFile(join(dir, "index.json"), "utf8"));
        const at = (path: string) =>
          fetch(
            new URL(joinBase(base, `paidia/${path}`).slice(0, -1), server.resolvedUrls?.local[0]),
          );
        const frame = await at(frames.wasm);
        return {
          ok: frame.ok,
          policy: frame.headers.get("content-security-policy"),
          missing: (await at("missing")).ok,
        };
      };
      expect(await sent("netlify")).toEqual({
        ok: true,
        policy: expect.stringContaining("frame-ancestors https://a.example"),
        missing: false,
      });
      expect(await sent("none")).toEqual({ ok: true, policy: null, missing: false });
    },
  );

  it("moves the policy of a page with a playground to the start of the head for a host with no headers", async () => {
    const site = await mkdtemp(join(tmpdir(), "pg-site-"));
    const policy = `<meta http-equiv="content-security-policy" content="${pagePolicy()}">`;
    const page = (head: string, body: string) =>
      writeFile(
        join(site, `${body}.html`),
        `<head>${head}</head><paidia-${body}></paidia-${body}>`,
      );
    await page(`<title>T</title>${policy}`, "playground");
    await page(`<title>T</title>${policy}`, "text");
    const latin1 = Buffer.from(
      `<title>\u00e9</title>${policy}<paidia-output></paidia-output>`,
      "latin1",
    );
    await writeFile(join(site, "latin1.html"), latin1);
    const said: string[] = [];
    const built = {
      dir: await echoDirectory(),
      host: "none",
      runs: false,
      verify: "warn",
    } as const;
    await paidia(built).hooks["astro:build:done"]({
      dir: pathToFileURL(`${site}/`),
      logger: { info: (m: string) => said.push(m), warn: (m: string) => said.push(m) },
    });
    expect(said).toContain(
      "the policy stays where it is, since the page is not UTF-8: latin1.html",
    );
    expect(await readFile(join(site, "latin1.html"))).toEqual(latin1);
    expect(said).toContain("the policy is put at the start of the head: 1 page");
    expect(await readFile(join(site, "playground.html"), "utf8")).toContain(`<head>${policy}<ti`);
    expect(await readFile(join(site, "text.html"), "utf8")).toContain(`${policy}</head>`);
  });

  it("refuses, at configuration, an inline script that is not a script's text or its sha256- hash", async () => {
    const dir = await echoDirectory();
    // A script may start with a quoted string, end with one, or name a hash inside it.
    expect(() =>
      paidia({
        dir,
        inlineScripts: ["'use strict';window.x=1", "window.x='a'", "window.y='sha256-a'"],
      }),
    ).not.toThrow();
    for (const [inlineScripts, problem] of [
      ["window.x=1", "expected an array"],
      [[42], "expected a string"],
      [[""], "shorter than 1"],
      [["<script>window.x=1"], "not its <script> element"],
      [["'unsafe-inline'"], "not a source of the policy"],
      [["'sha256-abc='"], "not a source of the policy"],
      [["'self' 'unsafe-inline'"], "not a source of the policy"],
      [["  'SELF'"], "not a source of the policy"],
      [["nonce-abc"], "not a source of the policy"],
      [["NONCE-abc"], "not a source of the policy"],
      [["sha256-short"], "44 characters of base64"],
      [[`sha384-${"A".repeat(64)}`], "44 characters of base64"],
      [[`SHA256-${"A".repeat(43)}=`], "44 characters of base64"],
      [["window.x=1;\r\nwindow.y=2"], "without a carriage return"],
    ] as const) {
      let error: unknown;
      try {
        paidia({ dir, inlineScripts } as never);
      } catch (thrown) {
        error = thrown;
      }
      expect(error, String(inlineScripts)).toBeInstanceOf(TypeError);
      expect((error as Error).message).toMatch(/^paidia\(\{ inlineScripts \}\): /);
      expect((error as Error).message).toContain(problem);
    }
  });

  it("joins the Markdown processor's own plugin list, and falls back to markdown.remarkPlugins", async () => {
    const hooks = paidia({ dir: await echoDirectory() }).hooks;
    const lists = { remarkPlugins: [] as unknown[], mdastPlugins: [] as unknown[] };
    const updates: unknown[] = [];
    for (const name of ["unified", "satteri"])
      await hooks["astro:config:setup"]({
        config: { markdown: { processor: { name, options: lists } } },
        updateConfig: (c: unknown) => updates.push(c),
      } as never);
    expect(lists.remarkPlugins).toHaveLength(1);
    expect(lists.mdastPlugins).toHaveLength(1);
    expect(updates.filter((u) => !isVite(u))).toEqual([]);
    await hooks["astro:config:setup"]({
      config: {},
      updateConfig: (c: unknown) => updates.push(c),
    } as never);
    expect(updates.filter((u) => !isVite(u))).toHaveLength(1);
  });

  it("stands in the configuration with its options and languages, by which Astro renders a collection anew", async () => {
    const dir = await playgroundsDir();
    /** The processors' lists as Astro writes them to tell whether its configuration changed. */
    const written = async (options: object) => {
      const lists = { remarkPlugins: [] as unknown[], mdastPlugins: [] as unknown[] };
      for (const name of ["unified", "satteri"])
        await paidia({ dir, ...options }).hooks["astro:config:setup"]({
          config: { markdown: { processor: { name, options: lists } } },
          updateConfig: () => {},
        } as never);
      return [JSON.stringify(lists.remarkPlugins), JSON.stringify(lists.mdastPlugins)];
    };
    const [before, same, strict] = [
      await written({}),
      await written({}),
      await written({ mistakes: "error" }),
    ];
    await writeFile(join(dir, "index.json"), JSON.stringify({ packages: [] }));
    const fewer = await written({});
    expect(same).toEqual(before);
    for (const other of [strict, fewer])
      for (const [i, list] of other.entries()) expect(list).not.toBe(before[i]);
  });

  it("gives the plugin and <Playground> script: false, so that neither writes the element's script tag", async () => {
    const dir = await echoDirectory();
    const given = async (options: { script?: boolean }) => {
      let module = "";
      const remarkPlugins: unknown[] = [];
      await paidia({ dir, ...options }).hooks["astro:config:setup"]({
        config: { markdown: { processor: { name: "unified", options: { remarkPlugins } } } },
        updateConfig: (c: { vite?: { plugins?: { load(id: string): string }[] } }) => {
          module += c.vite?.plugins?.[0]?.load("\0virtual:paidia") ?? "";
        },
      } as never);
      const body = module
        .replace("export default", "const config =")
        .replace("export const", "const");
      const { config, firstOn } = new Function(`${body}; return { config, firstOn };`)() as {
        config: { script?: boolean };
        firstOn(page: object): boolean;
      };
      expect((remarkPlugins[0] as [unknown, object])[1]).toMatchObject(config);
      const [one, other] = [{}, {}];
      expect([one, one, other].map((page) => firstOn(page))).toEqual([true, false, true]);
      return config.script;
    };
    expect(await given({ script: false })).toBe(false);
    expect(await given({})).toBeUndefined();
  });

  it("hands the fences' options on whole (D228), and with notes allows a fence's notes and answers them (D96)", async () => {
    const dir = await echoDirectory();
    const remarkPlugins: unknown[] = [];
    const fences = {
      allow: ["toolbar"],
      defaults: { editor: "basic" },
      precompute: false,
    } as const;
    const hooks = paidia({ dir, notes: true, verify: false, ...fences }).hooks;
    await hooks["astro:config:setup"]({
      config: { markdown: { processor: { name: "unified", options: { remarkPlugins } } } },
      updateConfig: () => {},
    } as never);
    expect((remarkPlugins[0] as [unknown, object])[1]).toEqual({
      ...fences,
      dir,
      base: "/paidia/",
      allow: ["toolbar", "notes"],
      index: expect.any(String),
    });
    const site = await mkdtemp(join(tmpdir(), "pg-site-"));
    const page = renderStatic(
      { language: "echo", code: "abc\n// ^?" },
      { notes: { comment: "//" } },
    );
    await writeFile(join(site, "index.html"), page);
    await hooks["astro:build:done"]({ dir: pathToFileURL(`${site}/`) });
    expect(await readFile(join(site, "index.html"), "utf8")).toContain(
      'data-text="echo: 3 characters"',
    );
  });
});

describe("the integration's helpers", () => {
  it("joins Astro's base and the playgrounds' into one URL path", () => {
    // A path of the page's own origin, however it is written.
    for (const base of ["\\\\other.example\\", "/\\other.example/", "//other.example/"])
      expect(joinBase("/", base), base).toBe("/other.example/");
    expect(joinBase("/", "/paidia/")).toBe("/paidia/");
    expect(joinBase("/sub", "paidia")).toBe("/sub/paidia/");
    expect(joinBase("/sub/", "/paidia/")).toBe("/sub/paidia/");
  });

  it("copies read-only files as writable ones", async () => {
    const from = await playgroundsDir();
    await chmod(join(from, "index.json"), 0o444);
    const site = await mkdtemp(join(tmpdir(), "pg-site-"));
    await copyInto(from, site, "/paidia/", false);
    expect((await stat(join(site, "paidia", "index.json"))).mode & 0o200).toBe(0o200);
  });
});
