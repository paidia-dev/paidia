/**
 * A package's workers by role (docs/plan.md D113), in real frames: the `roles` test package
 * has one worker that serves `outputs` and one that serves `lsp`, and both list one shared
 * file. Run alone starts and downloads only the outputs worker; the language server joins
 * later without a second `initialize`, with the file already there; starting both together
 * fetches the shared file once.
 */
import { expect, type Page, test } from "@playwright/test";
import { FULL } from "./sites.ts";

const uri = "playground:///roles/main.roles";

/** The page, with a log of what `blobs/` served: each file's text. */
async function open(page: Page): Promise<string[]> {
  const bodies: string[] = [];
  page.on("response", (response) => {
    if (new URL(response.url()).pathname.startsWith("/blobs/"))
      void response.text().then((text) => bodies.push(text));
  });
  await page.goto(`${FULL}/`);
  await expect(page.locator("html[data-ready=true]")).toBeAttached();
  await page.evaluate(() => window.harness.load("roles"));
  return bodies;
}

const settle = (page: Page) => page.waitForTimeout(500);

test("Run alone fetches and starts the outputs worker, and the language server joins later", async ({
  page,
}) => {
  const bodies = await open(page);
  const state = await page.evaluate(() => window.harness.activateRoles("roles", ["outputs"], true));
  expect(state.kind).toBe("ready");
  await page.evaluate(([u]) => window.harness.open("roles", u as string, "one"), [uri]);
  const ran = await page.evaluate(([u]) => window.harness.run("roles", u as string), [uri]);
  expect(JSON.stringify(ran.result.items)).toContain("from roles: one");
  await settle(page);
  // Only the outputs worker's files: its script and the shared greeting.
  expect(bodies.filter((b) => b.includes("roles-outputs"))).toHaveLength(1);
  expect(bodies.filter((b) => b.includes("roles-lsp"))).toHaveLength(0);
  expect(bodies.filter((b) => b === "from roles: ")).toHaveLength(1);
  expect(bodies).toHaveLength(2);

  // The language server starts: its own script comes, the shared file does not come again.
  const after = await page.evaluate(() => window.harness.activateRoles("roles", ["lsp"]));
  expect(after.kind).toBe("ready");
  await settle(page);
  expect(bodies.filter((b) => b.includes("roles-lsp"))).toHaveLength(1);
  expect(bodies.filter((b) => b === "from roles: ")).toHaveLength(1);
  expect(bodies).toHaveLength(3);

  // It was initialized and told the document: it answers, and Run still does.
  const hover = await page.evaluate(
    ([u]) =>
      window.harness.request("roles", "textDocument/hover", {
        textDocument: { uri: u },
        position: { line: 0, character: 0 },
      }),
    [uri],
  );
  expect(JSON.stringify(hover)).toContain("from roles: 3 characters");
  const again = await page.evaluate(([u]) => window.harness.run("roles", u as string), [uri]);
  expect(JSON.stringify(again.result.items)).toContain("from roles: one");
});

test("both roles started together fetch the shared file once", async ({ page }) => {
  const bodies = await open(page);
  await page.evaluate(() => window.harness.activateRoles("roles", ["outputs", "lsp"], true));
  await settle(page);
  expect(bodies).toHaveLength(3);
  expect(bodies.filter((b) => b === "from roles: ")).toHaveLength(1);
});

test("the language server first: Run starts the outputs worker by itself", async ({ page }) => {
  const bodies = await open(page);
  await page.evaluate(() => window.harness.activateRoles("roles", ["lsp"], true));
  await page.evaluate(([u]) => window.harness.open("roles", u as string, "two"), [uri]);
  await settle(page);
  expect(bodies.filter((b) => b.includes("roles-outputs"))).toHaveLength(0);
  const ran = await page.evaluate(([u]) => window.harness.run("roles", u as string), [uri]);
  expect(JSON.stringify(ran.result.items)).toContain("from roles: two");
  await settle(page);
  expect(bodies).toHaveLength(3);
});
