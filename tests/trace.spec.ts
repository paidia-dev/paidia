/**
 * The steps of a run (docs/plan.md D198): the λ-calculus template's Reduction output on the `full`
 * and `basic` rungs, whose code marks the step's range; the slider's keys and what a screen reader
 * is told; and a page's own `<paidia-output>` with a trace of tables, whose height does not drop
 * from step to step.
 *
 * Needs the built template (PLAYGROUND_PACKAGES, `hasPackage`).
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { FULL, hasPackage, openPage, servePage } from "./sites.ts";

test.use({ actionTimeout: 15_000 });

const page = (body: string) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>trace</title><link rel="stylesheet" href="/element/static.css"><script type="module" src="/element/define.js"></script></head><body><main>${body}<p id="after">After.</p></main></body></html>`;

for (const rung of ["full", "basic"])
  test(`editor="${rung}": a slider goes through the steps and marks the code`, {
    tag: "@cross-browser",
  }, async ({ page: p }) => {
    test.skip(!hasPackage("lambda-template"), "the template is not in the e2e directory");
    const url = `${FULL}/trace-${rung}.html`;
    await servePage(
      p,
      url,
      page(
        `<paidia-playground id="p" language="lambda-template" base="/" editor="${rung}"><pre><code>two = \\f. \\x. f (f x);\ntwo two</code></pre></paidia-playground>`,
      ),
    );
    await openPage(p, url);
    const el = p.locator("#p");
    await el.getByRole("button", { name: /^Run/ }).click();
    await el.getByRole("tab", { name: "Reduction" }).click();
    const slider = el.getByRole("slider", { name: "Steps" });
    await expect(slider).toHaveAttribute("max", "6");
    const place = el.locator(".pg-trace-place");
    const status = el.locator(".pg-trace-bar ~ .pg-sr[role=status]");
    const linked = el.locator(".cm-content .pg-linked");
    const after = async () => (await p.locator("#after").boundingBox())?.y;

    await test.step("the buttons move, and say the step", async () => {
      await expect(place).toContainText("Step 1 of 7");
      const top = await after();
      await el.getByRole("button", { name: "Next" }).click();
      await expect(place).toContainText("Step 2 of 7");
      await expect(slider).toHaveValue("1");
      await expect(status).toHaveText(/Step 2 of 7/);
      await expect(linked).toHaveText("two two");
      await el.getByRole("button", { name: "Back" }).click();
      await expect(place).toContainText("Step 1 of 7");
      await expect(el.getByRole("button", { name: "Back" })).toHaveAttribute(
        "aria-disabled",
        "true",
      );
      expect(await after()).toBe(top);
    });

    await test.step("the keys are the slider's own, and nothing takes one from the page", async () => {
      await p.evaluate(() => {
        const seen: boolean[] = [];
        window.addEventListener("keydown", (e) => seen.push(e.defaultPrevented));
        (window as unknown as { seen: boolean[] }).seen = seen;
      });
      await slider.focus();
      await p.keyboard.press("End");
      await expect(slider).toHaveValue("6");
      await expect(slider).toHaveAttribute("aria-valuetext", /^Step 7 of 7/);
      await p.keyboard.press("ArrowLeft");
      await expect(slider).toHaveAttribute("aria-valuetext", /^Step 6 of 7/);
      await p.keyboard.press("Home");
      await expect(place).toContainText("Step 1 of 7");
      expect(await p.evaluate(() => (window as unknown as { seen: boolean[] }).seen)).toEqual([
        false,
        false,
        false,
      ]);
    });

    await test.step("a drag says nothing until it is released", async () => {
      const before = await slider.getAttribute("aria-valuetext");
      const said = await status.textContent();
      await slider.evaluate((input: HTMLInputElement) => {
        for (const value of ["2", "3", "4"]) {
          input.value = value;
          input.dispatchEvent(new Event("input", { bubbles: true }));
        }
      });
      await expect(place).toContainText("Step 5 of 7");
      await expect(slider).toHaveAttribute("aria-valuetext", before ?? "");
      await expect(status).toHaveText(said ?? "");
      await slider.dispatchEvent("change");
      await expect(slider).toHaveAttribute("aria-valuetext", /^Step 5 of 7/);
    });

    await test.step("an edit of the code takes the mark away", async () => {
      await expect(linked).toHaveText("two two");
      await el.locator(".cm-content").click();
      await p.keyboard.press("Control+End");
      await p.keyboard.type(" ");
      await expect(linked).toHaveCount(0);
    });

    await test.step("it has no violations", async () => {
      expect((await new AxeBuilder({ page: p }).include("#p").analyze()).violations).toEqual([]);
    });
  });

test("a page's own trace: tables, the title as text, steps not sent, and a height that only grows", {
  tag: "@cross-browser",
}, async ({ page: p }) => {
  const url = `${FULL}/trace-output.html`;
  await servePage(p, url, page("<paidia-output></paidia-output>"));
  await openPage(p, url);
  const rows = (n: number) => Array.from({ length: n }, (_, i) => [`v${i}`, i] as [string, number]);
  const table = (n: number) => ({
    kind: "application/vnd.playground.table+json",
    data: { columns: ["name", "value"], rows: rows(n) },
  });
  await p.evaluate(
    (steps) => {
      const out = document.querySelector("paidia-output") as HTMLElement & { items: object[] };
      out.items = [
        {
          kind: "application/vnd.playground.trace+json",
          data: { steps, more: true },
        },
      ];
    },
    [
      { title: "<b>few</b>", items: [table(2)] },
      { items: [table(8), { kind: "text/plain", data: "two items" }] },
      { items: [table(1)] },
    ],
  );
  const out = p.locator("paidia-output");
  const slider = out.getByRole("slider");
  await expect(slider).toHaveAttribute("max", "2");
  await expect(out.locator(".pg-trace-place")).toHaveText("Step 1 of 3 <b>few</b>");
  await expect(out.locator(".pg-trace-body tbody tr")).toHaveCount(2);
  await expect(out.getByText("The run has more steps than these.")).toBeVisible();
  expect(await out.locator("b").count()).toBe(0);
  const after = async () => (await p.locator("#after").boundingBox())?.y ?? 0;
  const first = await after();
  await slider.focus();
  await p.keyboard.press("ArrowRight");
  await expect(out.locator(".pg-trace-body tbody tr")).toHaveCount(8);
  const tall = await after();
  expect(tall).toBeGreaterThan(first);
  // Two items of a step stand as far apart as two of a pane, and have their size.
  await expect(out.getByText("two items")).toHaveCSS("font-size", "14px");
  const [table8, words] = await out
    .locator(".pg-trace-body .pg-item")
    .evaluateAll((items) => items.map((item) => item.getBoundingClientRect().toJSON() as DOMRect));
  expect((words?.top ?? 0) - (table8?.bottom ?? 0)).toBeCloseTo(12, 0);
  await p.keyboard.press("ArrowRight");
  await expect(out.locator(".pg-trace-body tbody tr")).toHaveCount(1);
  await p.keyboard.press("Home");
  await expect(out.locator(".pg-trace-body tbody tr")).toHaveCount(2);
  expect(await after()).toBe(tall);
  // At another width the items lay out another way: what was seen at the old one is forgotten.
  await p.setViewportSize({ width: 500, height: 800 });
  await expect.poll(after).toBeLessThan(tall);
  expect((await new AxeBuilder({ page: p }).include("paidia-output").analyze()).violations).toEqual(
    [],
  );
});

test("it opens at `start`, and moves on with what comes in its place until the reader has chosen a step", async ({
  page: p,
}) => {
  const url = `${FULL}/trace-start.html`;
  await servePage(p, url, page("<paidia-output></paidia-output>"));
  await openPage(p, url);
  const place = p.locator(".pg-trace-place");
  /** So many steps, and the one it opens at. */
  const give = (count: number, start?: number) =>
    p.evaluate(
      ([count, start]) => {
        const out = document.querySelector("paidia-output") as HTMLElement & { items: object[] };
        const steps = Array.from({ length: count }, (_, i) => ({
          items: [{ kind: "text/plain", data: `solution ${i + 1}` }],
        }));
        out.items = [
          { id: "all", kind: "application/vnd.playground.trace+json", data: { steps, start } },
        ];
      },
      [count, start] as const,
    );
  await give(2, 1);
  await expect(place).toHaveText("Step 2 of 2");
  await expect(p.getByText("solution 2")).toBeVisible();
  await give(4, 3);
  await expect(place).toHaveText("Step 4 of 4");
  await p.getByRole("button", { name: "Back" }).click();
  await give(5, 4);
  await expect(place).toHaveText("Step 3 of 5");
  await expect(p.getByText("solution 3")).toBeVisible();
});

