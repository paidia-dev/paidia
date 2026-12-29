/**
 * Built directories for the tests of this directory and of the serving and
 * verifying code beside it: the conformance kit's echo package, assembled,
 * and frame documents that are only text; and header rules with the headers a
 * host sends for them.
 */
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { documentFor, NESTED_FRAME, policies, renderPolicy } from "../frame/build.ts";
import { FRAME_HEADERS } from "../sandbox/frame/policy.ts";
import type { Rule } from "../headers/index.ts";
import type { ChunkTable } from "../element/chunks.ts";
import { NOTICES, OWN_LICENCES } from "../element/notices.ts";
import { assemble, type ManifestSource } from "./assemble.ts";
import { writeEngine } from "./engines.ts";
import { assembleSite, type SiteOptions } from "./site.ts";

const sha256 = (text: string, encoding: "base64" | "hex") =>
  createHash("sha256").update(text).digest(encoding);

/**
 * A frames directory as `packages/frame/build.ts` writes it, with placeholder scripts: each
 * document named by its content and headers and pinning its script by hash, as the real ones.
 */
export async function fakeFrames(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "frames-"));
  const worker = "/* the frame */";
  const render = "/* the renderer frame */";
  const csp = {
    ...policies(sha256(worker, "base64")),
    render: renderPolicy(sha256(render, "base64")),
  };
  const entries: Record<string, { path: string; meta: string; header: string }> = {};
  for (const [policy, c] of Object.entries(csp)) {
    const html =
      policy === "render" ? documentFor(render, c.meta, NESTED_FRAME) : documentFor(worker, c.meta);
    const path = `frame/${policy}/${sha256(html + FRAME_HEADERS, "hex").slice(0, 12)}.html`;
    await mkdir(join(dir, "frame", policy), { recursive: true });
    await writeFile(join(dir, path), html);
    entries[policy] = { path, ...c };
  }
  await writeFile(join(dir, "frames.json"), JSON.stringify(entries));
  return dir;
}

/** The echo package, assembled in a new directory: its source spec after `change`, its worker after `server`. */
export async function echoPackage(
  change: (source: ManifestSource) => void = () => {},
  server?: (text: string) => string,
): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "echo-"));
  await cp(join(import.meta.dirname, "..", "conformance", "fixtures", "echo"), dir, {
    recursive: true,
  });
  const source = JSON.parse(await readFile(join(dir, "source.json"), "utf8")) as ManifestSource;
  change(source);
  // Before `assemble`, which records the worker's hash.
  if (server) {
    const file = join(dir, "server.js");
    await writeFile(file, server(await readFile(file, "utf8")));
  }
  await assemble(dir, source);
  return dir;
}

/** An engines directory of the package in `dir`, its worker hosted; the directory's path. */
export async function echoEngines(dir: string): Promise<string> {
  const engines = await mkdtemp(join(tmpdir(), "engines-"));
  const cli = join(import.meta.dirname, "cli.ts");
  await writeEngine(dir, engines, { hosted: [process.execPath, cli] });
  return engines;
}

/** The elements as `packages/element/build.ts` writes them, two scripts of text, with the licence texts beside. */
export async function fakeElement(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "elements-"));
  for (const file of ["element/define.js", "chunks/define-Ab_-01xY.js"]) {
    await mkdir(join(dir, dirname(file)));
    await writeFile(join(dir, file), "export function configure() {}\n".repeat(20));
  }
  for (const file of [...OWN_LICENCES, NOTICES]) await writeFile(join(dir, file), `${file}\n`);
  return dir;
}

/**
 * The framework's `cdn/` as `paidia pack` takes it: elements of text, the frame documents, and in place of a
 * pack's code a script that leaves what `start()` was given in `globalThis.started`, and gives back what
 * `settingsOf()` was given. The text of `modules` is that
 * of the files of `mapped/`.
 */
