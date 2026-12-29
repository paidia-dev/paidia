/**
 * Stepping (docs/plan.md D95) on the steps test package, which checks a sentence at a time: the
 * step controls and their keys on the `basic` and `plain` rungs, the checked code, the checking
 * bar that moves nothing (D106), the goals view with its tags and their detail, what follows the
 * cursor, a foreign document that a key does not step but the reader's press does (D115), and no
 * step control on a package that does not step.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { drawnHosts } from "./drawn-hosts.ts";
import { FULL, servePage, openPage } from "./sites.ts";

test.use({ actionTimeout: 15_000 });

const CODE = "intro n.\nintro m.\nsimpl.\n";

/** A page of the test server: the playgrounds a test needs, with the default's own scripts. */
async function open(page: Page, body: string): Promise<void> {
  const html = [
    "<!doctype html>",
    '<html lang="en"><head><meta charset="utf-8"><title>Steps</title>',
    '<link rel="stylesheet" href="/element/static.css">',
    '<script type="module" src="/element/define.js"></script></head>',
    `<body><main>${body}</main></body></html>`,
  ].join("\n");
  await servePage(page, `${FULL}/steps.html`, html);
  await openPage(page, `${FULL}/steps.html`);
}

/** The end of the checked code, an offset of the reader's code; null while nobody steps. */
const checkedEnd = (el: Locator) =>
  el.evaluate(async (e) => {
    type Pg = { snapshot: { checked?: { to: number } } };
    const pg = await (e as unknown as { ready: Promise<Pg> }).ready;
    return pg.snapshot.checked?.to ?? null;
  });

