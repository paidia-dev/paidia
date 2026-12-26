import {
  cp,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  type NativeEntry,
  remoteSpecSchema,
  sha256Hex,
  validate,
  workerBuild,
} from "../protocol/index.ts";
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

  /** The echo package with `links`, each a path in it and what it leads to; `$` is a directory beside it. */
  async function linked(links: Record<string, string>) {
    const dir = await assembled();
    const beside = await mkdtemp(join(tmpdir(), "engines-beside-"));
    await writeFile(join(beside, "key"), "a secret");
    await mkdir(join(dir, "sub"));
    for (const [path, to] of Object.entries(links))
      await symlink(to.replace("$", beside), join(dir, path));
    return { dir, beside, out: await mkdtemp(join(tmpdir(), "engines-out-")) };
  }

  it.each([
    ["a file", { "notes.txt": "$/key" }, "notes.txt", "/key"],
    ["a directory", { "sub/all": "$" }, "sub/all", ""],
    // The first link stays in the package, and what it leads to does not.
    ["a link that leads out", { "a.txt": "sub/b.txt", "sub/b.txt": "$/key" }, "a.txt", "/key"],
  ])(
    "refuses a package with a link that leads out of it, to %s (D243)",
    async (_, links, link, to) => {
      const { dir, beside, out } = await linked(links);
      await expect(writeEngine(dir, out, { hosted: ["n"] })).rejects.toThrow(
        `${join(dir, link)} is a link that leads out of the package, to ${await realpath(beside)}${to}`,
      );
      expect(await readdir(out)).toEqual([]);
    },
  );

  it("refuses a way into the Nix store that leads through another place, and the store itself (D243)", async () => {
    const node = await realpath(process.execPath);
    if (!node.startsWith("/nix/store/")) return;
    // As on NixOS, where much of /etc is links into the store.
    const { dir, beside, out } = await linked({ "notes.txt": "$/hosts" });
    await symlink(node, join(beside, "hosts"));
    const engine = () => writeEngine(dir, out, { hosted: ["n"] });
    await expect(engine()).rejects.toThrow(
      `${join(dir, "notes.txt")} is a link that leads out of the package, to ${await realpath(beside)}/hosts:`,
    );
    for (const whole of ["/nix/store", "/nix/store/.links", `${dirname(dirname(node))}/..`]) {
      if (!(await stat(whole).catch(() => undefined))) continue;
      await rm(join(dir, "notes.txt"));
      await symlink(whole, join(dir, "notes.txt"));
      await expect(engine()).rejects.toThrow(
        "is a link that leads out of the package, to /nix/store",
      );
    }
    expect(await readdir(out)).toEqual([]);
  });

  it("refuses a package whose links make far more of it than it holds (D243)", async () => {
    const { dir, out } = await linked({});
    for (let i = 0; i < 40; i++) await mkdir(join(dir, `d${i}`));
    for (let i = 0; i < 39; i++)
      for (const name of ["a", "b"]) await symlink(`../d${i + 1}`, join(dir, `d${i}`, name));
    await expect(writeEngine(dir, out, { hosted: ["n"] })).rejects.toThrow(
      "links make far more of it",
    );
    expect(await readdir(out)).toEqual([]);
  });

  it("says which link of a package has no end, or nothing at it", async () => {
    for (const [to, why] of [
      ["..", "which holds the link itself"],
      ["nothing", "where nothing is"],
      // Through a file, which is no directory.
      ["../manifest.json/../..", "where nothing is"],
    ] as const) {
      const { dir, out } = await linked({ "sub/link": to });
      await expect(writeEngine(dir, out, { hosted: ["n"] })).rejects.toThrow(why);
    }
  });

  it("copies what a link inside the package leads to, and one into the Nix store", async () => {
    const node = await realpath(process.execPath);
    const stored = node.startsWith("/nix/store/");
    const { dir, out } = await linked({
      "sub/server.js": "../server.js",
      again: "sub",
      ...(stored ? { node } : {}),
    });
    // The package itself may be reached by a link.
    const named = join(out, "named");
    await symlink(dir, named);
    const made = await writeEngine(named, join(out, "engines"), { hosted: ["n"] });
    const text = await readFile(join(dir, "server.js"), "utf8");
    expect(await readFile(join(made.dir, "again/server.js"), "utf8")).toBe(text);
    if (stored) expect((await stat(join(made.dir, "node"))).size).toBe((await stat(node)).size);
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
    await expect(assemble(dir, source, { native: { server: few } })).rejects.toThrow(
      'the native entry "server": limits.pids: less than 8',
    );
  });

  it("reads the entries by one rule in both: the closure may be left out, and a wrong one is named", async () => {
    const dir = await mkdtemp(join(tmpdir(), "engines-"));
    await cp(echo, dir, { recursive: true });
    const source = JSON.parse(await readFile(join(dir, "source.json"), "utf8")) as ManifestSource;
    (source.workers[0] as ManifestSource["workers"][number]).remote = {};
    const entry = { command: ["/bin/run"] };
    await assemble(dir, source, { native: { server: entry } });
    const engine = (native: object) =>
      mkdtemp(join(tmpdir(), "engines-out-")).then((out) =>
        writeEngine(dir, out, { hosted: ["n"], native: native as Record<string, NativeEntry> }),
      );
    const made = await engine({ server: entry });
    const spec = JSON.parse(await readFile(join(made.dir, "remote.json"), "utf8"));
    expect(spec.workers.server).toEqual({ ...entry, closure: [] });
    for (const [wrong, said] of [
      [{ server: { comand: ["/bin/run"] } }, /"server": unknown: comand\n.*"server": command:/],
      [{ server: entry, sever: entry }, /"sever" is of no worker .*: server\)/],
      [[entry], /no object of entries/],
    ] as const) {
      const native = wrong as unknown as Record<string, NativeEntry>;
      await expect(assemble(dir, source, { native })).rejects.toThrow(said);
      await expect(engine(wrong)).rejects.toThrow(said);
    }
    (source.workers[0] as ManifestSource["workers"][number]).id = "constructor";
    await expect(assemble(dir, source, { native: {} })).rejects.toThrow(
      "worker constructor declares remote without a build and has no native entry",
    );
  });
});
