/**
 * An exercise's hints and solution (docs/plan.md D172) in real browsers: `<template data-hint>` and
 * `<template data-solution>` give the playground a row of two controls below the code (that it moves
 * nothing is in `narrow.spec.ts`); a hint is said once and focus stays on its button; the solution is drawn as the lines it changes, replaces the code in one undo step and is taken back
 * by the same button; Reset hides them. The feature's rules are in `core/model/model.test.ts`.
 *
 * And what the page's tests and `live` do in one (D193): Check runs `<template data-tests>` alone and
 * says what came out, an edit takes it back; an output that `live` names runs again at the reader's
 * pause, after their own press, and never on a link's program.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { FULL, openPage, servePage, shareLink } from "./sites.ts";

const HELP = [
  "<template data-hint>\n    Read **line `two`**.\n\n    [Twice](https://example.com/twice).\n  </template>",
  "<template data-hint>Change it.</template>",
  "<template data-solution>\n    echo one\n    echo 2\n  </template>",
].join("");

const playground = (attributes: string, help: string) =>
  [
    `<paidia-playground language="echo" base="/" ${attributes}>`,
    "<pre><code>echo one\necho two</code></pre>",
    help,
    "</paidia-playground>",
  ].join("");

const page = (body: string, lang = "en", head = "") =>
  [
    "<!doctype html>",
    `<html lang="${lang}"><head><meta charset="utf-8"><title>exercise</title>`,
    '<link rel="stylesheet" href="/element/static.css">',
    head,
    '<script type="module" src="/element/define.js"></script>',
    `</head><body><main>${body}</main></body></html>`,
  ].join("");

/** Opens a page of one playground, and gives what the tests read of it. */
async function open(p: Page, attributes = "", help = HELP, hash = "") {
  const body = page(playground(`id="p" ${attributes}`, help));
  await servePage(p, `${FULL}/exercise.html`, body);
  await openPage(p, `${FULL}/exercise.html${hash}`);
  const el = p.locator("#p");
  // The editor is there: CodeMirror's, or the text field of `plain`.
  await expect(el.getByRole("textbox").first()).toBeVisible();
  return {
    el,
    code: el.locator(".cm-content"),
    hint: el.getByRole("button", { name: /^Hint/ }),
    solution: el.getByRole("button", { name: "Solution", exact: true }),
    region: el.getByRole("group", { name: "Hints and solution" }),
    said: el.locator('span.pg-sr[role="status"]'),
    items: el.getByRole("listitem"),
    diff: el.getByRole("group", { name: "Solution", exact: true }),
    box: () => el.locator(".pg-editor").boundingBox(),
  };
}

/** What the page's script does to the element or its model. */
const act = (p: Page, source: string) =>
  p.evaluate(
    (body) => new Function("el", `return (${body})`)(document.getElementById("p")),
    source,
  );

/** The changes the page hears, by who made them, and the element's `input` events. */
const told = (p: Page) => p.evaluate(() => (window as unknown as { told: string[] }).told);
const listen = (p: Page) =>
  act(
    p,
    `(window.told = [],
      el.addEventListener("playground-change", (e) => window.told.push(e.detail.by + ":" + e.detail.code)),
      el.addEventListener("input", () => window.told.push("input")),
      undefined)`,
  );

