/**
 * The kit's stepping section (docs/plan.md D95) on the steps test package: it passes as written,
 * and fails a worker that steps past the document, says what it checks in a wrong shape, or names
 * a feature the manifest does not declare, in a variant or for the remote.
 */
import { cp, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { assemble, type ManifestSource } from "../../build/assemble.ts";
import { checkPackage, report } from "../kit.ts";

const prover = join(import.meta.dirname, "..", "..", "..", "tests", "packages", "steps");

/**
 * A copy of the steps package, its worker and manifest changed by `edit` and `files` added,
 * assembled.
 */
async function steps(
  edit: (worker: string, source: ManifestSource) => string = (w) => w,
  files: Record<string, string> = {},
) {
  const dir = await mkdtemp(join(tmpdir(), "kit-steps-"));
  await cp(prover, dir, { recursive: true });
  for (const [path, text] of Object.entries(files)) await writeFile(join(dir, path), text);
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

  it("finds a tag on a later example, inside it, from a worker that sends goals only to a host that lists the kind", async () => {
    const dir = await steps(
      (w, source) => {
        // The long ones before it leave it its share of the questions.
        for (const name of ["long", "longer", "longest"])
          source.examples.push({ name, path: "examples/long.steps" });
        source.examples.push({ name: "open", path: "examples/open.steps" });
        return w
          .replace("var documents = {};", "var documents = {};\nvar listed = [];")
          .replace(
            "named = (host && host.playground && host.playground.features) || [];",
            "named = (host && host.playground && host.playground.features) || [];\n    listed = (host && host.playground && host.playground.kinds) || [];",
          )
          .replace(
            'return send({ jsonrpc: "2.0", id: m.id, result: { status: "ok", items: items } });',
            'if (!(listed.indexOf("application/vnd.playground.goals+json") >= 0 && text.indexOf("open.") >= 0 && m.params.range && m.params.range.start.line === 1)) items = [{ id: "plain", kind: "text/plain", data: "no goal" }];\n    return send({ jsonrpc: "2.0", id: m.id, result: { status: "ok", items: items } });',
          );
      },
      {
        "examples/open.steps": "intro a.\nopen.\nqed.\n",
        "examples/long.steps": "intro a.\n".repeat(40),
      },
    );
    const inspect = (await checks(dir)).find((f) => f.check.endsWith("steps: inspect"));
    expect(inspect).toMatchObject({ ok: true });
    expect(inspect?.message).toBeUndefined();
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

  it("fails with its words a worker that ends where a failed request alone fails nothing", async () => {
    const dir = await steps((w, source) => {
      (source.workers[0]?.variants[0] as { features?: string[] }).features = ["inspect"];
      return w.replace(/features: \[[^\]]*\]/, 'features: ["inspect"]').replace(
        'if (m.method === "playground/produce") {',
        `$&
    if (/conformance.steps/.test(m.params.textDocument.uri)) throw new Error("at a tag");`,
      );
    });
    expect(report(await checks(dir))).toContain("FAIL prover:js: steps: worker prover: at a tag");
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

  it("takes a feature declared for the remote as declared (D160)", async () => {
    const dir = await steps((w, source) => {
      const worker = source.workers[0] as (typeof source.workers)[number];
      const variant = worker.variants[0] as { features?: string[] };
      variant.features = ["checking"];
      worker.remote = { build: "a".repeat(64), features: ["inspect", "steps", "viewRange"] };
      return w;
    });
    const features = (await checks(dir)).find((f) => f.check.endsWith("steps: features"));
    expect(features).toMatchObject({ ok: true });
  });
});