test("the step controls and keys move the checked code on basic; the bar moves nothing; goals, tags and follow", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await page.addInitScript(() => {
    // Where the code's first line starts, in every frame while a checking bar is drawn.
    const seen = { armed: false, bars: 0, lefts: new Set<number>() };
    (window as unknown as { seen: typeof seen }).seen = seen;
    const deep = (root: ParentNode, selector: string): Element | null => {
      const found = root.querySelector(selector);
      if (found) return found;
      const hosts =
        root instanceof Element
          ? [root, ...root.querySelectorAll("*")]
          : [...root.querySelectorAll("*")];
      for (const el of hosts)
        if (el.shadowRoot) {
          const inner = deep(el.shadowRoot, selector);
          if (inner) return inner;
        }
      return null;
    };
    const tick = () => {
      const host = document.getElementById("s");
      const line = host && deep(host, ".cm-line");
      if (line && seen.armed) {
        seen.lefts.add(Math.round(line.getBoundingClientRect().left));
        if (host && deep(host, ".pg-checking-bar")) seen.bars++;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await open(
    page,
    `<paidia-playground id="s" language="steps" base="/" toolbar="step-back step step-to" follow-delay="100"><pre><code>${CODE}hold.\n</code></pre></paidia-playground>`,
  );
  const s = page.locator("#s");
  const content = s.locator(".cm-content");
  await expect(content).toBeVisible();

  await test.step("Step checks a sentence; the checking bar comes and goes and the code does not move", async () => {
    await page.evaluate(() => {
      (window as unknown as { seen: { armed: boolean } }).seen.armed = true;
    });
    await s.getByRole("button", { name: "Step", exact: true }).click();
    await expect.poll(() => checkedEnd(s)).toBe(8);
    await expect(s.locator(".cm-line .pg-checked")).toHaveText("intro n.");
    // Not the tint alone: a solid bar beside the checked line.
    await expect(s.locator(".pg-checked-bar")).toBeInViewport();
    // One tint under the checked text of the line that has the cursor.
    await expect(s.locator(".cm-activeLine", { has: s.page().locator(".pg-checked") })).toHaveCSS(
      "background-color",
      "rgba(0, 0, 0, 0)",
    );
    await s.getByRole("button", { name: "Step", exact: true }).click();
    await expect.poll(() => checkedEnd(s)).toBe(17);
    const seen = await page.evaluate(() => {
      const s = (window as unknown as { seen: { bars: number; lefts: Set<number> } }).seen;
      return { bars: s.bars, lefts: [...s.lefts] };
    });
    expect(seen.bars).toBeGreaterThan(0);
    expect(seen.lefts).toHaveLength(1);
    // The bar's column has no width of its own.
    await expect
      .poll(() => s.locator(".pg-checking-gutter").evaluate((g) => getComputedStyle(g).width))
      .toBe("0px");
  });

  await test.step("the keys step back, on and to the cursor; Escape leaves", async () => {
    await content.click();
    await page.keyboard.press("Alt+p");
    await expect.poll(() => checkedEnd(s)).toBe(8);
    await page.keyboard.press("Alt+n");
    await expect.poll(() => checkedEnd(s)).toBe(17);
    await s.locator(".cm-line", { hasText: "simpl." }).click();
    await page.keyboard.press("End");
    await page.keyboard.press("Alt+Enter");
    await expect.poll(() => checkedEnd(s)).toBe(24);
    await page.keyboard.press("Escape");
    await expect.poll(() => checkedEnd(s)).toBe(null);
    await expect(s.locator(".pg-checked")).toHaveCount(0);
  });

  await test.step("the goals follow the step position, then the cursor once it rests", async () => {
    await s.getByRole("button", { name: "Step", exact: true }).click();
    await expect(s.locator(".pg-item-goals")).toContainText("n : nat");
    const at = s.locator(".pg-item-text", { hasText: "asked at" });
    await expect(at).toHaveText("asked at line 0, character 8");
    await expect(at.locator(".pg-tag")).toHaveText("line");
    // Leaving, the goals follow the cursor again once it rests.
    await s.locator(".cm-line", { hasText: "intro m." }).click();
    await page.keyboard.press("End");
    await page.keyboard.press("Escape");
    await expect(at).toHaveText("asked at line 1, character 8");
    // On line 1 the text has no tags: the base draws it again, with no group.
    await expect(at.locator(".pg-tag")).toHaveCount(0);
    await expect(at).not.toHaveAttribute("role", "group");
  });

  await test.step("a tag's detail: after a rest, on a click, by key, axe, Go to definition, Escape", async () => {
    await s.getByRole("button", { name: "Step", exact: true }).click();
    await expect(s.locator(".pg-item-goals")).toContainText("n : nat");
    // Each tag is a button in a labelled group; the detail is a live region that stays.
    const group = s.getByRole("group", { name: "Terms with details" }).first();
    const nat = group.getByRole("button", { name: "nat", exact: true });
    // The goals' detail, found again if a new run draws the goals anew.
    const detail = s.locator(".pg-item-goals + .pg-tag-detail");
    await expect(detail).toBeAttached();
    await expect(detail).toBeEmpty();
    await expect
      .poll(
        async () => (await nat.getAttribute("aria-controls")) === (await detail.getAttribute("id")),
      )
      .toBe(true);
    await nat.hover();
    await expect(detail).toContainText("natural numbers");
    await expect(detail.locator("strong")).toHaveText("nat");
    // The link's host, once and in its own order: the words before it hold an override (D115).
    expect(await drawnHosts(detail)).toEqual(["(example.com)"]);
    await expect(nat).toHaveAttribute("aria-expanded", "true");
    // The key is taken: a dialog that holds the playground stays open.
    await page.evaluate(() =>
      addEventListener("keydown", (key) => Object.assign(window, { key }), {
        capture: true,
        once: true,
      }),
    );
    await page.keyboard.press("Escape");
    await expect(detail).toBeEmpty();
    expect(
      await page.evaluate(() => (window as unknown as { key: Event }).key.defaultPrevented),
    ).toBe(true);
    await expect(nat).toHaveAttribute("aria-expanded", "false");
    await page.mouse.move(0, 0);
    // A click, and a screen reader's Enter, which is a click: at once.
    await nat.click();
    await expect(detail).toContainText("natural numbers");
    await page.keyboard.press("Escape");
    await page.mouse.move(0, 0);
    // Not `dispatchEvent`: Playwright's Firefox crashes where the tool and then the page read
    // the same element's `aria-labelledby`, which finding a named group does.
    await nat.evaluate((tag: HTMLElement) => tag.click());
    await expect(detail).toContainText("natural numbers");
    await page.keyboard.press("Escape");
    // The tags are one tab stop; the arrows move between them; Enter asks at once.
    await nat.focus();
    await page.keyboard.press("ArrowRight");
    await expect(group.getByRole("button", { name: "sum", exact: true })).toBeFocused();
    await expect(group.locator('.pg-tag[tabindex="0"]')).toHaveCount(1);
    await page.keyboard.press("Home");
    await expect(nat).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(detail).toContainText("natural numbers");
    // The next item is as far from the detail as from an item; one that says nothing has no place at the end.
    const spaces = () =>
      s.locator(".pg-output").evaluate((pane) => {
        const boxes = (part: string) =>
          Array.from(pane.querySelectorAll(part), (e) => e.getBoundingClientRect());
        const [detail] = boxes(".pg-item-goals + .pg-tag-detail") as [DOMRect];
        const texts = boxes(".pg-item-text") as [DOMRect];
        const last = texts.at(-1) ?? detail;
        const end = pane.getBoundingClientRect().bottom;
        return [texts[0].top - detail.bottom, end - last.bottom].map(Math.round);
      });
    await expect.poll(spaces).toEqual([12, 12]);
    // WCAG 2.2 A and AA (axe-core, a test tool): the controls, the checked code, the goals, a
    // tag's detail. Before Go to definition: a linked range is a hover's, gone with the pointer.
    const { violations } = await new AxeBuilder({ page })
      .include("#s")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(" | ")}`)).toEqual(
      [],
    );
    await detail.getByRole("button", { name: "Go to definition" }).click();
    await expect(s.locator(".cm-line .pg-linked")).toHaveText("intro n.");
  });

  await test.step("in another page language the tags' groups are named again, an open detail closed", async () => {
    // The goals, and the tagged text that says where they were asked.
    const groups = s.locator('.pg-item[role="group"]');
    const english = s.getByRole("group", { name: "Terms with details", exact: true });
    await expect(english).toHaveCount(2);
    // The text's detail is in the old language's words: it closes.
    const said = s.locator(".pg-item-text + .pg-tag-detail");
    await s.locator(".pg-item-text").getByRole("button", { name: "line", exact: true }).click();
    await expect(said).toContainText("counted from 0");
    await s.evaluate((el) => el.setAttribute("lang", "en-XA"));
    await expect(english).toHaveCount(0);
    await expect(said).toBeEmpty();
    await expect(groups).toHaveCount(2);
    await expect(groups.first()).not.toHaveAttribute("aria-label", "Terms with details");
    await s.evaluate((el) => el.removeAttribute("lang"));
    await expect(english).toHaveCount(2);
  });
});

test("a term's detail is in sight in goals longer than their pane, and not over the term the keyboard is on (D224)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const code = Array.from({ length: 30 }, (_, i) => `intro v${i}.`).join("\n");
  await page.setViewportSize({ width: 1000, height: 1600 });
  await open(
    page,
    `<paidia-playground id="s" language="steps" base="/"><pre><code>${code}</code></pre></paidia-playground>`,
  );
  const s = page.locator("#s");
  await s.locator(".cm-content").click();
  await page.keyboard.press("Control+End");
  await page.keyboard.press("Alt+Enter");
  await expect(s.locator(".pg-item-goals")).toContainText("v29 : nat");
  const tags = s.locator(".pg-item-goals .pg-tag");
  const detail = s.locator(".pg-item-goals + .pg-tag-detail");
  await tags.first().click();
  await expect(detail).toContainText("natural numbers");
  await expect(detail).toBeInViewport({ ratio: 0.9 });
  await page.keyboard.press("Escape");
  /** The last term in sight, at the pane's lower edge. */
  const atEdge = () =>
    tags.evaluateAll((all) => {
      const pane = all[0]?.closest(".pg-output")?.getBoundingClientRect().bottom ?? 0;
      return all.findLastIndex((tag) => tag.getBoundingClientRect().bottom < pane - 2);
    });
  /** How far the term's lower edge is below the detail's upper edge, in px. */
  const under = async (term: Locator) => {
    const [its, over] = [await term.boundingBox(), await detail.boundingBox()];
    return (its?.y ?? 0) + (its?.height ?? 0) - (over?.y ?? 0);
  };
  const last = await atEdge();
  for (let i = 0; i < last; i++) await page.keyboard.press("ArrowDown");
  await expect(tags.nth(last)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(detail).toContainText("natural numbers");
  expect(await under(tags.nth(last))).toBeLessThanOrEqual(1);
  await page.keyboard.press("Escape");
  // The pointer cannot be given way to: the detail lies over its term. Escape closes it until the
  // pointer moves (WCAG 1.4.13); from the editor it also leaves stepping, and the goals are drawn again.
  await s.locator(".cm-content").focus();
  const pointed = tags.nth(await atEdge());
  await pointed.hover();
  await expect(detail).toContainText("natural numbers");
  expect(await under(pointed)).toBeGreaterThan(0);
  await page.keyboard.press("Escape");
  await expect(detail).toBeEmpty();
  // Longer than the rest that opens a detail.
  await page.waitForTimeout(1000);
  await expect(detail).toBeEmpty();
  await tags.first().hover();
  await expect(detail).toContainText("natural numbers");

  // After a press the pointer rests where it pressed, and the pane scrolls under it with each key past
  // its edge: what is shown is the detail of the term the keyboard is on, and one term is marked.
  await tags.nth(8).click();
  const shown = () =>
    tags.evaluateAll((all) => [
      all.findIndex((tag) => tag.matches(":focus")),
      ...all.flatMap((tag, i) => (tag.getAttribute("aria-expanded") === "true" ? [i] : [])),
    ]);
  await expect.poll(shown).toEqual([8, 8]);
  for (let i = 9; i <= 28; i++) {
    await page.keyboard.press("ArrowDown");
    // The rest that opens a detail, and what a browser says of the pointer after a scroll.
    if (i > 25) await page.waitForTimeout(600);
  }
  expect(await shown()).toEqual([28, 28]);
  await page.keyboard.press("Enter");
  await page.waitForTimeout(600);
  expect(await shown()).toEqual([28, 28]);
  // The pointer asks again once it moves.
  const middle = await tags.evaluateAll((all) => {
    const pane = ((all[0] as Element).closest(".pg-output") as Element).getBoundingClientRect();
    return all.findIndex((tag) => tag.getBoundingClientRect().top > pane.y + pane.height / 2);
  });
  await tags.nth(middle).hover();
  await expect.poll(shown).toEqual([28, middle]);
});

test("on plain the controls' keys step and the lines part draws the checked lines", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await open(
    page,
    `<paidia-playground id="p" language="steps" base="/" editor="plain" toolbar="step"><pre><code>${CODE}</code></pre></paidia-playground>`,
  );
  const p = page.locator("#p");
  const field = p.locator("textarea");
  await expect(field).toBeVisible();
  await field.focus();
  await page.keyboard.press("Alt+n");
  await expect.poll(() => checkedEnd(p)).toBe(8);
  await expect(p.locator(".pg-lines > .pg-checked")).toHaveCount(1);
  await p.getByRole("button", { name: "Step", exact: true }).click();
  await expect.poll(() => checkedEnd(p)).toBe(17);
  await expect(p.locator(".pg-lines > .pg-checked")).toHaveCount(2);
  // The field's text is as it was: Alt+N typed nothing.
  await expect(field).toHaveValue(CODE.trimEnd());
  // Escape stays the field's (D120); Step back, twice, checks none of the code again.
  await field.focus();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Alt+p");
  await expect.poll(() => checkedEnd(p)).toBe(8);
  await page.keyboard.press("Alt+p");
  await expect.poll(() => checkedEnd(p)).toBe(0);
  await expect(p.locator(".pg-lines > .pg-checked")).toHaveCount(0);
});

test("a foreign document steps on the reader's press of Step, never on a key; its goals on Run (D115)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await open(
    page,
    '<paidia-playground id="f" language="steps" base="/" toolbar="run step"><pre><code>x</code></pre></paidia-playground>' +
      '<paidia-playground id="e" language="echo" base="/" toolbar="run step-back step step-to"><pre><code>x</code></pre></paidia-playground>',
  );
  const f = page.locator("#f");
  await f.evaluate(async (e, code) => {
    type Pg = { ready: Promise<void>; loadText(t: string, o: { provenance: "foreign" }): void };
    const pg = await (e as unknown as { ready: Promise<Pg> }).ready;
    await pg.ready;
    pg.loadText(code, { provenance: "foreign" });
  }, CODE);
  await expect(f.locator(".cm-content")).toContainText("intro m.");
  await f.locator(".cm-content").click();
  // Alt+N, and Alt+Enter at the end of the code: keys in the editor, on no control.
  await page.keyboard.press("Alt+n");
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.press("Alt+Enter");
  await page.waitForTimeout(500);
  expect(await checkedEnd(f)).toBe(null);
  await f.getByRole("button", { name: "Step", exact: true }).click();
  await expect.poll(() => checkedEnd(f)).toBe(8);
  // A step admits a check, not a run: the goals that follow it wait for the reader's Run.
  await page.waitForTimeout(500);
  await expect(f.locator(".pg-item-goals")).toHaveCount(0);
  await f.locator(".pg-run").click();
  await expect(f.locator(".pg-item-goals")).toContainText("n : nat");
  // The step controls' chunk is in (#f's Step): a package that declares no steps has none once it
  // is loaded, as Format without a server.
  const echo = page.locator("#e");
  await expect(echo.locator(".pg-run")).toBeEnabled();
  await expect(echo.getByRole("button", { name: /^Step/ })).toHaveCount(0);
});