test("hints open below the code, one a press, each said once, with focus kept on the button", {
  tag: "@cross-browser",
}, async ({ page: p }) => {
  const { el, hint, solution, region, items, diff, said, box } = await open(p);
  await expect(hint).toHaveText(/Hint\s*\(2 left\)/);
  await expect(solution).toHaveAttribute("aria-pressed", "false");
  // The row is the region's first line, right below the code.
  await expect(region.getByRole("button")).toHaveCount(2);
  const before = await box();
  expect((await region.boundingBox())?.y).toBe((before?.y ?? 0) + (before?.height ?? 0));

  await hint.focus();
  await p.keyboard.press("Enter");
  // The page's Markdown, read as a note's is; a screen reader is told its words.
  await expect(items).toHaveText([/^Read line two\.\s+Twice \(example\.com\)\.\s*$/]);
  await expect(items.locator("strong code")).toHaveText("two");
  await expect(items.getByRole("link", { name: "Twice" })).toHaveAttribute(
    "rel",
    "noopener noreferrer",
  );
  await expect(said).toHaveText("Hint 1: Read line two.\n\nTwice.");
  await expect(hint).toHaveText(/\(1 left\)/);
  await expect(hint).toBeFocused();
  expect(await box()).toEqual(before);

  await p.keyboard.press("Enter");
  await expect(items).toHaveCount(2);
  await expect(said).toHaveText("Hint 2: Change it.");
  // None is left: the button says so and keeps the focus, also at a press of the mouse.
  await expect(hint).toHaveText(/\(0 left\)/);
  await expect(hint).toHaveAttribute("aria-disabled", "true");
  await p.keyboard.press("Enter");
  await expect(hint).toBeFocused();
  await expect(items).toHaveCount(2);
  await solution.click();
  await hint.click({ force: true });
  await expect(hint).toBeFocused();
  // Another view of the reader's says nothing of a hint again.
  await expect(said).toHaveText("Hint 2: Change it.");
  expect(await box()).toEqual(before);
  const { violations } = await new AxeBuilder({ page: p })
    .include("#p")
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(violations.map((v) => v.id)).toEqual([]);

  // Reset hides them, and its undo shows them again.
  await el.getByRole("button", { name: "Reset" }).click();
  await expect(items).toHaveCount(0);
  await expect(diff).toHaveCount(0);
  await expect(hint).toHaveText(/\(2 left\)/);
  await act(p, "el.playground.undoReset()");
  await expect(items).toHaveCount(2);
  await expect(solution).toHaveAttribute("aria-pressed", "true");
  // The same hint, closed by the page's new list, is said again.
  await act(p, "(el.hints = ['Change it.'])");
  await hint.click();
  await expect(said).toHaveText("Hint 1: Change it.");
  await act(p, "(el.hints = ['Change it.', 'More.'])");
  await expect(said).toHaveText("");
});

test("a press is said once, when it is made: a hint, an example, and that the code was replaced or is back", {
  tag: "@cross-browser",
}, async ({ page: p }) => {
  const { el, hint, solution, region, said } = await open(
    p,
    'toolbar="run reset undo-reset examples hint solution"',
  );
  await act(p, "(el.examples = [{ id: 'one', label: 'one', code: 'echo 1' }], undefined)");
  await said.evaluate((live) => {
    const log: string[] = [];
    Object.assign(window, { log });
    // Each change of the region, as a screen reader is told it.
    new MutationObserver(() => {
      if (live.textContent) log.push(live.textContent.replaceAll(/\s+/g, " "));
    }).observe(live, { childList: true, characterData: true, subtree: true });
  });
  const log = () => p.evaluate(() => (window as unknown as { log: string[] }).log.splice(0));
  const reset = el.locator(".pg-reset");
  const editor = el.getByRole("textbox").first();
  const press = async (button: Locator) => {
    // What a double click would do is waited out (D171).
    await p.waitForTimeout(600);
    await button.click();
  };

  await press(hint);
  await expect.poll(log).toEqual(["Hint 1: Read line two. Twice."]);
  await editor.press("ControlOrMeta+End");
  await p.keyboard.type("!");
  await press(reset);
  await expect.poll(log).toEqual(["The code was reset. This can be undone."]);
  await press(reset);
  await expect.poll(log).toEqual(["The earlier code is back."]);
  await press(solution);
  await press(region.getByRole("button", { name: "Use the solution" }));
  await expect(region.getByRole("status")).toHaveText("The code was replaced. This can be undone.");
  await press(region.getByRole("button", { name: "Undo", exact: true }));
  // Typing, the solution and what came back with the Reset said nothing here.
  await expect.poll(log).toEqual(["The earlier code is back."]);
  const choose = async () => {
    await press(el.locator(".pg-examples"));
    await press(el.getByRole("menuitem", { name: "one" }));
  };
  await choose();
  await expect.poll(log).toEqual(["The code was replaced. This can be undone."]);
  // The code is the example's already.
  await choose();
  await act(p, "(el.value = 'mine', el.editor = 'plain', undefined)");
  await expect(el.locator("textarea")).toBeVisible();
  expect(await log()).toEqual([]);
  // The text field has no Undo for it.
  await choose();
  await expect.poll(log).toEqual(["The code was replaced."]);
});

