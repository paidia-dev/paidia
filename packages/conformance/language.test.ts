import { cp, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, expectTypeOf, it } from "vitest";
import { assemble, type ManifestSource } from "../build/assemble.ts";
import { writeEngine } from "../build/engines.ts";
import { startEngines } from "./engines.ts";
import type { HostFeature } from "../protocol/index.ts";
import {
  checkPackage,
  hoverText,
  printedText,
  type RemoteOptions,
  RpcError,
  type StartOptions,
  startPackage,
} from "./index.ts";

/** A copy of the package sources in `from`, assembled as a build does, after `change`. */
async function built(
  from: string,
  change: (source: ManifestSource) => ManifestSource = (source) => source,
): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "language-"));
  await cp(from, dir, { recursive: true });
  const source = JSON.parse(await readFile(join(dir, "source.json"), "utf8")) as ManifestSource;
  await assemble(dir, change(source));
  return dir;
}

const echo = () => built(join(import.meta.dirname, "fixtures", "echo"));

describe.concurrent("a language's own checks, through @paidia/core/conformance", () => {
  it("runs, asks and waits as a page does, and checks the package", async () => {
    const dir = await echo();
    const pkg = await startPackage(dir);
    try {
      expect(pkg.manifest.id).toBe("echo");
      expect(pkg.variant).toBe(0);
      expect(pkg.initialized.capabilities).toHaveProperty("experimental.playground.version", 1);

      // The streamed greeting, then the answer's echo, printed as the host shows them.
      const uri = pkg.open("world");
      const run = await pkg.produce({ output: "run", textDocument: { uri }, trigger: "run" });
      expect(run.status).toBe("ok");
      expect(printedText(run.items)).toBe("hello, world");

      // The same URI opened again takes the new text, and its diagnostics are the new ones,
      // kept until the next open; a document with none waits until its limit.
      const heard: unknown[] = [];
      const stop = pkg.onNotification("textDocument/publishDiagnostics", (p) => heard.push(p));
      pkg.open("fine\n!wrong", { uri });
      const found = await pkg.diagnostics(uri);
      expect(found.map((d) => d.message)).toEqual(["a bang"]);
      expect(await pkg.diagnostics(uri)).toEqual(found);
      expect(heard).toHaveLength(1);
      stop();
      await expect(
        pkg.diagnostics("playground:///check/none", { timeoutMs: 50 }),
      ).rejects.toMatchObject({
        name: "PlaygroundError",
        code: "timeout",
        message: "no diagnostics for playground:///check/none within 50 ms",
        ms: 50,
      });
      const hover = (await pkg.request("textDocument/hover", {
        textDocument: { uri },
        position: { line: 0, character: 1 },
      })) as { contents: unknown };
      expect(hoverText(hover.contents)).toContain("characters");

      // A document closed and opened again is open as the engine records it: the restart below
      // tells the worker its text.
      pkg.notify("textDocument/didClose", { textDocument: { uri } });
      pkg.open("again", { uri });

      // The worker refuses what it does not serve; a run past its limit is the page's timeout,
      // and the restarted worker runs again.
      await expect(
        pkg.action({ output: "rich", textDocument: { uri }, item: "shout", action: "apply" }),
      ).rejects.toBeInstanceOf(RpcError);
      const hang = pkg.open("hang");
      await expect(
        pkg.produce(
          { output: "session", textDocument: { uri: hang }, trigger: "run" },
          { timeoutMs: 300 },
        ),
      ).rejects.toMatchObject({
        name: "PlaygroundError",
        code: "timeout",
        output: "session",
        ms: 300,
      });
      const again = await pkg.produce({ output: "run", textDocument: { uri }, trigger: "run" });
      expect(printedText(again.items)).toBe("hello, again");

      // Closing stops what waits.
      const waits = expect(pkg.diagnostics("playground:///check/never")).rejects.toMatchObject({
        code: "cancelled",
      });
      await pkg.close();
      await waits;
    } finally {
      await pkg.close();
    }
    await expect(pkg.request("textDocument/hover", {})).rejects.toThrow();
    const findings = await checkPackage(dir, { patienceMs: 5000 });
    expect(findings.filter((f) => !f.ok)).toEqual([]);
  });

  it("starts the variant asked for, whatever this Node.js lacks, and refuses one it lacks", async () => {
    const degrade = join(import.meta.dirname, "..", "..", "tests", "packages", "degrade");
    const dir = await built(degrade);
    // The fallback first: its probes (none) are a subset of the other's, which still runs.
    const swapped = await built(degrade, (source) => ({
      ...source,
      workers: source.workers.map((w) => ({ ...w, variants: [...w.variants].reverse() })),
    }));
    for (const [from, variant] of [
      [dir, 0],
      [dir, 1],
      [swapped, 1],
    ] as const) {
      const pkg = await startPackage(from, { variant });
      expect(pkg.variant).toBe(variant);
      const uri = pkg.open("typed");
      const run = await pkg.produce({ output: "run", textDocument: { uri }, trigger: "run" });
      expect(printedText(run.items)).toContain("typed");
      await pkg.close();
    }
    await expect(startPackage(dir, { variant: 2 })).rejects.toThrow(
      new TypeError("startPackage: variant must be an integer from 0 to 1, the package's variants"),
    );
  });

  it("refuses a directory that is not a package's, and options outside their schema", async () => {
    await expect(startPackage(1 as unknown as string)).rejects.toThrow(
      new TypeError("startPackage: dir must be the path of a built package's directory"),
    );
    await expect(startPackage(".", { variant: -1 })).rejects.toThrow(/^startPackage: options: /);
    const dir = await mkdtemp(join(tmpdir(), "language-"));
    await writeFile(join(dir, "manifest.json"), JSON.stringify({ id: "x" }));
    await expect(startPackage(dir)).rejects.toThrow(/manifest\.json: /);
  });

  it("runs every worker through a remote, as paidia check --engines does", async () => {
    const dir = await echo();
    const engines = await mkdtemp(join(tmpdir(), "language-engines-"));
    const cli = join(import.meta.dirname, "..", "build", "cli.ts");
    await writeEngine(dir, engines, { hosted: [process.execPath, cli] });
    const started = await startEngines(engines);
    const { remote } = started;
    try {
      const pkg = await startPackage(dir, { remote });
      try {
        expect(pkg.initialized).toHaveProperty("serverInfo.name", "echo");
        const uri = pkg.open("world");
        const run = await pkg.produce({ output: "run", textDocument: { uri }, trigger: "run" });
        expect(printedText(run.items)).toBe("hello, world");
      } finally {
        await pkg.close();
      }
      // The remote refuses a build it lacks: the start fails with its reason, and runs nothing here.
      const other = await built(join(import.meta.dirname, "fixtures", "echo"), (source) => ({
        ...source,
        version: "2.0.0",
      }));
      await expect(startPackage(other, { remote })).rejects.toMatchObject({
        code: "remote-refused",
      });
      await expect(startPackage(dir, { remote, variant: 0 })).rejects.toThrow(
        /^startPackage: options: variant chooses/,
      );
    } finally {
      await started.close();
    }
  });
});

describe("startPackage's options", () => {
  it("name a remote as the kit does, and the host features a page serves", () => {
    expectTypeOf<StartOptions["remote"]>().toEqualTypeOf<RemoteOptions | undefined>();
    expectTypeOf<StartOptions>().not.toHaveProperty("engines");
    // Each host feature of the protocol, and no other.
    expectTypeOf<keyof NonNullable<StartOptions["features"]>>().toEqualTypeOf<HostFeature>();
    expectTypeOf<NonNullable<StartOptions["features"]>["input"]>().toEqualTypeOf<
      readonly string[] | undefined
    >();
  });
});
