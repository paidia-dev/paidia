import { cp, mkdir, mkdtemp, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { assemble, type ManifestSource } from "./assemble.ts";
import { writeLanguageNpm } from "./npm-language.ts";
import { assembleSite, copyFrames } from "./site.ts";

const echo = join(import.meta.dirname, "../conformance/fixtures/echo");
const KINDS = ["wasm", "eval", "plain", "render"] as const;
const META = "default-src 'none'; script-src 'sha256-x'";

/** A frame build's output with four tiny documents: `frames.json` and `frame/<kind>/<hash>.html`. */
async function fakeFrames() {
  const dir = await mkdtemp(join(tmpdir(), "frames-"));
  const listed: Record<string, { path: string; meta: string; header: string }> = {};
  for (const kind of KINDS) {
    const path = `frame/${kind}/0123456789ab.html`;
    await mkdir(join(dir, "frame", kind), { recursive: true });
    await writeFile(
      join(dir, path),
      `<!doctype html><meta http-equiv="Content-Security-Policy" content="${META}"><title>${kind}</title>`,
    );
    listed[kind] = { path, meta: META, header: `${META}; sandbox allow-scripts` };
  }
  await writeFile(join(dir, "frames.json"), JSON.stringify(listed));
  return dir;
}

async function builtEcho() {
  const dir = await mkdtemp(join(tmpdir(), "echo-"));
  await cp(echo, dir, { recursive: true });
  const source = JSON.parse(await readFile(join(dir, "source.json"), "utf8")) as ManifestSource;
  await assemble(dir, source);
  return dir;
}

describe("a language as an npm package", () => {
  it("is a package.json and a one-package built directory whose index pins the manifest", async () => {
    const out = await mkdtemp(join(tmpdir(), "npm-lang-"));
    await writeLanguageNpm({ out, packageDir: await builtEcho(), frames: await fakeFrames() });
    const pkg = JSON.parse(await readFile(join(out, "package.json"), "utf8")) as {
      name: string;
      version: string;
      license: string;
    };
    expect(pkg.name).toBe("@paidia/lang-echo");
    expect(pkg.license).toBe("0BSD");
    const index = JSON.parse(await readFile(join(out, "cdn", "index.json"), "utf8")) as {
      packages: { id: string; path: string; hash?: string }[];
      frames: Record<string, string>;
    };
    expect(index.packages.map((p) => p.id)).toEqual(["echo"]);
    const entry = index.packages[0];
    expect(entry?.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(entry?.path).toContain(entry?.hash?.slice(0, 12));
    expect(index.frames["wasm"]).toBe("frame/wasm/0123456789ab.html");
    await expect(stat(join(out, "cdn", "headers.json"))).rejects.toThrow();
    expect((await readdir(join(out, "cdn", "blobs"))).length).toBeGreaterThan(0);
  });
});

describe("a site from npm language packages", () => {
  it("takes the package's cdn/ beside a built directory, with the frames of a framework's cdn/", async () => {
    const framesBuild = await fakeFrames();
    const language = await mkdtemp(join(tmpdir(), "npm-lang-"));
    await writeLanguageNpm({ out: language, packageDir: await builtEcho(), frames: framesBuild });
    // The framework's npm package keeps the documents as `cdn/frames/<kind>/<hash>.html`.
    const cdn = await mkdtemp(join(tmpdir(), "cdn-"));
    await cp(join(framesBuild, "frame"), join(cdn, "frames"), { recursive: true });
    expect(Object.keys(await copyFrames(cdn, await mkdtemp(join(tmpdir(), "o-"))))).toEqual([
      ...KINDS,
    ]);

    const out = await mkdtemp(join(tmpdir(), "site-"));
    await assembleSite({ out, frames: cdn, packages: [language] });
    const index = JSON.parse(await readFile(join(out, "index.json"), "utf8")) as {
      packages: { id: string; path: string }[];
    };
    expect(index.packages.map((p) => p.id)).toEqual(["echo"]);
    await stat(join(out, index.packages[0]?.path ?? "", "manifest.json"));
    expect((await readdir(join(out, "blobs"))).length).toBeGreaterThan(0);
    const headers = JSON.parse(await readFile(join(out, "headers.json"), "utf8")) as {
      rules: { pattern: string; set: Record<string, string> }[];
    };
    expect(
      headers.rules.find((r) => r.pattern === "frame/wasm/*")?.set["Content-Security-Policy"],
    ).toBe(`${META}; sandbox allow-scripts`);

    // A prebuilt index that names the package otherwise than its manifest is not merged.
    const path = join(language, "cdn", "index.json");
    const built = JSON.parse(await readFile(path, "utf8")) as { packages: { aliases: string[] }[] };
    for (const entry of built.packages) entry.aliases = ["other"];
    await writeFile(path, JSON.stringify(built));
    await expect(
      assembleSite({
        out: await mkdtemp(join(tmpdir(), "site-")),
        frames: cdn,
        packages: [language],
      }),
    ).rejects.toThrow(/the index's aliases are \["other"\], its manifest's \[\]/);
  });
});
