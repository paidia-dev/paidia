import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { assemble, type ManifestSource } from "./assemble.ts";
import { importMap } from "./inline-scripts.ts";
import { run } from "./cli.ts";
import { echoDirectory } from "./fixtures.ts";

/** The echo package, with a terminator, and an exercise beside it. */
async function setup() {
  const pkg = await mkdtemp(join(tmpdir(), "cli-"));
  await cp(join(import.meta.dirname, "..", "conformance", "fixtures", "echo"), pkg, {
    recursive: true,
  });
  const source = JSON.parse(await readFile(join(pkg, "source.json"), "utf8")) as ManifestSource;
  (source as { document?: unknown }).document = { terminator: ";;" };
  await assemble(pkg, source);
  const exercise = await mkdtemp(join(tmpdir(), "cli-exercise-"));
  await mkdir(exercise, { recursive: true });
  for (const [name, text] of Object.entries({
    "setup.echo": "S\n",
    "prelude.echo": "P\n",
    "template.echo": "gap\n",
    "solution.echo": "done\n",
  }))
    await writeFile(join(exercise, name), text);
  return { pkg, exercise };
}

const capture = () => {
  const out: string[] = [];
  const err: string[] = [];
  return { io: { out: (t: string) => out.push(t), err: (t: string) => err.push(t) }, out, err };
};

