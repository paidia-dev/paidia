// A third party's control, feature, item view (which calls a feature through its context),
// words and a playground's notes on a strict page, built from the npm package's public entries
// (tests/consumers/vite/src/ext; docs/plan.md D124, D136), under Trusted Types enforced with the
// framework's two policies only (D122): a violation is a console error, so it fails.
import { expect, type Page, test } from "@playwright/test";
import { FRAMEWORKS, openPage, isIconNotice, PRELOAD_NOTICE } from "./sites.ts";

test.skip(!process.env["E2E_FRAMEWORKS"], "no wrapper site (E2E_FRAMEWORKS)");

/** Console warnings, errors and policy reports of the page. */
const problems = (page: Page) => {
  const found: string[] = [];
  // Firefox notes that a frame's policy makes its X-Frame-Options moot, and a renderer frame loading its sheet.
  const benign = /Layout was forced before the page was fully loaded|Ignoring .x-frame-options./i;
  page.on("console", (m) => {
    if (benign.test(m.text()) || PRELOAD_NOTICE.test(m.text()) || isIconNotice(m)) return;
    if (m.type() === "error" || m.type() === "warning" || /Content.Security.Policy/i.test(m.text()))
      found.push(`${m.type()}: ${m.text()}`);
  });
  page.on("pageerror", (e) => found.push(`pageerror: ${e.message}`));
  return found;
};

/**
 * Records every write to the light DOM of the views and controls after the page has loaded (the
 * observer sees no shadow root), as `<element> <what>`.
 */
const recordLightWrites = () => {
  const writes: string[] = [];
  Object.assign(window, { lightWrites: writes });
  const watch = () =>
    new MutationObserver((records) => {
      for (const r of records) {
        const target = r.target as Element;
        const owner = target.closest?.("paidia-control, paidia-output");
        if (!owner) continue;
        // What a site's view draws in its host is the site's own.
        if (target.closest("[data-pg-view], [data-pg-item]")) continue;
        const where = target === owner ? owner.localName : `${owner.localName}>${target.localName}`;
        if (r.type === "attributes") writes.push(`${where} @${r.attributeName}`);
        for (const node of r.addedNodes)
          if (node instanceof Element) {
            const mark = ["data-pg-view", "data-pg-item"].find((a) => node.hasAttribute(a));
            writes.push(`${where} +${node.localName}${mark ? `[${mark}]` : ""}`);
          }
      }
    }).observe(document.documentElement, { subtree: true, childList: true, attributes: true });
  addEventListener("DOMContentLoaded", watch);
};

