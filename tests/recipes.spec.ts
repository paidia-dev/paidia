/**
 * The recipes of the documents, as they stand there, on the server that sends every header: a block is cut
 * from its page, and only what the echo fixture needs is changed (the language, the directory, one line that
 * names a file). `docs/course.md` has a check of its own, `checks.consumer-course`.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Locator, test } from "@playwright/test";
import { FULL, openPage, serveFile, servePage } from "./sites.ts";

/** The blocks in `language` of the part of `docs/<page>` under `heading`, up to the next heading. */
function blocks(page: string, heading: string, language: string): string[] {
  const text = readFileSync(join(import.meta.dirname, "..", "docs", page), "utf8");
  const [, under = ""] = text.split(`\n${heading}\n`);
  const [part = ""] = under.split(/\n#{2,4} (?=[^\n]*\n\n)/);
  return [...part.matchAll(new RegExp(`^\`\`\`${language}\n(.*?)^\`\`\`$`, "gms"))].map((m) =>
    (m[1] as string)
      .replace(/language="(python|my-language)"/g, 'language="echo" base="/"')
      .replaceAll("/paidia/element/", "/element/"),
  );
}

test("the recipes run as they stand in the documents", async ({ page }) => {
  const [slider, sliderScript] = ["html", "js"].map(
    (language) => blocks("playgrounds.md", "### A slider beside the program", language)[0] ?? "",
  );
  const files = blocks("playgrounds.md", "## Files beside the code", "html")[0] ?? "";
  const [own, ownScript] = ["html", "js"].map(
    (language) => blocks("playgrounds.md", "### A file of the reader's", language)[0] ?? "",
  );
  const [runs = "", edit = ""] = blocks("playgrounds.md", "### Only a Run button", "html");
  const alone = (part: string) => blocks("playgrounds.md", `### Only an ${part}`, "html")[0] ?? "";
  const look = blocks("styling.md", "## Adding a stylesheet", "js")[1] ?? "";
  await serveFile(page, `${FULL}/slider.js`, "text/javascript", sliderScript as string);
  await serveFile(page, `${FULL}/pick.js`, "text/javascript", ownScript as string);
  await serveFile(page, `${FULL}/look.js`, "text/javascript", look);
  await servePage(
    page,
    `${FULL}/recipes.html`,
    [
      '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>recipes</title>',
      '<link rel="stylesheet" href="/element/static.css">',
      '<script type="module" src="/element/define.js"></script>',
      '<script type="module" src="/look.js"></script></head><body><main>',
      slider,
      // The one line in the example's language that uses the file, in echo's words.
      files.replace("from shapes import area", "include shapes.py"),
      own?.replace('text = open("data.txt").read()', "include data.txt"),
      edit,
      `<div id="runs">${runs}</div><div id="edits">${alone("editor")}</div><div id="shows">${alone("output")}</div>`,
      "</main></body></html>",
    ].join("\n"),
  );
  await openPage(page, `${FULL}/recipes.html`);

  await test.step("a slider beside the program", async () => {
    await page.locator("#n").fill("7");
    await expect(page.locator("#sum")).toContainText("n = 7");
    // Two steps at once: the first run is ended, and the last one's text stands.
    await page.evaluate(() => {
      const slider = document.querySelector("#n") as HTMLInputElement;
      for (const value of ["8", "9"]) {
        slider.value = value;
        slider.dispatchEvent(new Event("input", { bubbles: true }));
      }
    });
    await expect(page.locator("#sum")).toContainText("n = 9");
  });

  await test.step("a file beside the code", async () => {
    const shapes = page.locator("#shapes");
    await expect(shapes.getByRole("group").getByText("shapes.py")).toBeVisible();
    await shapes.getByRole("button", { name: "Run" }).click();
    await expect(shapes.locator(".pg-output")).toContainText("[file shapes.py:");
    await expect(shapes.locator(".pg-output")).not.toContainText("no file");
  });

  await test.step("a file that the reader picks", async () => {
    const words = page.locator("#words");
    await words.getByRole("button", { name: "Run" }).click();
    await expect(words.locator(".pg-output")).toContainText("[file data.txt: 13]");
    const text = "from the reader's disk";
    await page
      .getByLabel("Your text")
      .setInputFiles({ name: "mine.csv", mimeType: "text/csv", buffer: Buffer.from(text) });
    // Above the code, folded, once it is the playground's.
    await words.getByRole("group").getByText("data.txt").click();
    await expect(words.getByText(text)).toBeVisible();
    await words.getByRole("button", { name: "Run" }).click();
    await expect(words.locator(".pg-output")).toContainText(`[file data.txt: ${text.length}]`);
  });

  await test.step("a button that brings the editor", async () => {
    await expect(page.locator("#example .cm-content")).toHaveCount(0);
    await page.locator("paidia-control").getByRole("button", { name: "Edit" }).click();
    await expect(page.locator("#example .cm-content")).toHaveAttribute("contenteditable", "true");
  });

  await test.step("only a Run button, only an editor, only an output (D228)", async () => {
    const [run, editor, output] = ["#runs", "#edits", "#shows"].map((id) => page.locator(id)) as [
      Locator,
      Locator,
      Locator,
    ];
    await expect(run.getByRole("button")).toHaveText([/^Run/]);
    await run.getByRole("button").click();
    await expect(run.locator(".pg-output")).toContainText("print(6 * 7)");
    await expect(run.locator(".cm-editor")).toHaveCount(0);

    await expect(editor.locator(".cm-content")).toContainText("print(6 * 7)");
    await expect(editor.locator(".cm-content")).toHaveAttribute("contenteditable", "true");
    await expect(editor.locator("button, .pg-toolbar, .pg-output")).toHaveCount(0);

    await output.getByRole("button", { name: "Run" }).click();
    await expect(output.locator("paidia-output")).toContainText("print(6 * 7)");
    await expect(output.locator("paidia-playground")).toBeHidden();
  });

  await test.step("a stylesheet for the inside", async () => {
    await expect(page.locator('#shapes .pg-tab[aria-selected="true"]')).toHaveCSS(
      "color",
      "rgb(255, 99, 71)",
    );
  });
});
