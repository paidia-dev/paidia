/**
 * The editor's language-server features on the model's session, the only client
 * (docs/plan.md D85, D114): diagnostics, hover, completion, signature help, semantic
 * tokens and inlay hints.
 */
import { expect, test } from "@playwright/test";
import { FULL } from "./sites.ts";

test("the editor shows diagnostics, hover, completion, signature help, tokens and hints", async ({
  page,
  browserName,
}) => {
  await page.goto(`${FULL}/`);
  await expect(page.locator("html[data-ready=true]")).toBeAttached();
  await page.evaluate(() => window.harness.load("echo"));
  await page.evaluate(() =>
    window.harness.editor("echo", "playground:///s/main.echo", "Echo keys\n!wrong"),
  );
  const editor = page.locator("#editor-echo");

  // Diagnostics, drawn as plain underlines (no data: image).
  await expect(editor.locator(".cm-lintRange-error")).toHaveCount(1);
  // A capitalised word is a type, which only the server says.
  await expect(editor.locator(".pg-t-type").first()).toHaveText("Echo");
  // The server's inlay hint: the line's length after it.
  await expect(editor.locator(".pg-inlay-hint").first()).toHaveText(": 9");

  // Hover with a real pointer (WebKit's headless pointer does not reach the editor's hover
  // handler in the check's sandbox; its hover text is covered by access.spec.ts and the harness).
  if (browserName !== "webkit")
    await expect(async () => {
      await editor
        .locator(".cm-line")
        .first()
        .hover({ position: { x: 20, y: 8 } });
      await page.mouse.move(24, 0, { steps: 1 });
      await editor
        .locator(".cm-line")
        .first()
        .hover({ position: { x: 22, y: 8 } });
      await expect(editor.locator(".cm-tooltip-hover")).toContainText(/echo: \d+ characters/, {
        timeout: 2000,
      });
    }).toPass({ timeout: 15000 });

  // Completion filters the server's list by the word typed.
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("\nsh");
  const options = editor.locator(".cm-tooltip-autocomplete li");
  // The list opens by itself as the word is typed; Control+Space asks for it where it did not.
  await expect(async () => {
    if ((await options.count()) === 0) await page.keyboard.press("Control+Space");
    await expect(options).toContainText("shout", { timeout: 1500 });
  }).toPass({ timeout: 15000 });
  await page.waitForTimeout(200); // the list ignores Enter for a moment after it opens
  await page.keyboard.press("Enter");
  await expect(editor.locator(".cm-line").last()).toHaveText("shout");

  // Signature help, by its key.
  await page.keyboard.press("ControlOrMeta+Shift+Space");
  await expect(editor.locator(".cm-lsp-signature-tooltip")).toContainText("echo(text)");
  await page.keyboard.press("Escape");
  await expect(editor.locator(".cm-lsp-signature-tooltip")).toHaveCount(0);

  // Typing moves the diagnostics with the text: the bang line stays marked after an insert above it.
  await page.keyboard.press("ControlOrMeta+Home");
  await page.keyboard.type("new line\n");
  await expect(editor.locator(".cm-lintRange-error")).toHaveCount(1);
  await expect
    .poll(() => editor.locator(".cm-lintRange-error").evaluate((el) => el.textContent))
    .toBe("!wrong");
});

test("session: a reader's page reaches the session's hover through the harness, and Run sees the typed text", async ({
  page,
}) => {
  await page.goto(`${FULL}/`);
  await expect(page.locator("html[data-ready=true]")).toBeAttached();
  await page.evaluate(() => window.harness.load("echo"));
  await page.evaluate(() => window.harness.editor("echo", "playground:///s2/main.echo", "abc"));
  const editor = page.locator("#editor-echo");
  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("def");
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(editor).toHaveAttribute("data-ran", /abcdef/);
  const hover = await page.evaluate(() =>
    window.harness.hover("echo", "playground:///s2/main.echo", 0, 1),
  );
  expect(JSON.stringify(hover)).toContain("echo: 6 characters");
});