test("the solution is the lines it changes in the reader's code, and the button that puts it there takes it back", {
  tag: "@cross-browser",
}, async ({ page: p }) => {
  for (const rung of ["full", "plain"]) {
    const { el, solution, region, diff, box } = await open(p, `editor="${rung}"`);
    const value = () => act(p, "el.value");
    await listen(p);
    const editor = el.getByRole("textbox").first();
    await editor.press("ControlOrMeta+End");
    await p.keyboard.type("!");
    const before = await box();
    await solution.click();
    await expect(diff.locator("ins")).toHaveText(["echo 2"]);
    await expect(diff.locator("del")).toHaveText(["echo two!"]);
    await expect(diff.locator(".pg-diff-sign")).toHaveText([" ", "-", "+"]);
    expect(await box()).toEqual(before);

    // One button in one box, which keeps the focus.
    const use = region.getByRole("button", { name: "Use the solution" });
    const undo = region.getByRole("button", { name: "Undo", exact: true });
    const wide = await use.boundingBox();
    // A key held down presses once (D171), and what follows waits out a double click.
    const turned = () => p.waitForTimeout(600);
    await use.focus();
    await p.keyboard.down("Enter");
    await expect(undo).toBeVisible();
    await turned();
    await p.keyboard.down("Enter");
    await p.keyboard.up("Enter");
    await expect.poll(value).toBe("echo one\necho 2");
    await expect(region.getByRole("status")).toHaveText(
      "The code was replaced. This can be undone.",
    );
    await expect(diff.locator("ins, del")).toHaveCount(0);
    await expect(undo).toBeVisible();
    expect((await undo.boundingBox())?.width).toBe(wide?.width);
    // A run does not take the way back away.
    await el.getByRole("button", { name: /^Run/ }).click();
    await expect(el.locator(".pg-output")).toContainText("2");
    await undo.click();
    await expect(use).toBeVisible();
    await expect.poll(value).toBe("echo one\necho two!");
    await expect(diff.locator("ins")).toHaveText(["echo 2"]);
    // An edit does.
    await turned();
    // The button turns once the press is over (D106): a key came into it.
    await use.hover();
    await p.mouse.down();
    await use.press("Enter");
    await expect.poll(value).toBe("echo one\necho 2");
    await expect(use).toBeVisible();
    await p.mouse.up();
    await expect(undo).toBeVisible();
    await editor.press("ControlOrMeta+End");
    await p.keyboard.type("?");
    await expect(use).toBeVisible();
    // The page hears what the reader pressed for as their change, a Reset too, and its own not so.
    const heard = [
      ...["echo two!", "echo 2", "echo two!", "echo 2", "echo 2?"],
      ...["echo two", "echo 2?"],
    ].flatMap((line) => [`reader:echo one\n${line}`, "input"]);
    await el.getByRole("button", { name: "Reset", exact: true }).click();
    await turned();
    await el.getByRole("button", { name: "Undo reset" }).click();
    await expect.poll(() => told(p)).toEqual(heard);
    await act(p, "el.reset()");
    await expect.poll(async () => (await told(p)).at(-1)).toBe("site:echo one\necho two");
    // It closed with the Reset, and the toggle closes it.
    await expect(diff).toHaveCount(0);
    await solution.click();
    await expect(diff.locator("ins")).toHaveCount(1);
    await solution.click();
    await expect(diff).toHaveCount(0);
  }
});

