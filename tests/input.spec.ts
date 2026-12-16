/**
 * Input up front, copy and download (docs/plan.md D91): the fields an output asks for sit
 * below the code and their values reach the run of `echo-input`, the echo fixture with its input declared; Copy and Download act on the
 * reader's press (the browser's own input) and Download is not there for a package from
 * outside the site's sources. One page, one scenario, with a step for each behaviour.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { FULL } from "./sites.ts";

const PAGE = [
  "<!doctype html>",
  '<html lang="en"><head><meta charset="utf-8"><title>input</title>',
  '<link rel="stylesheet" href="/element/static.css">',
  '<script type="module" src="/element/define.js"></script></head>',
  "<body><main>",
  '<paidia-playground id="p" language="echo" base="/" title="My demo" argv="--page" inputs toolbar="run copy download"><pre><code>hello</code></pre></paidia-playground>',
  '<button id="cmd" type="button" commandfor="p" command="--copy">Copy by command</button>',
  '<paidia-playground id="alien" language="echo" base="/chat/paidia/" toolbar="run copy download"><pre><code>alien</code></pre></paidia-playground>',
  '<paidia-playground id="only" language="echo" base="/" inputs="stdin"><pre><code>only</code></pre></paidia-playground>',
  "</main></body></html>",
].join("\n");

/** The same language without `inputs`, over a program in the store that carries input. */
const OFF = [
  "<!doctype html>",
  '<html lang="en"><head><meta charset="utf-8"><title>input off</title>',
  '<link rel="stylesheet" href="/element/static.css">',
  '<script type="module" src="/element/define.js"></script></head>',
  "<body><main>",
  '<paidia-playground id="off" language="echo" base="/" argv="--page" storage="local" storage-key="input-off" toolbar="run"><pre><code>hello</code></pre></paidia-playground>',
  "</main></body></html>",
].join("\n");

test("stdin, argv and options reach the run; copy and download act on a press, and a foreign package has no download", {
  tag: "@cross-browser",
}, async ({ page, context, browserName }) => {
  await page.route(`${FULL}/input-test.html`, (route) =>
    route.fulfill({ contentType: "text/html", body: PAGE }),
  );
  await page.route(`${FULL}/input-off.html`, (route) =>
    route.fulfill({ contentType: "text/html", body: OFF }),
  );
  if (browserName === "chromium")
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await test.step("without `inputs` no field is drawn, no chunk of them loads, and a run sends no stored input", async () => {
    const requested: string[] = [];
    page.on("request", (request) => requested.push(request.url()));
    await page.addInitScript(() => {
      if (location.pathname !== "/input-off.html") return;
      localStorage.setItem(
        "paidia:input-off",
        JSON.stringify({
          language: "echo",
          files: [{ name: "main", text: "stored" }],
          input: { run: { stdin: "|SECRET", options: { mode: "upper" } } },
        }),
      );
    });
    await page.goto(`${FULL}/input-off.html`);
    const off = page.locator("#off");
    // The stored program is foreign: a press admits it only once it is there to see (D115).
    await expect(off.locator(".cm-content")).toContainText("stored");
    await off.locator(".pg-run").click();
    await expect(off.locator(".pg-output")).toContainText("stored--page");
    await expect(off.locator(".pg-output")).not.toContainText(/SECRET|STORED/);
    await expect(off.locator(".pg-input, [part=stdin], [part=argv]")).toHaveCount(0);
    expect(requested.filter((url) => /\/element\/input(-fields)?-[\w-]+\.js/.test(url))).toEqual(
      [],
    );
  });

  // The code's box, every frame from when it is there to when the fields are: it never moves (D106).
  await page.addInitScript(() => {
    const seen: string[] = [];
    (window as unknown as { codeBoxes: string[] }).codeBoxes = seen;
    const frame = () => {
      const root = document.querySelector("#p")?.shadowRoot;
      const code = root?.querySelector(".pg-editor, .pg-static");
      // Until the fields and the editor are both there: the fields may be in the first render.
      const settled = !!root?.querySelector(".pg-input") && !!root.querySelector(".pg-editor");
      if (code) {
        const { top, left, width, height } = code.getBoundingClientRect();
        const box = [top, left, width, height].join();
        if (seen[seen.length - 1] !== box) seen.push(box);
      }
      if (!settled) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
  await page.goto(`${FULL}/input-test.html`);
  const own = page.locator("#p");
  await expect(own.locator(".pg-toolbar")).toBeVisible();

  await test.step("the fields are below the code, argv starts as the page's text", async () => {
    const fields = own.locator(".pg-input");
    await expect(fields).toBeVisible();
    await expect(fields.getByLabel("Arguments")).toHaveValue("--page");
    const boxes = await page.evaluate(
      () => (window as unknown as { codeBoxes: string[] }).codeBoxes,
    );
    expect(boxes.length).toBeGreaterThan(0);
    expect(new Set(boxes.map((b) => b.split(",").slice(0, 2).join())).size).toBe(1);
    const code = await own.locator(".pg-editor").boundingBox();
    const below = await fields.boundingBox();
    expect((below?.y ?? 0) >= (code?.y ?? 0) + (code?.height ?? 0) - 1).toBe(true);
  });

  await test.step("no accessibility violation in the fields and the controls (WCAG 2.2 A and AA)", async () => {
    const { violations } = await new AxeBuilder({ page })
      .include("#p")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(" ")}`)).toEqual([]);
  });

  await test.step("stdin, argv and the chosen option reach the worker", async () => {
    const fields = own.locator(".pg-input");
    await fields.getByLabel("Input").fill("|IN");
    await fields.getByLabel("Arguments").fill("'two words' three");
    await fields.getByLabel("Upper case").check();
    await own.locator(".pg-run").click();
    await expect(own.locator(".pg-output")).toContainText("HELLO|INtwo words three");
  });

  // The clipboard permission is Chromium's to grant: the other browsers skip this step.
  await test.step("Copy puts the code on the clipboard", async () => {
    if (browserName !== "chromium") return;
    await own.getByRole("button", { name: "Copy", exact: true }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("hello");
    await page.evaluate(() => navigator.clipboard.writeText("old"));
    await page.locator("#cmd").click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe("hello");
  });

  await test.step("Download saves a ZIP named after the title, with the code and the project's files", async () => {
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      own.getByRole("button", { name: "Download", exact: true }).click(),
    ]);
    expect(download.suggestedFilename()).toBe("My-demo.zip");
    const path = await download.path();
    const bytes = (await import("node:fs/promises")).readFile(path);
    const text = Buffer.from(await bytes).toString("latin1");
    expect(text.startsWith("PK")).toBe(true);
    expect(text).toContain("hello");
    expect(text).toContain("README.txt");
  });

  await test.step("`inputs` with a list shows only those kinds", async () => {
    const only = page.locator("#only");
    await expect(only.getByLabel("Input")).toBeVisible();
    await expect(only.getByLabel("Arguments")).toHaveCount(0);
    await expect(only.locator("[part=option]")).toHaveCount(0);
  });

  await test.step("a package from outside the site's sources has Copy and no Download", async () => {
    const alien = page.locator("#alien");
    await expect(alien.getByRole("button", { name: "Copy", exact: true })).toBeVisible();
    await expect(alien.getByRole("button", { name: "Download", exact: true })).toHaveCount(0);
  });
});