export async function fakeCdn(modules: Record<string, string> = {}): Promise<string> {
  const [cdn, frames] = [await fakeElement(), await fakeFrames()];
  const listed = JSON.parse(await readFile(join(frames, "frames.json"), "utf8")) as Record<
    string,
    { path: string }
  >;
  const table: ChunkTable = { prefix: "@paidia/core/cdn/mapped/", chunks: {}, frames: {} };
  await mkdir(join(cdn, "mapped"));
  for (const [kind, { path }] of Object.entries(listed)) {
    const to = path.replace(/^frame/, "frames");
    await cp(join(frames, path), join(cdn, to));
    table.frames = { ...table.frames, [kind]: { path: `../${to}`, hash: "" } };
  }
  for (const [name, text] of Object.entries({ "loader.js": "", "index.js": "", ...modules })) {
    await writeFile(join(cdn, "mapped", name), text);
    table.chunks = { ...table.chunks, [name]: { hash: "", imports: [] } };
  }
  await writeFile(join(cdn, "mapped", "chunks.json"), JSON.stringify(table));
  for (const sheet of ["static.css", "playground.css"])
    await writeFile(join(cdn, "element", sheet), `.${sheet} > a::after { content: "é" }\n`);
  await writeFile(
    join(cdn, "pack.js"),
    "var paidiaPack={start(pack){globalThis.started=pack},settingsOf:(languages)=>languages};\n",
  );
  return cdn;
}

/** A playgrounds directory of the echo package; the directory's path. */
export async function echoDirectory(options: Partial<SiteOptions> = {}): Promise<string> {
  const out = await mkdtemp(join(tmpdir(), "directory-"));
  await assembleSite({
    out,
    frames: await fakeFrames(),
    packages: [await echoPackage()],
    ...options,
  });
  return out;
}

/**
 * Header rules as a host reads them, and the headers it sends at some paths under the base `/`
 * with no header of the site's own: a placeholder, a splat in the middle, and a colon before a
 * digit, which is itself; each rule has one splat at most, as Cloudflare requires. The rules
 * are relative, as `rulesFor` takes them: a site's `_headers` may hold them, `headers.json` may
 * not (`validateHeadersData`). The matcher's test holds every row; the verifier's
 * test holds rows through its own code, so a second matcher cannot come back unseen.
 */
export const HOST_READING: {
  rules: Rule[];
  rows: { path: string; headers: Record<string, string> }[];
} = {
  rules: [
    {
      pattern: "docs/:lang/*",
      detach: ["Content-Security-Policy"],
      set: { "Content-Security-Policy": "default-src 'none'" },
    },
    { pattern: "docs/*/print", detach: [], set: { "X-Robots-Tag": "noindex" } },
    {
      pattern: "times/*:00",
      detach: ["Content-Security-Policy"],
      set: { "Content-Security-Policy": "default-src 'none'" },
    },
  ],
  rows: [
    { path: "/docs/en/guide", headers: { "Content-Security-Policy": "default-src 'none'" } },
    {
      path: "/docs/en/v2/print",
      headers: { "Content-Security-Policy": "default-src 'none'", "X-Robots-Tag": "noindex" },
    },
    { path: "/docs/guide", headers: {} },
    { path: "/docs/print", headers: {} },
    { path: "/times/12:00", headers: { "Content-Security-Policy": "default-src 'none'" } },
    { path: "/times/noon", headers: {} },
  ],
};

/**
 * The test package that checks in steps (`tests/packages/steps`, D95), assembled in a new
 * directory: its worker after `server`.
 */
export async function stepsPackage(server?: (text: string) => string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "steps-"));
  await cp(join(import.meta.dirname, "..", "..", "tests", "packages", "steps"), dir, {
    recursive: true,
  });
  const source = JSON.parse(await readFile(join(dir, "source.json"), "utf8")) as ManifestSource;
  if (server) {
    const file = join(dir, "worker.js");
    await writeFile(file, server(await readFile(file, "utf8")));
  }
  await assemble(dir, source);
  return dir;
}
