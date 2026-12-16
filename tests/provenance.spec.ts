/**
 * Where a package and a cell come from decides where they run (docs/plan.md D115, D109 rows 7
 * and 9), on a default page and on one with a `network` list. A package from a directory the
 * page did not list is foreign: the default frame (never the network list's), no grammar fetched.
 * A cell that builds on a foreign cell is foreign as a whole: it runs only on the reader's press,
 * in an engine of its own at the default, beside the site's own engine for its own cells. A link's
 * text the reader edited is stored as foreign and read back foreign, after a reload without it.
 */
import { FULL, NETWORK_FULL } from "./sites.ts";
import { expect, type Page, test } from "@playwright/test";

const SITES = { "a default page": FULL, "a page with sandbox.network": NETWORK_FULL } as const;

/** A share link's fragment: deflate-raw, then base64url (core/storage.ts). */
async function payload(page: Page, text: string): Promise<string> {
  return page.evaluate(async (code) => {
    const bytes = new TextEncoder().encode(
      JSON.stringify({ language: "echo", files: [{ name: "main", text: code }] }),
    );
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"));
    const out = new Uint8Array(await new Response(stream).arrayBuffer());
    return btoa(String.fromCharCode(...out))
      .replaceAll("+", "-")
      .replaceAll("/", "_")
      .replace(/=+$/, "");
  }, text);
}

const frames = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("iframe")].map((f) => f.getAttribute("src") ?? ""),
  );

for (const [mode, site] of Object.entries(SITES)) {
  test.describe(mode, () => {
    test("a package from a directory nobody listed runs in the default frame, its grammar never fetched", {
      tag: "@cross-browser",
    }, async ({ page }) => {
      const grammars: string[] = [];
      page.on("request", (request) => {
        const path = new URL(request.url()).pathname;
        if (path.startsWith("/chat/paidia/") && path.endsWith(".tmLanguage.json"))
          grammars.push(path);
      });
      await page.goto(`${site}/provenance.html`);
      await expect(page.locator("#alt .pg-toolbar")).toBeVisible();
      await page.locator("#alt .pg-run").click();
      await expect(page.locator("#alt .pg-output")).toContainText('echo "alt"');
      const sources = await frames(page);
      expect(sources).toHaveLength(1);
      expect(sources[0]).not.toContain("/frame/network/");
      expect(grammars).toEqual([]);
      // Nothing of the code is coloured: the foreign package's grammar is empty.
      expect(
        await page.locator("#alt .cm-content [class*='tok'], #alt .cm-content span[style]").count(),
      ).toBe(0);
    });

    test("a cell that builds on a foreign cell is foreign: a press admits it, in an engine of its own", {
      tag: "@cross-browser",
    }, async ({ page }) => {
      await page.goto(`${site}/provenance.html`);
      const link = await payload(page, 'echo "from the link"');
      await page.goto("about:blank");
      await page.goto(`${site}/provenance.html#pg.fc=${link}`);
      await expect(page.locator("#fc .cm-content")).toContainText("from the link");
      await expect(page.locator("#pc .pg-toolbar")).toBeVisible();
      // The site's own call is refused: the chain's most foreign part decides.
      const outcome = await page.evaluate(async () => {
        const el = document.getElementById("pc") as HTMLElement & {
          run(output?: string, options?: unknown): Promise<unknown>;
        };
        try {
          await el.run("run", { by: "host" });
          return "ran";
        } catch (e) {
          return (e as { code?: string }).code ?? (e as Error).name;
        }
      });
      expect(outcome).toBe("foreign-code");
      expect(await frames(page)).toEqual([]);
      // The reader's press runs the chain, in the default frame.
      await page.locator("#pc .pg-run").click();
      await expect(page.locator("#pc .pg-output")).toContainText('echo "from the link"');
      await expect(page.locator("#pc .pg-output")).toContainText('echo "pc"');
      const foreign = await frames(page);
      expect(foreign).toHaveLength(1);
      expect(foreign[0]).not.toContain("/frame/network/");
      // The site's own cell runs in an engine of its own, beside it.
      await page.locator("#own .pg-run").click();
      await expect(page.locator("#own .pg-output")).toContainText('echo "own"');
      const all = await frames(page);
      expect(all).toHaveLength(2);
      expect(new Set(all).size).toBe(site === NETWORK_FULL ? 2 : 1);
      expect(all.filter((s) => s.includes("/frame/network/"))).toHaveLength(
        site === NETWORK_FULL ? 1 : 0,
      );
    });
  });
}

test("a link's text the reader edited is stored foreign: after a reload without the link, the site's run() is refused", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await page.goto(`${FULL}/provenance.html`);
  const link = await payload(page, 'echo "from the link"');
  await page.goto("about:blank");
  await page.goto(`${FULL}/provenance.html#pg.kept=${link}`);
  const editor = page.locator("#kept .cm-content");
  await expect(editor).toContainText("from the link");
  await editor.click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" again");
  const stored = () => page.evaluate(() => localStorage.getItem("paidia:provenance-kept") ?? "");
  await expect.poll(stored).toContain("again");
  expect(JSON.parse(await stored())).toMatchObject({ provenance: "foreign" });
  await page.goto("about:blank");
  await page.goto(`${FULL}/provenance.html`);
  await expect(editor).toContainText('echo "from the link" again');
  const outcome = await page.evaluate(async () => {
    const el = document.getElementById("kept") as HTMLElement & {
      run(output?: string, options?: unknown): Promise<unknown>;
    };
    try {
      await el.run("run", { by: "host" });
      return "ran";
    } catch (e) {
      return (e as { code?: string }).code ?? (e as Error).name;
    }
  });
  expect(outcome).toBe("foreign-code");
  expect(await frames(page)).toEqual([]);
});