test("a reload finds what the reader wrote, not the solution nobody edited", {
  tag: "@cross-browser",
}, async ({ page: p }) => {
  const { el, code, solution } = await open(p, 'storage="local"');
  await code.press("ControlOrMeta+End");
  await p.keyboard.type("!");
  await solution.click();
  await el.getByRole("button", { name: "Use the solution" }).click();
  await expect(code).toContainText("echo 2");
  await p.reload();
  await expect(code.locator(".cm-line")).toHaveText(["echo one", "echo two!"]);
});

test("what a press opened is scrolled into the window, and nothing a script opened", async ({
  page: p,
}) => {
  await p.setViewportSize({ width: 700, height: 400 });
  const long = "echo a\n".repeat(30);
  const { el, hint, solution, items, diff, code } = await open(p);
  await act(p, `el.value = ${JSON.stringify(long)}`);
  await expect(code.locator(".cm-line").first()).toHaveText("echo a");
  await hint.evaluate((b) => b.scrollIntoView({ block: "end", behavior: "instant" }));
  const y = () => p.evaluate(() => scrollY);
  const at = await y();
  // A script of the page's, with no press behind it: the driver's own calls count as one.
  const active = (value?: boolean) =>
    p.evaluate((isActive) => {
      if (isActive === undefined) Reflect.deleteProperty(navigator, "userActivation");
      else
        Object.defineProperty(navigator, "userActivation", {
          value: { isActive },
          configurable: true,
        });
    }, value);
  await active(false);
  await act(p, "el.playground.feature('hints').then((h) => h.next())");
  await expect(items).toHaveCount(1);
  expect(await y()).toBe(at);
  await active();
  await hint.focus();
  await p.keyboard.press("Enter");
  await expect(items.last()).toBeInViewport({ ratio: 1 });
  await solution.press("Enter");
  await expect(diff.locator(".pg-diff-line").first()).toBeInViewport();
  await expect(el.getByRole("button", { name: "Use the solution" })).toBeVisible();
});

test("a pressed control looks pressed, and paper has what is open without a button of it", async ({
  page: p,
}) => {
  const { hint, solution, region, items, diff } = await open(p);
  const ring = () => solution.evaluate((e) => getComputedStyle(e).borderTopColor);
  const none = await ring();
  await hint.click();
  await solution.click();
  await expect(diff).toBeVisible();
  await expect.poll(ring).not.toBe(none);
  await p.emulateMedia({ media: "print" });
  await expect(region.getByRole("button")).toHaveCount(0);
  await expect(items).toBeVisible();
  await expect(diff).toBeVisible();
});

test("a link's program stays foreign with the solution in it, and still runs on a press alone", async ({
  page: p,
}) => {
  const link = `#${shareLink("p", "echo from a link")}`;
  const { el, code, solution, region } = await open(p, "share", HELP, link);
  await expect(code).toContainText("echo from a link");
  await solution.click();
  await region.getByRole("button", { name: "Use the solution" }).click();
  await expect(code.locator(".cm-line")).toHaveText(["echo one", "echo 2"]);
  expect(await act(p, "el.playground.provenance")).toBe("foreign");
  expect(await act(p, "el.run().then(() => 'ran', (e) => e.code)")).toBe("foreign-code");
  await el.getByRole("button", { name: /^Run/ }).click();
  await expect(el.locator(".pg-output")).toContainText("one");
});

