/**
 * Trusted Types (docs/plan.md D122): a page that enforces them
 * (`require-trusted-types-for 'script'; trusted-types paidia`, what `paidia headers
 * --trusted-types` prints) runs the framework with no violation, and its one policy makes
 * markup only inside the kernel's own `toNodes` call.
 *
 * The browser decides what a sink accepts, so these run in three browsers; a browser without
 * Trusted Types skips the enforcement with its reason (Chromium 83, Firefox 148, Safari 26).
 * The pages are the default build served with the policy added to its header: the elements
 * with a server's diagnostics, hover, a graph (dagre), Vim's keymap and a Markdown hover
 * (`marked`).
 */
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import fc from "fast-check";
import { startTestServer, type TestServer } from "../packages/testing/serve.ts";
import { markup } from "./markup-arbitrary.ts";

const dir = process.env["E2E_DIR"] ?? join(import.meta.dirname, "..", ".cache", "e2e");

let server: TestServer;
test.beforeAll(async () => {
  server = await startTestServer({ dir, trustedTypes: ["paidia-test"] });
});
test.afterAll(async () => {
  await server.close();
});

/** Collects every policy violation and Trusted Types error the page reports. */
async function watch(page: Page): Promise<string[]> {
  const found: string[] = [];
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (event) => {
      // The inert document the property test parses into reports the handler attributes it keeps.
      if (!/trusted-types/.test(event.violatedDirective)) return;
      (window as unknown as { __tt: string[] }).__tt.push(
        `${event.violatedDirective}: ${event.sample}`,
      );
    });
    (window as unknown as { __tt: string[] }).__tt = [];
  });
  page.on("console", (message) => {
    const text = message.text();
    if (/Trusted ?Types?|TrustedHTML|TrustedScript|Refused to|require-trusted/i.test(text))
      found.push(text);
  });
  page.on("pageerror", (error) => found.push(error.message));
  return found;
}

const reported = (page: Page) =>
  page.evaluate(() => (window as unknown as { __tt: string[] }).__tt);

test("a page that enforces Trusted Types runs the elements, the editor, Vim and a graph with no violation", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const found = await watch(page);
  await page.goto(`${server.url}/element.html`);
  test.skip(
    !(await page.evaluate(() => "trustedTypes" in window)),
    "this browser has no Trusted Types",
  );
  const first = page.locator("#first");
  const second = page.locator("#second");

  await test.step("run, outputs, diagnostics and a graph", async () => {
    await first.locator(".pg-run").click();
    await expect(first.locator(".pg-output")).toContainText('hello, echo "one"');
    await expect(second.locator(".cm-lintRange-error")).toHaveCount(1);
    await second.locator(".pg-run").click();
    await second.locator(".pg-tab", { hasText: "Graph" }).click();
    await expect(second.locator("svg.pg-item-graph .pg-graph-node")).toHaveCount(2);
  });

  await test.step("Vim's keymap", async () => {
    expect(await reported(page), "violations before Vim").toEqual([]);
    await first.evaluate((e) => e.setAttribute("keymap", "vim"));
    await expect(first.locator(".cm-vimMode, .cm-fat-cursor").first()).toBeAttached();
  });

  await test.step("a server's Markdown: hover is made by toNodes", async () => {
    const hover = await first.evaluate(
      (e) => (e as unknown as { hover(at: number): Promise<{ text: string } | null> }).hover(2),
    );
    expect(hover?.text).toMatch(/echo: \d+ characters/);
  });

  expect(await reported(page), "violations").toEqual([]);
  expect(found, found.join("\n")).toEqual([]);

  // Last, since it is itself a violation: the page does enforce.
  await test.step("the sink is enforced", async () => {
    const outcome = await page.evaluate(() => {
      try {
        document.createElement("div").innerHTML = "<b>x</b>";
        return "assigned";
      } catch (error) {
        return (error as Error).name;
      }
    });
    expect(outcome).toBe("TypeError");
    // A page script cannot make the framework's policy again, nor one of its own: it has no way
    // to a TrustedHTML, so the policy's `createHTML` is never in reach outside `toNodes`.
    const policies = await page.evaluate(() =>
      ["paidia", "other"].map((name) => {
        try {
          (
            window as unknown as {
              trustedTypes: { createPolicy(name: string, rules: object): unknown };
            }
          ).trustedTypes.createPolicy(name, { createHTML: (text: string) => text });
          return `${name}: made`;
        } catch (error) {
          return `${name}: ${(error as Error).name}`;
        }
      }),
    );
    expect(policies).toEqual(["paidia: TypeError", "other: TypeError"]);
  });
});

test("under the policy, toNodes gives nodes that parse again to the same tree", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await watch(page);
  await page.goto(`${server.url}/`);
  await expect(page.locator("html[data-ready=true]")).toBeAttached();
  test.skip(
    !(await page.evaluate(() => "trustedTypes" in window)),
    "this browser has no Trusted Types",
  );
  await fc.assert(
    fc.asyncProperty(markup, async (input) => {
      const out = await page.evaluate((m) => window.harness.toNodes(m), input);
      expect(out.outside, out.html).toEqual([]);
      expect(out.stable, out.html).toBe(true);
    }),
    { numRuns: 100 },
  );
  expect(await reported(page), "violations").toEqual([]);
});
