/**
 * A package's workers by role (docs/plan.md D113), in real frames: the `roles` test package
 * has one worker that serves `outputs` and one that serves `lsp`, and both list one shared
 * file. Run alone starts and downloads only the outputs worker; the language server joins
 * later without a second `initialize`, with the file already there; starting both together
 * fetches the shared file once. On a page the language server waits for the reader to turn to the
 * editor (D178).
 */
import { expect, type Page, test } from "@playwright/test";
import { FULL, openPage, servePage } from "./sites.ts";

const uri = "playground:///roles/main.roles";

/** The page, with a log of what `blobs/` served: each file's text. */
async function open(page: Page): Promise<string[]> {
  const bodies: string[] = [];
  page.on("response", (response) => {
    if (new URL(response.url()).pathname.startsWith("/blobs/"))
      void response.text().then((text) => bodies.push(text));
  });
  await openPage(page, `${FULL}/`);
  await expect(page.locator("html[data-ready=true]")).toBeAttached();
  await page.evaluate(() => window.harness.load("roles"));
  return bodies;
}

const settle = (page: Page) => page.waitForTimeout(500);

/** The model's, as this spec calls it. */
interface Loads {
  loadText(text: string, options: { provenance: "foreign" }): void;
}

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

/** A page with two playgrounds of the package, an engine each, and which workers' files it fetched. */
async function twoPlaygrounds(page: Page, attributes = "") {
  const fetched: string[] = [];
  let letGo = () => {};
  const gate = new Promise<void>((resolve) => {
    letGo = resolve;
  });
  await page.route("**/blobs/**", async (route) => {
    const response = await route.fetch();
    const [worker] = /roles-(outputs|lsp)/.exec(await response.text()) ?? [];
    if (worker) fetched.push(worker);
    if (worker === "roles-lsp") await gate;
    await route.fulfill({ response });
  });
  const one = (id: string) =>
    `<paidia-playground id="${id}" language="roles" base="/" scope="${id}" ${attributes}><pre><code>!one</code></pre></paidia-playground>`;
  await servePage(
    page,
    `${FULL}/turn.html`,
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>turn</title><script type="module" src="/element/define.js"></script></head><body><main>${one("a")}${one("b")}</main></body></html>`,
  );
  await openPage(page, `${FULL}/turn.html`);
  await expect(page.locator("#b .cm-editor")).toBeVisible();
  return { a: page.locator("#a"), b: page.locator("#b"), fetched, letGo };
}

test("the language server comes once the reader turns to the editor, and Run does not wait for it (D178)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const { a, b, fetched, letGo } = await twoPlaygrounds(page);

  // Run alone: the outputs' worker, and its label named that.
  const size = b.locator("[part~=run-size]");
  const alone = (await size.textContent()) ?? "";
  await a.locator(".pg-run").click();
  await expect(a.locator(".pg-output")).toContainText("from roles: !one");
  await settle(page);
  expect(fetched).toEqual(["roles-outputs"]);

  // Typing before the first Run starts nothing, and the label names both workers' files from then on.
  await b.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(" more");
  await settle(page);
  expect(fetched).toEqual(["roles-outputs"]);
  await expect(size).not.toHaveText(alone);
  // Then Run brings both; the output is there while the server's file is still on its way.
  await b.locator(".pg-run").click();
  await expect(b.locator(".pg-output")).toContainText("from roles: !one more");
  await expect.poll(() => fetched).toEqual(["roles-outputs", "roles-outputs", "roles-lsp"]);
  await expect(b.locator(".cm-lintRange-error")).toHaveCount(0);
  await expect(b.locator(".pg-indicator")).toHaveAccessibleName(/^Downloading .* 0%$/);

  // A pointer that rests on the code the reader ran is a turn too.
  const box = await a.locator(".cm-content").boundingBox();
  if (!box) throw new Error("no code");
  await page.mouse.move(box.x + 6, box.y + 6);
  await page.mouse.move(box.x + 12, box.y + 8);
  await expect.poll(() => fetched).toHaveLength(4);
  letGo();
  for (const pg of [a, b]) await expect(pg.locator(".cm-lintRange-error")).toHaveCount(1);

  // The run's output stayed, and another run reads what is typed now.
  await expect(b.locator(".pg-output")).toContainText("from roles: !one more");
  await b.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("!");
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(b.locator(".pg-output")).toContainText("from roles: !one more!");
});

test("a press on Format brings the server to a stranger's text the reader has not run; a script's does not (D178)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const { a, fetched, letGo } = await twoPlaygrounds(page, 'toolbar="run format"');
  letGo();
  const load = (text: string) =>
    a.evaluate(
      (el, t) =>
        (el as unknown as { playground: Loads }).playground.loadText(t, { provenance: "foreign" }),
      text,
    );
  await load("!first");
  await a.locator(".pg-run").click();
  await expect(a.locator(".pg-output")).toContainText("from roles: !first");
  await load("!theirs");
  const format = a.getByRole("button", { name: "Format" });
  await format.evaluate((button) => (button as HTMLButtonElement).click());
  await settle(page);
  expect(fetched).toEqual(["roles-outputs"]);
  await format.click();
  await expect(a.locator(".cm-lintRange-error")).toHaveText("!theirs");
  expect(fetched).toEqual(["roles-outputs", "roles-lsp"]);
  // It was checked, not run; and this server formats nothing, so its button goes.
  await expect(a.locator(".pg-output")).not.toContainText("theirs");
  await expect(format).toHaveCount(0);
});

for (const [typed, then, keys] of [
  [".", "", []],
  // Who asks for the list, or presses a modifier alone, still waits for it.
  [" dot", "", ["Control+Space", "Shift"]],
  // Back behind it: not where the typing left it.
  [" dot", ", unless the cursor moved", ["ArrowLeft", "ArrowRight"]],
  [" dot", ", unless the reader ran it since", ["ControlOrMeta+Enter"]],
  [" dot", ", unless Escape was pressed since", ["Escape"]],
] as const)
  test(`"${typed}" typed before the server is there is completed once it is${then} (D178)`, {
    tag: "@cross-browser",
  }, async ({ page }) => {
    const { a, fetched, letGo } = await twoPlaygrounds(page);
    await a.locator(".pg-run").click();
    await expect(a.locator(".pg-output")).toContainText("from roles: !one");
    await a.locator(".cm-content").click();
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.type(typed);
    for (const key of keys) await page.keyboard.press(key);
    await expect.poll(() => fetched).toContain("roles-lsp");
    letGo();
    await expect(a.locator(".cm-lintRange-error")).toHaveCount(1);
    await settle(page);
    const list = a.locator(".cm-tooltip-autocomplete");
    if (then) await expect(list).toHaveCount(0);
    else await expect(list).toContainText("dotted");
  });