test("a third party's control, feature, item view and words work on a strict page", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const found = problems(page);
  await page.addInitScript(recordLightWrites);
  // The whole page in view, so nothing scrolls: Firefox warns of what scrolls with the page.
  await page.setViewportSize({ width: 1280, height: 2400 });
  await openPage(page, `${FRAMEWORKS}/ext/`);
  await expect(page.locator("html")).toHaveAttribute("data-ready", "");
  const marked = page.locator("paidia-playground#marked");
  const plain = page.locator("paidia-playground#plain");

  await test.step("the control draws its own view in the light DOM, in the site's own element", async () => {
    const control = page.locator("paidia-control[for=marked]");
    await expect(control.locator("button.acme-shout")).toHaveText("Shout");
    // The view is the control's light DOM, not its shadow root.
    expect(
      await control.evaluate((el) => el.shadowRoot?.querySelector(".acme-shout") ?? null),
    ).toBe(null);
  });

  await test.step("the control says the site's own words, and the toolbar the shipped catalogue the page registered with a word of the site's, in the page's language", async () => {
    const html = page.locator("html");
    const button = page.locator("paidia-control[for=marked] button");
    const run = plain.locator(".pg-toolbar .pg-run");
    const fetched: string[] = [];
    // The directory's catalogues are blobs; nothing else of `blobs/` loads before a run.
    page.on("request", (request) => {
      if (request.url().includes("/blobs/")) fetched.push(request.url());
    });
    await html.evaluate((el) => el.setAttribute("lang", "de"));
    await expect(button).toHaveText("Rufen");
    await expect(run).toContainText("Ausführen");
    await expect(marked.locator(".pg-toolbar [part~=reset]")).toHaveAccessibleName("Neu");
    // The registered catalogue, from the bundle: the directory's copy is not fetched.
    expect(fetched).toEqual([]);
    await html.evaluate((el) => el.setAttribute("lang", "en"));
    await expect(button).toHaveText("Shout");
    await expect(run).toContainText("Run");
  });

  await test.step("its press runs the output, and the item view draws the item in the light DOM", async () => {
    await page.locator("paidia-control[for=marked] button").click();
    const drawn = page.locator("paidia-output[for=marked] .acme-item");
    await expect(drawn).toHaveCount(1);
    // The feature added its line to the document of the playground that asked for it.
    await expect(drawn).toHaveText("acme|echo|# acme mark");
    expect(
      await drawn.evaluate((el) => el.closest("[data-pg-item]")?.parentElement?.localName),
    ).toBe("paidia-output");
    // The view names its output and calls a feature's frozen API through its context.
    await expect(page.locator("paidia-output[for=marked] .acme-hover")).toHaveText(
      `rich|echo: ${'# acme mark\necho "marked"'.length} characters`,
    );
  });

  await test.step("the feature asks the language server a query through its host, by a row of METHOD; its event reaches the page from the element", async () => {
    type Model = { feature(name: string): Promise<{ count(): Promise<string> }> };
    await marked.evaluate((el) => {
      const heard: unknown[] = [];
      Object.assign(window, { heard });
      el.addEventListener("acme.counted", (event) => {
        const { detail, bubbles, composed } = event as CustomEvent;
        heard.push({ detail, bubbles, composed });
      });
    });
    const count = () =>
      marked.evaluate(async (el) => {
        const api = await (await (el as unknown as { ready: Promise<Model> }).ready).feature(
          "acme.mark",
        );
        return api.count().catch((error: unknown) => String(error));
      });
    // Once the server is ready: the composed document, the feature's line and the code.
    const contents = `echo: ${'# acme mark\necho "marked"'.length} characters`;
    await expect.poll(count).toBe(contents);
    const heard = await page.evaluate(() => (window as unknown as { heard: unknown[] }).heard);
    expect(heard.at(-1)).toEqual({ detail: { contents }, bubbles: true, composed: true });
  });

  await test.step("the feature's state is the element's :state(), beside the model's own", async () => {
    await expect.poll(() => marked.evaluate((el) => el.matches(":state(acme--marked)"))).toBe(true);
    expect(await marked.evaluate((el) => el.matches(":state(ready)"))).toBe(true);
    expect(await plain.evaluate((el) => el.matches(":state(acme--marked)"))).toBe(false);
  });

  await test.step("a playground made in script gets the feature its options name, and only that one", async () => {
    type Scripted = { ready: Promise<unknown>; snapshot: { states: readonly string[] } };
    const marked = await page.evaluate(async () => {
      const pgs = (window as unknown as { scripted: Scripted[] }).scripted;
      await Promise.all(pgs.map((pg) => pg.ready));
      return pgs.map((pg) => pg.snapshot.states.includes("acme--marked"));
    });
    expect(marked).toEqual([true, false]);
  });

  await test.step("a playground that did not ask for the feature does not get it", async () => {
    await page.locator("paidia-control[for=plain] button").click();
    await expect(page.locator("paidia-output[for=plain] .acme-item")).toHaveText(
      'acme|echo|echo "plain"',
    );
    await expect(plain).toBeVisible();
    await expect(marked).toBeVisible();
  });

  await test.step("the toolbar draws a site's control by its name, also one defined after it mounted", async () => {
    const shout = plain.locator(".pg-toolbar button", { hasText: "Shout" });
    await expect(shout).toHaveCount(1);
    const late = page.locator("paidia-playground#late");
    await expect(late.locator(".pg-toolbar .pg-run")).toBeVisible();
    await expect(late.locator(".pg-toolbar button", { hasText: "Late" })).toHaveCount(0);
    await page.evaluate(() => (window as unknown as { defineLate(): void }).defineLate());
    const button = late.locator(".pg-toolbar button", { hasText: "Late" });
    await expect(button).toHaveCount(1);
    await button.click();
    await expect(page.locator("paidia-output[for=late] .acme-item")).toHaveText(
      'acme|echo|echo "late"',
    );
  });

  await test.step("notes, files and the text after the code set from the script; the content's templates gated (D96)", async () => {
    const noted = page.locator("paidia-playground#noted");
    await expect(noted.locator(".pg-note-completion")).toHaveText("from-the-build");
    // By the keyboard: the outputs above still take their height, and a mouse press whose button
    // moves away before the release is no click.
    await noted.locator(".pg-toolbar .pg-run").press("Enter");
    await expect(noted.locator(".pg-output")).toContainText("# after the code");
    await expect(noted.locator(".pg-output")).toContainText("[file lib.echo: 1]");
    // Without the `notes` attribute a planted `data-file` template is not read, even with notes set.
    const gated = page.locator("paidia-playground#gated");
    await expect(gated.locator(".pg-note-completion")).toHaveText("gated");
    await gated.locator(".pg-toolbar .pg-run").press("Enter");
    await expect(gated.locator(".pg-output")).toContainText('echo "gated"');
    await expect(gated.locator(".pg-output")).not.toContainText("[file planted.echo");
  });

  await test.step("the elements write only the documented exceptions to their light DOM (D118)", async () => {
    const writes = await page.evaluate(
      () => (window as unknown as { lightWrites: string[] }).lightWrites,
    );
    const documented = [
      "paidia-control @data-pg-act",
      "paidia-control @data-pg-disabled",
      "paidia-control +span[data-pg-view]",
      "paidia-output +div[data-pg-item]",
    ];
    expect(writes.length).toBeGreaterThan(0);
    expect([...new Set(writes)].filter((w) => !documented.includes(w))).toEqual([]);
  });

  // `gated` has a file's template without the attribute that counts it (D225), and hears of it once.
  expect(found, found.join("\n")).toEqual([
    'warning: <paidia-playground id="gated"> template="data-file": counts with the attribute `notes`',
  ]);

  // The page does enforce: assigning markup to a sink throws (last, it is itself a violation).
  expect(
    await page.evaluate(() => {
      // A browser without Trusted Types (Chromium 83, Firefox 148, Safari 26) has nothing to enforce.
      if (!("trustedTypes" in window)) return "TypeError";
      try {
        document.createElement("div").innerHTML = "<b>x</b>";
        return "assigned";
      } catch (error) {
        return (error as Error).name;
      }
    }),
  ).toBe("TypeError");
});
