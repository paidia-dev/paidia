import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import {
  chmod,
  cp,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { type AddressInfo, createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";
import { ALLOWABLE_FENCE_ATTRIBUTES } from "../data/fence.ts";
import { HOSTS } from "../headers/index.ts";
import { blobName, type Manifest, type RemoteWorker, workerBuild } from "../protocol/index.ts";
import { MODES } from "../testing/serve.ts";
import { assemble, type ManifestSource } from "./assemble.ts";
import { parseCommand, usageOf } from "./cli-table.ts";
import { COMMANDS, run } from "./cli.ts";
import { writeEngine } from "./engines.ts";
import { echoDirectory, echoPackage, fakeElement, fakeFrames } from "./fixtures.ts";
import { importMap } from "./inline-scripts.ts";
import { PAGES_STEPS } from "./pages.ts";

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

const CLI = join(import.meta.dirname, "cli.ts");

const capture = () => {
  const out: string[] = [];
  const err: string[] = [];
  return { io: { out: (t: string) => out.push(t), err: (t: string) => err.push(t) }, out, err };
};

it("prints nothing that a terminal obeys, and keeps lines and tabs (D243)", async () => {
  const { io, err } = capture();
  const dir = await echoDirectory();
  await writeFile(join(dir, "0\u009b2J\u001b[2J\u202e.txt"), "x");
  const said = capture();
  await run(["verify", dir], said.io);
  const verified = [...said.out, ...said.err].join("\n");
  expect(verified).toContain("0\\u009b2J\\u001b[2J\\u202e.txt");
  expect(await run(["a\u001b[2J\r\n\tb\rc"], io)).toBe(2);
  expect(err.join("\n")).toContain("unknown command a\\u001b[2J\r\n\tb\\u000dc\n");
});

/**
 * A command line of a usage form, every option given: a placeholder `<x>` becomes `x`, brackets and
 * ellipses go. An option with `choices` gets the first.
 */
function example(form: string, options: (typeof COMMANDS)[number]["options"]): string[] {
  const word = (w: string) => w.replace(/[[\]…]/g, "").replace(/^<(.*)>$/, "$1");
  const words = form.split(" ").filter((w) => w !== "");
  const at = words.indexOf("--");
  const given = Object.entries(options).flatMap(([name, option]) =>
    option.type === "boolean"
      ? [`--${name}`]
      : [`--${name}`, option.choices?.[0] ?? word(option.value ?? "v")],
  );
  // A form names some options itself (`--base <base>`): given once, from the form.
  const named = new Set(words.filter((w) => w.startsWith("--") && w !== "--"));
  const rest = given.filter((w, i) => !(named.has(w) || named.has(given[i - 1] ?? "")));
  const before = (at < 0 ? words : words.slice(0, at)).map(
    (w, i, all) => options[all[i - 1]?.slice(2) ?? ""]?.choices?.[0] ?? word(w),
  );
  return at < 0
    ? [...before, ...rest]
    : [...before, ...rest, "--", ...words.slice(at + 1).map(word)];
}

describe("the table of commands", () => {
  it("parses every usage form of every row with every option", () => {
    for (const row of COMMANDS)
      for (const form of row.args.length > 0 ? row.args : [""]) {
        const argv = example(form, row.options);
        expect(() => parseCommand(row, argv), `${row.name} ${argv.join(" ")}`).not.toThrow();
      }
  });

  it("refuses an unknown option with the command's usage, and prints help for each row", async () => {
    for (const row of COMMANDS) {
      const words = row.name.split(" ");
      const a = capture();
      expect(await run([...words, "--frobnicate"], a.io), row.name).toBe(2);
      expect(a.err.join("\n")).toBe(
        `Unknown option '--frobnicate'. To specify a positional argument starting with a '-', place it at the end of the command after '--', as in '-- "--frobnicate"\n${usageOf(row)}`,
      );
      const b = capture();
      expect(await run([...words, "--help"], b.io), row.name).toBe(0);
      expect(b.out.join("")).toMatch(new RegExp(`^usage: paidia ${row.name}`));
      expect(row.options, row.name).not.toHaveProperty("help");
    }
    const c = capture();
    expect(await run(["--help"], c.io)).toBe(0);
    for (const row of COMMANDS) expect(c.out.join("")).toContain(`  ${row.name} `);
    // A group's help: its commands by their second word.
    for (const group of ["worker"]) {
      const d = capture();
      expect(await run([group, "--help"], d.io), group).toBe(0);
      for (const row of COMMANDS.filter((r) => r.name.startsWith(`${group} `)))
        expect(d.out.join(""), row.name).toContain(`  ${row.name.split(" ")[1]} `);
    }
  });

  it("prints the version of the framework train", async () => {
    const root = JSON.parse(
      await readFile(join(import.meta.dirname, "..", "..", "package.json"), "utf8"),
    ) as { paidia: { version: string } };
    const a = capture();
    expect(await run(["--version"], a.io)).toBe(0);
    expect(a.out).toEqual([root.paidia.version]);
  });

  it("lists the rows by their first word, and each option's words as the code that reads them does", () => {
    const words = COMMANDS.map((row) => row.name.split(" ")[0]);
    expect(words).toEqual([...words].sort());
    const choices = (name: string, flag: string) =>
      COMMANDS.find((row) => row.name === name)?.options[flag]?.choices;
    expect(choices("headers", "host")).toEqual(HOSTS.filter((host) => host !== "none"));
    expect(choices("verify", "host")).toEqual(HOSTS);
    expect(choices("test-server", "mode")).toEqual(MODES);
    expect(choices("pages", "only")).toEqual(PAGES_STEPS);
    expect(choices("pages", "allow")).toEqual(ALLOWABLE_FENCE_ATTRIBUTES);
  });
});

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
    const file = join(pkg, "manifest.json");
    const manifest = JSON.parse(await readFile(file, "utf8"));
    await writeFile(file, JSON.stringify({ ...manifest, exmaples: [], retird: ["old"] }));
    const a = capture();
    expect(await run(["check", pkg], a.io)).toBe(0);
    expect(a.out.join("")).toContain("ok   manifest");
    const j = capture();
    expect(await run(["check", pkg, "--json"], j.io)).toBe(0);
    expect(JSON.parse(j.out.join("\n"))).toContainEqual({ check: "manifest", ok: true });
    // A key no host reads is a warning, with the likely right one (D190).
    expect(a.out.join("")).toContain(
      'warn manifest retird: no such key: is it "retired"? (a host ignores it)',
    );
    const b = capture();
    expect(await run(["check"], b.io)).toBe(2);
    expect(b.err.join("")).toContain("usage: paidia");
    const c = capture();
    expect(await run(["frobnicate"], c.io)).toBe(2);
    expect(c.err.join("")).toContain("unknown command frobnicate");
    // An options file with a key the kit does not know is a usage error, not a passing check.
    const misspelt = join(pkg, "options.json");
    await writeFile(misspelt, JSON.stringify({ hovr: { text: "abc" } }));
    const wrong = capture();
    expect(await run(["check", pkg, misspelt], wrong.io)).toBe(2);
    expect(wrong.err.join("")).toContain("hovr: unexpected key");
    const d = capture();
    expect(await run(["exercises", pkg, pkg, "--mode", "both"], d.io)).toBe(2);
    // What the environment lacks is no usage error.
    const e = capture();
    expect(await run(["frames", join(pkg, "out"), "--from", pkg], e.io)).toBe(1);
    expect(e.err.join("")).toMatch(/^no frame documents in /);
  });

  /** `serve` in a process of its own, until the test ends. */
  const serving = async (...args: string[]) => {
    const child = spawn(process.execPath, [CLI, "serve", ...args], { stdio: "pipe" });
    onTestFinished(() => void child.kill());
    const [line] = (await once(child.stdout, "data")) as [Buffer];
    return String(line);
  };

  it("serves a directory to this machine alone, or where --listen says, and prints the real address", async () => {
    const dir = await echoDirectory();
    for (const [args, address] of [
      [["--port", "0"], /^serving \S+ on (http:\/\/127\.0\.0\.1:\d+)\/p\/$/],
      [["--listen", "[::1]:0"], /^serving \S+ on (http:\/\/\[::1\]:\d+)\/p\/$/],
      [["--listen", "0.0.0.0:0"], /^serving \S+ on (http:\/\/0\.0\.0\.0:\d+)\/p\/$/],
    ] as const) {
      const said = (await serving(dir, "--base", "p", ...args)).trim();
      expect(said).toMatch(address);
      const origin = address.exec(said)?.[1];
      expect((await fetch(`${origin}/p/index.json`)).status, args.join(" ")).toBe(200);
    }
  });

  it("says in one line why it cannot serve", async () => {
    const dir = await echoDirectory();
    const failed = async (...args: string[]) => {
      const c = capture();
      const status = await run(["serve", ...args], c.io);
      return [status, c.err.join("").split("\n")[0]];
    };
    const taken = createServer();
    await new Promise<void>((done) => taken.listen(0, "127.0.0.1", done));
    onTestFinished(() => void taken.close());
    const { port } = taken.address() as AddressInfo;
    expect(await failed(dir, "--port", String(port))).toEqual([
      1,
      `cannot listen on 127.0.0.1:${port}: another program listens there (choose another --port)`,
    ]);
    expect(await failed(dir, "--port", "abc")).toEqual([
      2,
      "--port takes a number up to 65535, not abc",
    ]);
    // Node would take an empty host for every network.
    for (const at of ["8080", "[]:8080"])
      expect(await failed(dir, "--listen", at)).toEqual([
        2,
        `--listen takes <host>:<port>, not ${at}`,
      ]);
    const nowhere = join(dir, "nowhere");
    expect(await failed(nowhere)).toEqual([
      1,
      `${nowhere} is no playgrounds directory: it holds no index.json`,
    ]);
    await writeFile(join(dir, "headers.json"), "{");
    expect(await failed(dir)).toEqual([1, expect.stringMatching(/headers\.json: .*JSON/)]);
  });

  it("renders headers for a base and a host, with the options", async () => {
    const dir = await echoDirectory();
    const a = capture();
    expect(
      await run(["headers", dir, "--base", "/chat/paidia", "--host", "cloudflare"], a.io),
    ).toBe(0);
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
        "--host",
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
    expect(await run(["headers", dir, "--base", "/p/", "--json"], json.io)).toBe(0);
    expect(JSON.parse(json.out.join(""))).toContainEqual({
      path: "/p/frame/wasm/*",
      name: "Content-Security-Policy",
      value: expect.stringContaining("frame-ancestors 'self'"),
    });
    const c = capture();
    expect(await run(["headers", dir, "--base", "/p/", "--host", "iis"], c.io)).toBe(2);
    expect(await run(["headers", dir, "--base", "/p/"], capture().io)).toBe(2);
  });

  it("joins the rules into the site's own JSON file, and says what to do for a host with another", async () => {
    const dir = await echoDirectory();
    const file = join(await mkdtemp(join(tmpdir(), "cli-")), "firebase.json");
    const into = async (host: string, ...more: string[]) => {
      const c = capture();
      const code = await run(["headers", dir, "--base", "/p/", "--host", host, ...more], c.io);
      return { code, out: c.out.join("\n"), err: c.err.join("\n") };
    };
    const printed = await into("firebase");
    expect(printed.err).toMatch(
      /^For the playgrounds directory.*\n.*\n {2}Content-Security-Policy: /,
    );
    expect(await into("firebase", "--into", file)).toMatchObject({
      code: 0,
      out: expect.stringMatching(/written with the \d+ rules for \/p\//),
      err: expect.stringContaining('needs "public"'),
    });
    const text = await readFile(file, "utf8");
    expect(text.trimEnd()).toBe(printed.out);
    await chmod(file, 0o666); // which a umask would take from a new file
    expect((await into("firebase", "--into", file)).out).toMatch(/holds the \d+ rules .* already$/);
    await into("firebase", "--into", file, "--x-frame-options", "detach", "--embed-ancestors", "*");
    await into("firebase", "--into", file, "--frame-ancestors", "https://a.example");
    expect(await readFile(file, "utf8")).toBe(
      text.replaceAll("frame-ancestors 'self'", "frame-ancestors https://a.example"),
    );
    expect((await stat(file)).mode & 0o777).toBe(0o666);
    const refused = [
      ["netlify", />> <site>\/_headers/],
      ["nginx", />.*headers\/nginx\.conf/],
    ] as const;
    for (const [host, says] of refused) {
      const { code, err } = await into(host, "--into", file);
      expect([code, err]).toEqual([2, expect.stringMatching(says)]);
    }
  });

  it("leaves the isolating headers out with --threads off (D160)", async () => {
    const threaded = await echoPackage((source) => {
      for (const variant of source.workers[0]?.variants ?? []) variant.requires = ["threads"];
    });
    const dir = await echoDirectory({ packages: [threaded] });
    const printed = async (...flags: string[]) => {
      const c = capture();
      const args = ["headers", dir, "--base", "/p/", "--host", "nginx", ...flags];
      expect(await run(args, c.io)).toBe(0);
      return c.out.join("");
    };
    const isolating = /Document-Isolation-Policy|Cross-Origin-Embedder-Policy/;
    expect(await printed()).toMatch(isolating);
    expect(await printed("--threads", "off")).not.toMatch(isolating);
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
  });

  it("refuses options of headers that do not go together, and names the one that would do nothing", async () => {
    const refused = async (...args: string[]) => {
      const c = capture();
      expect(await run(["headers", ...args], c.io), args.join(" ")).toBe(2);
      return c.err.join("").split("\n")[0];
    };
    const cdn = "https://cdn.example/";
    // A directory's file is not a page's policy.
    for (const page of [
      ["--cdn", cdn],
      ["--connect", cdn],
      ["--network", "https://api.example"],
      ["--importmap", cdn],
      ["--styles"],
      ["--trusted-types"],
    ])
      expect(await refused("dir", "--base", "/p/", "--host", "nginx", ...page)).toContain(
        `${page[0]} is about a page's own policy`,
      );
    for (const directory of [
      ["--base", "/p/"],
      ["--host", "nginx"],
      ["--json"],
      ["--threads", "off"],
    ])
      expect(await refused("--cdn", cdn, ...directory)).toBe(`${directory[0]} needs a directory`);
    expect(await refused("--styles", "--trusted-types")).toBe("--styles needs --cdn");
    expect(await refused("--cdn", cdn, "--from", "x")).toBe("--from needs --importmap");
    expect(await refused("dir", "--base", "/p/", "--host", "nginx", "--json")).toContain(
      "--host or --json",
    );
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
    // One JSON value on standard output, and nothing else.
    const c = capture();
    expect(await run(["verify", root, "--base", "/paidia/", "--json"], c.io)).toBe(1);
    expect(JSON.parse(c.out.join("\n"))).toContainEqual(
      expect.objectContaining({ check: expect.stringMatching(/^frame wasm/), ok: false }),
    );
    // An option that would be read by nothing is refused.
    const alone = ["--origin", "https://example.org"];
    const twice = [...alone, "--remote", "wss://example.org/remote/", "--online", "https://x.test"];
    for (const options of [alone, twice])
      expect(await run(["verify", root, "--base", "/paidia/", ...options], b.io)).toBe(2);
  });

  it("builds a directory with the presets and the framework's version, and says the hash that pins it", async () => {
    const out = join(await mkdtemp(join(tmpdir(), "cli-out-")), "paidia");
    const from = await fakeElement();
    const site = async (...args: string[]) => {
      const c = capture();
      const parts = ["--frames", await fakeFrames(), "--element", from, await echoPackage()];
      expect(await run(["site", out, ...args, ...parts], c.io), c.err.join("")).toBe(0);
      return c;
    };
    const { out: said } = await site();
    const hash = createHash("sha256").update(await readFile(join(out, "index.json")));
    expect(said.join("\n")).toContain(` sha256-${hash.digest("base64")}"`);
    const version = capture();
    expect(await run(["--version"], version.io)).toBe(0);
    expect(JSON.parse(await readFile(join(out, "index.json"), "utf8")).version).toBe(
      version.out.join(""),
    );
    expect(await readFile(join(out, "licenses.txt"), "utf8")).toContain(
      `\nPaidia ${version.out.join("")}\n`,
    );
    const sheets = join(import.meta.dirname, "..", "themes", "css");
    expect(await readdir(join(out, "element", "themes"))).toEqual(await readdir(sheets));
    expect(await readFile(join(out, "fixed-names.txt"), "utf8")).toContain(
      "/element/themes/nord.css\n",
    );
  });

  it("verifies a playgrounds directory alone, with one line for its translations", async () => {
    const element = await fakeElement();
    const embedPage = join(element, "element", "define.js");
    const dir = await echoDirectory({ base: "/p/", element, embedPage, precompress: true });
    const verify = async (...args: string[]) => {
      const c = capture();
      return { status: await run(["verify", ...args], c.io), said: c.out.join("\n") };
    };
    const well = await verify(dir);
    expect(well).toMatchObject({ status: 0, said: expect.stringMatching(/checks passed$/) });
    expect(well.said.match(/^.*(?:messages|translation).*$/gm)).toEqual([
      expect.stringMatching(/^ok {3}messages: 27 translations, each sound$/),
    ]);
    // What no build wrote is a warning.
    await writeFile(join(dir, "blobs", "old.js"), "");
    expect(await verify(dir)).toMatchObject({
      status: 0,
      said: expect.stringMatching(/^warn files of no build: blobs\/old\.js: /m),
    });
    // At the top too, but for a repository's own.
    await mkdir(join(dir, ".git"));
    for (const path of ["x.js", ".git/HEAD"]) await writeFile(join(dir, path), "");
    expect((await verify(dir)).said).toMatch(/^warn files of no build: blobs\/old\.js, x\.js: /m);
    // A header file is `paidia headers`' to write again, and no fault.
    await writeFile(join(dir, "headers", "nginx.conf"), "");
    expect((await verify(dir)).status).toBe(0);
    // Any other file that is changed or gone is a failure with its name.
    const index = JSON.parse(await readFile(join(dir, "index.json"), "utf8"));
    const at = index.packages[0].path;
    const manifest = JSON.parse(await readFile(join(dir, at, "manifest.json"), "utf8")) as Manifest;
    const [file] = manifest.workers.flatMap((w) => w.variants.flatMap((v) => v.files));
    const blob = `blobs/${blobName(file?.hash ?? "", file?.path ?? "")}`;
    const files = [
      blob,
      `${blob}.br`,
      `${at}manifest.json`,
      `${at}${manifest.grammar.path}`,
      `${at}${manifest.examples[0]?.path}`,
      index.messages.de.path,
      "chunks/define-Ab_-01xY.js",
      "element/define.js",
      "element/themes/nord.css",
      "embed/page.js",
      "headers.json",
      "index.json",
    ];
    for (const path of files) {
      const was = await readFile(join(dir, path));
      for (const now of ["", undefined]) {
        await (now === undefined ? rm(join(dir, path)) : writeFile(join(dir, path), now));
        const { status, said } = await verify(dir);
        expect({ path, status }).toEqual({ path, status: 1 });
        expect(said).toMatch(new RegExp(`^FAIL .*${path.replaceAll(".", "\\.")}`, "m"));
      }
      await writeFile(join(dir, path), was);
    }
    await rm(join(dir, blob));
    expect((await verify(dir)).said).toContain(
      `FAIL files: missing: ${blob} (echo: ${file?.path})\n`,
    );
    await rm(join(dir, "element"), { recursive: true });
    expect((await verify(dir)).said).toMatch(
      /^FAIL files: missing: [^,]+, [^,]+, [^,]+ and \d+ more$/m,
    );
    await rm(join(dir, "files.json"));
    expect(await verify(dir)).toMatchObject({
      status: 1,
      said: expect.stringContaining("FAIL files: files.json"),
    });
    // A site without its base, and an option that is about one.
    expect(await verify(join(dir, "frame"))).toMatchObject({
      status: 1,
      said: expect.stringContaining("give its base"),
    });
    expect((await verify(dir, "--host", "none")).status).toBe(2);
  });

  it("checks exercises through a loopback remote, as check does", { timeout: 60_000 }, async () => {
    // The native template, its worker a plain process: `run` prints the saved code.
    const pkg = await mkdtemp(join(tmpdir(), "cli-native-"));
    await cp(join(import.meta.dirname, "..", "..", "templates", "native"), pkg, {
      recursive: true,
    });
    const print = JSON.stringify([
      process.execPath,
      "-e",
      'process.stdout.write(require("fs").readFileSync("main.lam", "utf8"))',
    ]);
    const entry: RemoteWorker = {
      command: [
        process.execPath,
        join(import.meta.dirname, "native-cli.ts"),
        "worker",
        "exec",
        "{engine}",
        "exec",
        "--file",
        "main.lam",
        "--check",
        "build",
        "--diagnostics",
        "build",
        "--step",
        `build=${print}`,
        "--step",
        `run=${print}`,
      ],
      closure: [],
    };
    const source = JSON.parse(await readFile(join(pkg, "source.json"), "utf8")) as ManifestSource;
    (source.workers[0] as ManifestSource["workers"][number]).remote = {
      build: await workerBuild(entry),
    };
    await assemble(pkg, source);
    const engines = await mkdtemp(join(tmpdir(), "cli-engines-"));
    await writeEngine(pkg, engines, {
      hosted: [process.execPath, join(import.meta.dirname, "cli.ts")],
      native: { exec: entry },
    });
    const cells = await mkdtemp(join(tmpdir(), "cli-cells-"));
    await cp(join(pkg, "examples", "identity.lam"), join(cells, "identity.lam"));
    const a = capture();
    expect(await run(["exercises", pkg, cells, "--engines", engines], a.io), a.out.join("\n")).toBe(
      0,
    );
    expect(a.out.join("\n")).toContain("ok   remote: cell identity.lam");
    // A worker that will not start: the check ends at once, and says what the worker said.
    const bad = { ...entry, command: entry.command.filter((a) => !a.startsWith("build=")) };
    bad.command.splice(bad.command.indexOf("--step"), 1);
    const { remote: _, ...worker } = source.workers[0] as ManifestSource["workers"][number];
    source.workers[0] = { ...worker, remote: {} };
    await assemble(pkg, source, { native: { exec: bad } });
    const wrong = await mkdtemp(join(tmpdir(), "cli-engines-"));
    await writeEngine(pkg, wrong, {
      hosted: [process.execPath, join(import.meta.dirname, "cli.ts")],
      native: { exec: bad },
    });
    const c = capture();
    expect(await run(["exercises", pkg, cells, "--engines", wrong], c.io)).toBe(1);
    expect(c.out.join("\n")).toMatch(/worker exec: the remote closed .*build/s);
    // Without a remote, nothing runs it.
    const b = capture();
    expect(await run(["exercises", pkg, cells], b.io)).toBe(1);
    expect(b.out.join("\n")).toContain("--engines <dir>");
  });
});