test("a state in a trace: what changed is told by weight and by what it was, and nothing below it moves", {
  tag: "@cross-browser",
}, async ({ page: p }) => {
  const url = `${FULL}/trace-state.html`;
  await servePage(p, url, page("<paidia-output></paidia-output>"));
  await openPage(p, url);
  await p.evaluate(() => {
    const at = (line: number) => ({ start: { line, character: 0 }, end: { line, character: 3 } });
    const step = (rax: object, stack: object[]) => ({
      items: [
        {
          kind: "application/vnd.playground.state+json",
          data: {
            groups: [
              {
                title: "Registers",
                cells: [
                  { name: "rax", ...rax },
                  { name: "rbx", value: "0" },
                ],
              },
              { title: "Stack", layout: "stack", cells: stack },
            ],
          },
        },
      ],
    });
    const back = { name: "0x7ff8", value: "0x401023", note: "fact+15", range: at(2) };
    const out = document.querySelector("paidia-output") as HTMLElement & { items: object[] };
    out.items = [
      {
        kind: "application/vnd.playground.trace+json",
        data: {
          steps: [
            step({ value: "3" }, [back]),
            step({ value: "9223372036854775807", was: "3".repeat(80) }, [
              { name: "0x7ff0", value: "3", was: null },
              back,
            ]),
          ],
        },
      },
    ];
  });
  const out = p.locator("paidia-output");
  const registers = out.getByRole("list").first();
  const cells = out.getByRole("listitem");
  await expect(cells).toHaveText(["rax3", "rbx0", "0x7ff80x401023fact+15"]);
  const place = async () => (await cells.nth(1).boundingBox())?.y;
  const before = await place();
  await out.getByRole("button", { name: "Next" }).click();
  await expect(registers.getByRole("strong")).toHaveText("9223372036854775807");
  await expect(registers.getByRole("deletion")).toHaveText("3".repeat(80));
  await expect(cells.nth(2)).toHaveText("0x7ff03");
  await expect(cells.nth(2)).toHaveClass(/pg-state-changed/);
  await expect(cells.nth(3)).not.toHaveClass(/pg-state-changed/);
  expect(await place()).toBe(before);
  expect((await new AxeBuilder({ page: p }).include("paidia-output").analyze()).violations).toEqual(
    [],
  );
});
