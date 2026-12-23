/**
 * The λ-calculus, both templates (TypeScript and Rust), in three browsers:
 * streamed reduction steps, the normal form, and a graph. The two must
 * answer alike.
 *
 * Needs the built packages: PLAYGROUND_PACKAGES (tests/prepare.ts), which the
 * `e2e-prepared` derivation and the `e2e` command set. Without one, its test is skipped.
 */
import { expect, test } from "@playwright/test";
import { FULL, hasPackage, openPage } from "./sites.ts";

const CODE = "id = \\x. x;\ntwo = \\f. \\x. f (f x);\ntwo id";

for (const id of ["lambda-template", "lambda-template-rust"]) {
  test(`${id}: streams steps, reaches the normal form, and draws a graph`, {
    tag: "@cross-browser",
  }, async ({ page }) => {
    test.skip(
      !hasPackage(id),
      `the ${id} package is not in the e2e directory (PLAYGROUND_PACKAGES)`,
    );
    const uri = `playground:///${id}/main.lam`;
    await openPage(page, `${FULL}/`);
    await expect(page.locator("html[data-ready=true]")).toBeAttached();
    await page.evaluate((id) => window.harness.load(id), id);
    await page.evaluate((id) => window.harness.activate(id), id);
    await page.evaluate(([id, uri, code]) => window.harness.open(id, uri, code), [
      id,
      uri,
      CODE,
    ] as const);

    const steps = await page.evaluate(([id, uri]) => window.harness.run(id, uri, "steps"), [
      id,
      uri,
    ] as const);
    expect(steps.result.status).toBe("ok");
    expect(steps.streamed.length).toBeGreaterThan(2);
    expect(JSON.stringify(steps.streamed.at(-1))).toContain("→ λx. x");

    const run = await page.evaluate(([id, uri]) => window.harness.run(id, uri, "run"), [
      id,
      uri,
    ] as const);
    expect(run.result.items?.[0]?.data).toEqual({ language: id, text: "λx. x" });

    const graph = await page.evaluate(([id, uri]) => window.harness.run(id, uri, "graph"), [
      id,
      uri,
    ] as const);
    const data = graph.result.items?.[0]?.data as { nodes: unknown[]; edges: unknown[] };
    expect(data.nodes.length).toBe(data.edges.length + 1);
  });
}
