import { cp, mkdtemp, readFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { remoteSpecSchema, sha256Hex, validate, workerBuild } from "../protocol/index.ts";
import { assemble, type ManifestSource } from "./assemble.ts";
import { writeEngine } from "./engines.ts";

const echo = join(import.meta.dirname, "../conformance/fixtures/echo");

async function assembled(edit: (source: ManifestSource) => void = () => {}): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "engines-"));
  await cp(echo, dir, { recursive: true });
  const source = JSON.parse(await readFile(join(dir, "source.json"), "utf8")) as ManifestSource;
  edit(source);
  await assemble(dir, source);
  return dir;
}

describe("writeEngine", () => {
  it("writes <id>.<sha256 of manifest.json>/ with the package and a remote.json that runs `worker world`", async () => {
    const dir = await assembled();
    const out = await mkdtemp(join(tmpdir(), "engines-out-"));
    const made = await writeEngine(dir, out, { hosted: ["/bin/node", "/x/cli.ts"] });
    expect(made.build).toBe(await sha256Hex(await readFile(join(dir, "manifest.json"))));
    expect(made.dir).toBe(join(out, `echo.${made.build}`));
    const spec = validate(
      remoteSpecSchema,
      JSON.parse(await readFile(join(made.dir, "remote.json"), "utf8")),
    );
    expect(spec.ok && spec.value).toMatchObject({
      remote: 1,
      id: "echo",
      build: made.build,
      workers: {
        server: { command: ["/bin/node", "/x/cli.ts", "worker", "world", "{engine}", "server"] },
      },
    });
    expect((await stat(join(made.dir, "server.js"))).isFile()).toBe(true);
  });

  it("refuses a worker that declares remote and has no entry", async () => {
    const dir = await assembled((source) => {
      (source.workers[0] as ManifestSource["workers"][number]).remote = { build: "a".repeat(64) };
    });
    await expect(
      writeEngine(dir, await mkdtemp(join(tmpdir(), "engines-out-")), { hosted: ["n"] }),
    ).rejects.toThrow(/needs an entry/);
  });

  it("writes the entry of a worker that declares remote, the hash the manifest lists coming from it", async () => {
    const dir = await mkdtemp(join(tmpdir(), "engines-"));
    await cp(echo, dir, { recursive: true });
    const source = JSON.parse(await readFile(join(dir, "source.json"), "utf8")) as ManifestSource;
    const entry = {
      command: ["/bin/run", "{engine}"],
      closure: ["/nix/store/00000000000000000000000000000000-x"],
      limits: { memoryMiB: 256, pids: 512 },
    };
    // No build in the source: it holds no store path (D74), the entry's hash comes from the builder.
    (source.workers[0] as ManifestSource["workers"][number]).remote = { startMs: 5000 };
    const manifest = await assemble(dir, source, { native: { server: entry } });
    expect(manifest.workers[0]?.remote).toEqual({ build: await workerBuild(entry), startMs: 5000 });
    const out = await mkdtemp(join(tmpdir(), "engines-out-"));
    const made = await writeEngine(dir, out, { hosted: ["n"], native: { server: entry } });
    const spec = JSON.parse(await readFile(join(made.dir, "remote.json"), "utf8"));
    expect(spec.workers.server).toEqual(entry);
    // Without the entry the builder cannot say what the worker runs by.
    await expect(assemble(dir, source)).rejects.toThrow(/no native entry/);
    // Fewer tasks than a jail starts with is no count a remote could give.
    const few = { ...entry, limits: { pids: 4 } };
    await assemble(dir, source, { native: { server: few } });
    await expect(writeEngine(dir, out, { hosted: ["n"], native: { server: few } })).rejects.toThrow(
      "workers.server.limits.pids: less than 8",
    );
  });
});
