/**
 * The `markup` switch (docs/plan.md D109 rows 13 and 29, D122): with `markup: "text"` a
 * server's Markdown is shown as the text it is, for every package. `packages/sandbox/markup/
 * expected.json` says what each Markdown (`tests/markup-rows.ts`, answered by the `roles`
 * package's language server) comes to; this runs every row in three browsers, on the directory
 * built with `--markup text` and, for contrast, on the default build where the formatted ones
 * become elements.
 */
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { startTestServer, type TestServer } from "../packages/testing/serve.ts";
import { markupTable } from "./escape-table.ts";
import { ROWS } from "./markup-rows.ts";
import { FULL, openPage } from "./sites.ts";

const table = markupTable();
const dir = `${process.env["E2E_DIR"] ?? join(import.meta.dirname, "..", ".cache", "e2e")}-markup`;

let server: TestServer;
test.beforeAll(async () => {
  server = await startTestServer({ dir });
});
test.afterAll(async () => {
  await server.close();
});

/** What the hover of each row says on a page: the elements in its HTML, and its words. */
async function hovers(page: Page, site: string) {
  await openPage(page, `${site}/markup.html`);
  const found: Record<string, { elements: string[]; words: string; html: string }> = {};
  for (const [i, name] of Object.keys(ROWS).entries()) {
    const row = page.locator(`#row${i}`);
    await row.locator(".pg-run").click();
    await expect(row.locator(".pg-output")).toContainText("from roles");
    found[name] = await row.evaluate(async (el) => {
      type Lsp = { hover(at: number): Promise<{ text: string; html: string } | null> };
      type Ready = { ready: Promise<{ feature(name: "lsp"): Promise<Lsp> }> };
      const hover = await (await (await (el as unknown as Ready).ready).feature("lsp")).hover(1);
      const parsed = new DOMParser().parseFromString(hover?.html ?? "", "text/html");
      return {
        elements: [...parsed.body.querySelectorAll("*")].map((e) => e.localName),
        words: parsed.body.textContent ?? "",
        html: hover?.html ?? "",
      };
    });
  }
  return found;
}

test("markup: text shows a server's Markdown as text; the default makes elements of it", {
  tag: "@cross-browser",
}, async ({ page }) => {
  // The table lists every row the page makes.
  expect(Object.keys(table.attempts)).toEqual(Object.keys(ROWS));
  const asText = await hovers(page, server.url);
  for (const [name, outcome] of Object.entries(table.attempts)) {
    const row = asText[name];
    expect(outcome).toBe("text");
    // Only paragraphs and line breaks, and the Markdown itself as the words.
    expect(
      row?.elements.filter((e) => e !== "p" && e !== "br"),
      name,
    ).toEqual([]);
    expect(row?.words.replace(/\s+/g, " ").trim(), name).toBe(
      (ROWS[name] ?? "").replace(/\s+/g, " ").trim(),
    );
  }
  // A diagnostic's code is words, though a page describes it (D169).
  await page.evaluate(() => {
    const el = document.createElement("paidia-playground");
    el.id = "links";
    el.setAttribute("language", "links");
    el.setAttribute("base", "/");
    el.textContent = "one\ntwo";
    document.querySelector("main")?.append(el);
  });
  await page.locator("#links .pg-run").click();
  await expect(page.locator("#links .pg-diagnostic-code")).toHaveText("L2");
  // The Markdown renderer was never fetched.
  expect(server.requests().filter((r) => /marked/.test(r))).toEqual([]);
  const asNodes = await hovers(page, FULL);
  expect(asNodes["bold and emphasis"]?.elements).toEqual(["p", "strong", "em"]);
  expect(asNodes["a link"]?.elements).toContain("a");
});