test("a long program from a link is not compared line by line", async ({ page: p }) => {
  const link = `#${shareLink("p", "\n".repeat(20_000))}`;
  const { code, solution, region, diff } = await open(p, "share", HELP, link);
  await solution.click();
  await expect(diff.locator(".pg-diff-line")).toHaveText([/echo one$/, /echo 2$/]);
  await expect(diff.locator("ins, del")).toHaveCount(0);
  await expect(region.getByRole("status")).toHaveText("");
  await region.getByRole("button", { name: "Use the solution" }).click();
  await expect(code.locator(".cm-line")).toHaveText(["echo one", "echo 2"]);
  await expect(region.getByRole("status")).toHaveText("The code was replaced. This can be undone.");
});

test("a toolbar the page set has them where it names them; without any, no chunk is fetched; a changed template counts", async ({
  page: p,
}) => {
  const asked: string[] = [];
  p.on("request", (request) => asked.push(new URL(request.url()).pathname));
  const fetched = () => asked.filter((path) => /\/(hints|hints-region|exercise)-/.test(path));
  const none = await open(p, "", "");
  await expect(none.el.getByRole("button", { name: /^Run/ })).toBeVisible();
  await p.waitForLoadState("networkidle");
  await expect(none.region).toHaveCount(0);
  expect(fetched()).toEqual([]);

  // Set later, as a framework's prop: the row comes then.
  await act(p, "el.hints = ['Late.']");
  await none.hint.click();
  await expect(none.items).toHaveText(["Late."]);
  await expect(none.solution).toHaveCount(0);

  const named = await open(p, 'toolbar="hint run"');
  await expect(
    named.el.locator(".pg-toolbar").getByRole("button", { name: /^Hint/ }),
  ).toBeVisible();
  await expect(named.solution).toHaveCount(0);
  await expect(named.region).toHaveCount(0);
  await named.hint.click();
  await expect(named.region.getByRole("listitem")).toHaveCount(1);
  await expect(named.region.getByRole("button")).toHaveCount(0);
  // The page's new text starts closed.
  await act(p, "el.querySelector('template[data-hint]').innerHTML = 'Other.'");
  await expect(named.region).toHaveCount(0);
  await named.hint.click();
  await expect(named.region.getByRole("listitem")).toHaveText(["Other."]);

  // A list that adds to the stock toolbar keeps Check and the row; `none` has no control at all (D228).
  const buttons = (el: Locator) => el.locator(".pg-toolbar").getByRole("button");
  const more = await open(p, 'toolbar="default copy"', `${HELP}${TESTS}`);
  await expect(buttons(more.el)).toHaveText([/^Run/, /^Check/, /^Reset/, /^Copy/]);
  await expect(more.region.getByRole("button")).toHaveCount(2);
  const bare = await open(p, 'toolbar="none"', `${HELP}${TESTS}`);
  await expect(bare.el.locator(".cm-content")).toBeVisible();
  await expect(bare.el.getByRole("button")).toHaveCount(0);
});

const TESTS =
  "<template data-tests>\n    echo one\n    echo 2\n    skip echo 3: too slow\n  </template>";

