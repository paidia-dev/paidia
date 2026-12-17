import { cp, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { workerBuild } from "../protocol/index.ts";
import { assemble, type ManifestSource } from "./assemble.ts";

const echo = join(import.meta.dirname, "../conformance/fixtures/echo");
const entry = { command: ["/bin/worker"], closure: [] };

type Spec = { build?: string; workers: Record<string, unknown> };

/** The echo package with its worker declared `remote`, and a `remote.json` that `edit` may change. */
async function withRemote(edit: (spec: Spec) => void = () => {}, build?: string) {
  const dir = await mkdtemp(join(tmpdir(), "assemble-"));
  await cp(echo, dir, { recursive: true });
  const source = JSON.parse(await readFile(join(dir, "source.json"), "utf8")) as ManifestSource;
  const worker = source.workers[0] as ManifestSource["workers"][number];
  worker.remote = { build: await workerBuild(entry) };
  const spec: Spec = { workers: { [worker.id]: entry } };
  if (build) spec.build = build;
  edit(spec);
  await writeFile(join(dir, "remote.json"), JSON.stringify(spec));
  return { dir, source };
}

describe("assemble's check of remote.json (D71)", () => {
  it("accepts entries that hash to what the manifest lists", async () => {
    const { dir, source } = await withRemote();
    await expect(assemble(dir, source)).resolves.toBeDefined();
  });

  it("refuses an entry that differs, or is missing", async () => {
    const changed = await withRemote((spec) => {
      spec.workers["server"] = {
        ...entry,
        closure: ["/nix/store/00000000000000000000000000000000-extra"],
      };
    });
    await expect(assemble(changed.dir, changed.source)).rejects.toThrow(/remote.build differs/);
    const missing = await withRemote((spec) => {
      spec.workers = {};
    });
    await expect(assemble(missing.dir, missing.source)).rejects.toThrow(/worker server/);
  });

  it("refuses a build that is not the manifest's", async () => {
    const { dir, source } = await withRemote(() => {}, "a".repeat(64));
    await expect(assemble(dir, source)).rejects.toThrow(/not the sha256 of manifest.json/);
  });

  it("needs no remote.json for a package without a declared remote", async () => {
    const dir = await mkdtemp(join(tmpdir(), "assemble-"));
    await cp(echo, dir, { recursive: true });
    const source = JSON.parse(await readFile(join(dir, "source.json"), "utf8")) as ManifestSource;
    await expect(assemble(dir, source)).resolves.toBeDefined();
  });
});
