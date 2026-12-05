/**
 * Built directories for the tests of this directory and of the serving and
 * verifying code beside it: the conformance kit's echo package, assembled,
 * and frame documents that are only text.
 */
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { documentFor, policies, renderPolicy } from "../frame/build.ts";
import { assemble, type ManifestSource } from "./assemble.ts";
import { assembleSite, type SiteOptions } from "./site.ts";

const sha256 = (text: string, encoding: "base64" | "hex") =>
  createHash("sha256").update(text).digest(encoding);

/**
 * A frames directory as `packages/frame/build.ts` writes it, with placeholder scripts: each
 * document named by its content and pinning its script by hash, as the real ones.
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
    const html = documentFor(policy === "render" ? render : worker, c.meta);
    const path = `frame/${policy}/${sha256(html, "hex").slice(0, 12)}.html`;
    await mkdir(join(dir, "frame", policy), { recursive: true });
    await writeFile(join(dir, path), html);
    entries[policy] = { path, ...c };
  }
  await writeFile(join(dir, "frames.json"), JSON.stringify(entries));
  return dir;
}

/** The echo package, assembled in a new directory, with its source spec. */
export async function echoPackage(
  change: (source: ManifestSource) => void = () => {},
): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "echo-"));
  await cp(join(import.meta.dirname, "..", "conformance", "fixtures", "echo"), dir, {
    recursive: true,
  });
  const source = JSON.parse(await readFile(join(dir, "source.json"), "utf8")) as ManifestSource;
  change(source);
  await assemble(dir, source);
  return dir;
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
