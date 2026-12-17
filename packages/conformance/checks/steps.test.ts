/**
 * The kit's stepping section (docs/plan.md D95) on the steps test package: it passes as written,
 * and fails a worker that steps past the document, says what it checks in a wrong shape, or names
 * a feature the manifest does not declare.
 */
import { cp, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { assemble, type ManifestSource } from "../../build/assemble.ts";
import { checkPackage, report } from "../kit.ts";

const prover = join(import.meta.dirname, "..", "..", "..", "tests", "packages", "steps");

/** A copy of the steps package, its worker and manifest changed by `edit`, assembled. */
async function steps(edit: (worker: string, source: ManifestSource) => string = (w) => w) {
  const dir = await mkdtemp(join(tmpdir(), "kit-steps-"));
  await cp(prover, dir, { recursive: true });
  const source = JSON.parse(await readFile(join(dir, "source.json"), "utf8")) as ManifestSource;
  await writeFile(
    join(dir, "worker.js"),
    edit(await readFile(join(dir, "worker.js"), "utf8"), source),
  );
  await assemble(dir, source);
  return dir;
}

const checks = async (dir: string) =>
  (await checkPackage(dir, { patienceMs: 5000 })).filter((f) => f.check.includes(": steps: "));

describe.concurrent("the kit's stepping section", () => {
  it("passes the steps package: features, step, checking, inspect and the lines in view", async () => {
    const findings = await checks(await steps());
    expect(report(findings)).not.toContain("FAIL");
    expect(findings.map((f) => f.check.replace(/^.*: steps: /, ""))).toEqual([
      "features",
      "step",
      "checking",
      "inspect",
      "viewRange",
    ]);
  });

  it("fails a step past the document, and checking ranges in a wrong shape", async () => {
    const dir = await steps((w) =>
      w
        .replace(
          "result: { position: positionOf(text, to) }",
          "result: { position: { line: 99, character: 0 } }",
        )
        .replace("ranges: ranges }", "ranges: 'all' }"),
    );
    const failed = (await checks(dir))
      .filter((f) => !f.ok)
      .map((f) => f.check.replace(/^.*: steps: /, ""));
    expect(failed).toEqual(["step", "checking"]);
  });

  it("fails a worker that names a feature no variant declares", async () => {
    const dir = await steps((w, source) => {
      const variant = source.workers[0]?.variants[0] as { features?: string[] };
      variant.features = ["checking"];
      return w;
    });
    const features = (await checks(dir)).find((f) => f.check.endsWith("steps: features"));
    expect(features).toMatchObject({ ok: false });
    expect(features?.message).toMatch(/names inspect/);
  });
});