test("Check runs the page's tests and nothing else, says how many passed, and an edit takes it back (D193)", {
  tag: "@cross-browser",
}, async ({ page: p }) => {
  const asked: string[] = [];
  p.on("request", (request) => asked.push(new URL(request.url()).pathname));
  const plain = await open(p, "", "");
  await expect(plain.el.getByRole("tab", { name: "Output" })).toBeVisible();
  await expect(plain.el.getByRole("tab", { name: "Tests" })).toHaveCount(0);
  await expect(plain.el.getByRole("button", { name: "Check" })).toHaveCount(0);
  await p.waitForLoadState("networkidle");
  expect(asked.filter((path) => /\/checks?-/.test(path))).toEqual([]);

  const { el, code, said } = await open(p, "", TESTS);
  const check = el.locator(".pg-check");
  // As Run does, until the engine is there.
  await expect(check).toHaveAccessibleName(/^Check: downloads Echo, /);
  await expect(check).toHaveText(/^Check \(.+B\)$/);
  const passed = () => el.evaluate((e) => e.matches(":state(passed)"));
  await act(
    p,
    `(window.told = [], el.addEventListener("playground-items", ({ detail }) =>
      detail.final && window.told.push(detail.output + ":" + JSON.stringify(detail.checks?.ok))), undefined)`,
  );
  await el.getByRole("tab", { name: "Tests" }).click();
  await expect(el.getByRole("tabpanel")).toHaveText("Press Check.");
  await el.getByRole("tab", { name: "Output" }).click();
  await check.focus();
  await p.keyboard.press("Enter");
  // The press shows its tab, and keeps the focus.
  await expect(el.getByRole("tab", { name: "Tests" })).toHaveAttribute("aria-selected", "true");
  await expect(said).toHaveText("Tests passed: 1 of 2.");
  await expect(check).toBeFocused();
  await expect(el.getByRole("tabpanel")).toContainText("Failed: prints echo 2");
  // A skipped test says so to every reader, and counts for nothing (D237).
  await expect(el.locator(".pg-skip")).toHaveText(/Skipped: echo 3\s*too slow$/);
  await expect(el.locator(".pg-skip").getByText("Skipped:")).toBeVisible();
  expect(await passed()).toBe(false);

  await code.press("ControlOrMeta+End");
  await code.press("Enter");
  await p.keyboard.type("echo 2");
  await expect(said).toHaveText("");
  await check.click();
  await expect(said).toHaveText("Tests passed: 2 of 2.");
  expect(await passed()).toBe(true);
  // Run is for the output, and leaves what Check found.
  await el.getByRole("button", { name: /^Run/ }).click();
  await expect(el.getByRole("tab", { name: "Output" })).toHaveAttribute("aria-selected", "true");
  await expect(said).toHaveText("Finished.");
  expect(await passed()).toBe(true);
  expect(await told(p)).toEqual(["check:false", "check:true", "run:undefined"]);
  await code.press("x");
  await expect.poll(passed).toBe(false);
});

test("a Check whose tests are all skipped says no count (D237)", async ({ page: p }) => {
  const { el, said } = await open(p, "", "<template data-tests>skip echo 3: too slow</template>");
  await el.locator(".pg-check").click();
  await expect(el.locator(".pg-skip")).toHaveText(/Skipped: echo 3\s*too slow$/);
  await expect(said).toHaveText("Finished.");
  expect(await el.evaluate((e) => e.matches(":state(passed)"))).toBe(false);
});

test("an output that live names runs again at the reader's pause after their press, never a link's program (D193)", {
  tag: "@cross-browser",
}, async ({ page: p }) => {
  const { el, code, said } = await open(p, 'live="run"', "");
  const output = el.getByRole("tabpanel");
  const run = el.getByRole("button", { name: /^Run/ });
  await code.press("ControlOrMeta+End");
  await p.keyboard.type(" three");
  // Nothing runs before the reader's press.
  await p.waitForTimeout(1200);
  await expect(output).toHaveText("Press Run.");
  await run.click();
  await expect(output).toContainText("echo two three");
  await expect(said).toHaveText("Finished.");
  await code.press("ControlOrMeta+End");
  await p.keyboard.type(" four");
  await expect(output).toContainText("echo two three four");
  // Nothing is said into the typing.
  await expect(said).toHaveText("");
  await expect(output).toHaveAttribute("aria-live", "off");
  await expect(code).toBeFocused();

  // Another page, not the same one with another hash.
  await p.goto("about:blank");
  const link = `#${shareLink("p", "echo from a link")}`;
  const theirs = await open(p, 'share live="run"', "", link);
  await theirs.el.getByRole("button", { name: /^Run/ }).click();
  await expect(theirs.el.getByRole("tabpanel")).toContainText("echo from a link");
  await theirs.code.press("ControlOrMeta+End");
  await p.keyboard.type(" and more");
  await p.waitForTimeout(1500);
  await expect(theirs.el.getByRole("tabpanel")).not.toContainText("and more");
  expect(await act(p, "el.playground.state.stale.join()")).toBe("run");
});