describe("the paidia command", () => {
  it("composes an exercise's document as a host sends it", async () => {
    const { pkg, exercise } = await setup();
    const a = capture();
    expect(await run(["compose", pkg, "--exercise", exercise, "--json"], a.io)).toBe(0);
    expect(JSON.parse(a.out.join(""))).toEqual({
      text: "S\n;;\nP\n;;\ngap\n",
      firstLine: 4,
      codeStart: 10,
    });
    const b = capture();
    expect(await run(["compose", pkg, "--exercise", exercise, "--part", "solution"], b.io)).toBe(0);
    expect(b.out.join("")).toContain("S\n;;\nP\n;;\ndone\n");
    expect(b.out.join("")).toContain("the code starts at line 4");
  });

  it("composes from files", async () => {
    const { pkg, exercise } = await setup();
    const a = capture();
    const code = join(exercise, "solution.echo");
    expect(
      await run(
        ["compose", pkg, "--code", code, "--prelude", join(exercise, "prelude.echo")],
        a.io,
      ),
    ).toBe(0);
    expect(a.out.join("")).toContain("P\n;;\ndone\n");
  });

  it("checks a package, and says what is wrong with the usage", { timeout: 60_000 }, async () => {
    const { pkg } = await setup();
    const a = capture();
    expect(await run(["check", pkg], a.io)).toBe(0);
    expect(a.out.join("")).toContain("ok   manifest");
    const b = capture();
    expect(await run(["check"], b.io)).toBe(2);
    expect(b.err.join("")).toContain("usage: paidia");
    const c = capture();
    expect(await run(["frobnicate"], c.io)).toBe(2);
    expect(c.err.join("")).toContain("unknown command frobnicate");
    const d = capture();
    expect(await run(["exercises", pkg, pkg, "--mode", "both"], d.io)).toBe(2);
  });

  it("refuses a serve whose engine options are incomplete or unsafe", async () => {
    const refused = async (...args: string[]) => {
      const c = capture();
      expect(await run(["serve", ...args], c.io)).toBe(2);
      return c.err.join("");
    };
    expect(await refused()).toContain("serve needs a directory or --engines");
    expect(await refused("dir", "--origin", "https://a.example")).toContain("needs --engines");
    expect(await refused("--engines", "e")).toContain("--sandbox bubblewrap");
    expect(
      await refused("--engines", "e", "--sandbox", "unsafe-process", "--listen", "0.0.0.0:8080"),
    ).toContain("loopback only");
    expect(
      await refused("--engines", "e", "--sandbox", "unsafe-process", "--listen", "[::]:8080"),
    ).toContain("loopback only");
    expect(
      await refused(
        "--engines",
        "e",
        "--sandbox",
        "unsafe-process",
        "--listen",
        "127.0.0.1:1",
        "--port",
        "2",
      ),
    ).toContain("exclude each other");
  });

  it("lets the jail listen beyond loopback, and wants its filter", async () => {
    const c = capture();
    const saved = process.env["PAIDIA_SECCOMP"];
    delete process.env["PAIDIA_SECCOMP"];
    try {
      const engines = await mkdtemp(join(tmpdir(), "engines-"));
      expect(
        await run(
          ["serve", "--engines", engines, "--sandbox", "bubblewrap", "--listen", "0.0.0.0:0"],
          c.io,
        ),
      ).toBe(1);
    } finally {
      if (saved !== undefined) process.env["PAIDIA_SECCOMP"] = saved;
    }
    expect(c.err.join("")).toContain("needs the seccomp filter");
    expect(c.err.join("")).not.toContain("loopback");
  });

  it("renders no headers for a host that sends none", async () => {
    const c = capture();
    const dir = await echoDirectory();
    expect(await run(["headers", dir, "--base", "/p/", "--for", "none"], c.io)).not.toBe(0);
    expect(c.err.join("")).toContain("nothing to render");
  });

  it("renders headers for a base and a host, with the options", async () => {
    const dir = await echoDirectory();
    const a = capture();
    expect(await run(["headers", dir, "--base", "/chat/paidia", "--for", "cloudflare"], a.io)).toBe(
      0,
    );
    expect(a.out.join("")).toContain("/chat/paidia/frame/wasm/*\n  ! Content-Security-Policy");
    expect(a.out.join("")).toContain("frame-ancestors 'self'");
    expect(a.out.join("")).not.toContain("X-Frame-Options");
    const b = capture();
    await run(
      [
        "headers",
        dir,
        "--base",
        "/p/",
        "--for",
        "nginx",
        "--frame-ancestors",
        "'self' https://example.org",
        "--x-frame-options",
        "detach",
      ],
      b.io,
    );
    expect(b.out.join("")).toContain("location ^~ /p/frame/wasm/");
    expect(b.out.join("")).toContain("frame-ancestors 'self' https://example.org");
    const json = capture();
    expect(await run(["headers", dir, "--base", "/p/", "--for", "json"], json.io)).toBe(0);
    expect(JSON.parse(json.out.join(""))).toContainEqual({
      path: "/p/frame/wasm/*",
      name: "Content-Security-Policy",
      value: expect.stringContaining("frame-ancestors 'self'"),
    });
    const c = capture();
    expect(await run(["headers", dir, "--base", "/p/", "--for", "iis"], c.io)).toBe(2);
    expect(await run(["headers", dir, "--base", "/p/"], capture().io)).toBe(2);
  });

  it("prints the import map and its hash, alone or with a CDN page's additions (D151)", async () => {
    const url = "https://cdn.example/npm/@paidia/core@1.0.0/";
    const prefix = "@paidia/core/cdn/mapped/";
    const from = await mkdtemp(join(tmpdir(), "cli-cdn-"));
    await mkdir(join(from, "mapped"));
    await writeFile(join(from, "mapped", "chunks.json"), JSON.stringify({ prefix, chunks: {} }));
    const { text, element, hash } = importMap(url, prefix);
    // One spelling, its element, and the SHA-256 of that text, whether the URL ends in a slash.
    expect(text).toBe(
      '{"imports":{"@paidia/core/":"https://cdn.example/npm/@paidia/core@1.0.0/"}}',
    );
    expect(element).toBe(`<script type="importmap">${text}</script>`);
    expect(hash).toBe(`'sha256-${createHash("sha256").update(text).digest("base64")}'`);
    expect(importMap(url.slice(0, -1), prefix)).toEqual(importMap(url, prefix));
    for (const wrong of [
      "/npm/@paidia/core/",
      "data:text/javascript,",
      "",
      `${url}?v=1`,
      `${url}#x`,
    ])
      expect(() => importMap(wrong, prefix)).toThrow(TypeError);
    const alone = capture();
    expect(await run(["headers", "--importmap", url, "--from", from], alone.io)).toBe(0);
    expect(alone.out.join("")).toBe(`${element}\nscript-src ${hash};`);
    const withCdn = capture();
    expect(
      await run(
        ["headers", "--cdn", "https://cdn.example/npm/", "--importmap", url, "--from", from],
        withCdn.io,
      ),
    ).toBe(0);
    expect(withCdn.out.join("")).toContain(
      `${element}\nscript-src https://cdn.example/npm/ ${hash};`,
    );
    expect(await run(["headers", "--importmap", "/npm/", "--from", from], capture().io)).toBe(2);
    // A directory without the mapped table names no key.
    expect(await run(["headers", "--importmap", url, "--from", tmpdir()], capture().io)).toBe(2);
  });

  it("prints the Trusted Types directives alone or with a CDN page's additions (D122)", async () => {
    const alone = capture();
    expect(await run(["headers", "--trusted-types"], alone.io)).toBe(0);
    expect(alone.out.join("")).toBe(
      "require-trusted-types-for 'script';\ntrusted-types paidia paidia-loader;",
    );
    const withCdn = capture();
    expect(
      await run(["headers", "--cdn", "https://cdn.example/npm/", "--trusted-types"], withCdn.io),
    ).toBe(0);
    expect(withCdn.out.join("")).toContain("script-src https://cdn.example/npm/;");
    expect(withCdn.out.join("")).toContain("trusted-types paidia paidia-loader;");
    // A directory's rules are the frames', not the page's.
    const dir = await echoDirectory();
    expect(
      await run(
        ["headers", dir, "--base", "/p/", "--for", "nginx", "--trusted-types"],
        capture().io,
      ),
    ).toBe(2);
  });

  it("verifies a site, and fails with the findings", async () => {
    const root = await mkdtemp(join(tmpdir(), "cli-site-"));
    const dir = join(root, "paidia");
    await mkdir(dir);
    const built = await echoDirectory({ base: "/paidia/" });
    await cp(built, dir, { recursive: true });
    await writeFile(
      join(root, "_headers"),
      await readFile(join(dir, "headers", "_headers"), "utf8"),
    );
    const a = capture();
    expect(await run(["verify", root, "--base", "/paidia/"], a.io)).toBe(0);
    expect(a.out.join("")).toContain("checks passed");
    await writeFile(join(root, "_headers"), "");
    const b = capture();
    expect(await run(["verify", root, "--base", "/paidia/"], b.io)).toBe(1);
    expect(b.out.join("")).toContain("FAIL frame wasm");
  });
});
