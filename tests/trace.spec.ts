/**
 * The steps of a run (docs/plan.md D198): the λ-calculus template's Reduction output on the `full`
 * and `basic` rungs, whose code marks the step's range; the slider's keys and what a screen reader
 * is told; and a page's own `<paidia-output>` with a trace of tables, whose height does not drop
 * from step to step. A part of the output draws the steps' states as memory cells (D271), of the `links` test package.
 *
 * Needs the built template (PLAYGROUND_PACKAGES, `hasPackage`).
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, test } from "@playwright/test";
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

test("an item that changes its kind while a view still loads shows what came last", async ({
  page: p,
}) => {
  const url = `${FULL}/trace-late.html`;
  await servePage(p, url, page("<paidia-output></paidia-output>"));
  await openPage(p, url);
  const shown = p.locator(".pg-trace-body .pg-item");
  const slider = p.getByRole("slider");
  const text = (data: string) => ({ kind: "text/plain", data });
  const code = (text: string) => ({
    kind: "application/vnd.playground.code+json",
    data: { language: "text", text },
  });
  const state = (name: string) => ({
    kind: "application/vnd.playground.state+json",
    data: { groups: [{ cells: [{ name, value: "" }] }] },
  });
  /** Goes through the steps while the script `view`, which draws the second one's items, is still on its way. */
  const through = async (view: string, ...steps: object[][]) => {
    let release = () => {};
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    const asked = p.waitForRequest(`**/chunks/${view}-*.js`);
    await p.route(`**/chunks/${view}-*.js`, async (route) => {
      await released;
      await route.continue();
    });
    await p.evaluate(
      ([id, steps]) => {
        const out = document.querySelector("paidia-output") as HTMLElement & { items: object[] };
        const data = { steps: steps.map((items) => ({ items })) };
        out.items = [{ id, kind: "application/vnd.playground.trace+json", data }];
      },
      [view, steps] as const,
    );
    await expect(shown).toHaveText(["first", view]);
    await slider.focus();
    for (const _ of steps.slice(1)) await p.keyboard.press("ArrowRight");
    await asked;
    release();
  };
  await test.step("a text", async () => {
    await through(
      "view-code",
      [text("first"), text("view-code")],
      [code("a"), code("b")],
      [text("last"), code("beside")],
    );
    await expect(shown).toHaveText(["last", "beside"]);
  });
  await test.step("the same kind again, which goes on changing", async () => {
    await through(
      "view-state",
      [text("first"), text("view-state")],
      [state("a"), state("b")],
      [text("c"), state("d")],
      [state("last"), state("beside")],
    );
    await expect(shown).toHaveText(["last", "beside"]);
    await p.getByRole("button", { name: "Back" }).click();
    await expect(shown).toHaveText(["c", "d"]);
    await p.getByRole("button", { name: "Next" }).click();
    await expect(shown).toHaveText(["last", "beside"]);
  });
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

test("a part with the view `cells` draws the same steps as memory cells, and shows the step that the list shows", {
  tag: "@cross-browser",
}, async ({ page: p }) => {
  const url = `${FULL}/trace-cells.html`;
  await servePage(
    p,
    url,
    page(
      '<paidia-playground id="p" language="links" base="/"><pre><code>states\nalpha</code></pre></paidia-playground><paidia-output id="w" for="p" output="run.diagram"></paidia-output>',
    ),
  );
  await p.setViewportSize({ width: 1100, height: 900 });
  await openPage(p, url);
  const [el, w] = [p.locator("#p"), p.locator("#w")];
  await el.getByRole("button", { name: /^Run/ }).click();
  const [registers, memory, places] = [0, 2, 3].map((i) => w.getByRole("list").nth(i)) as [
    Locator,
    Locator,
    Locator,
  ];
  await expect(registers).toBeVisible();
  const boxes = (list: Locator, of = ".pg-cell-box") =>
    list
      .locator(of)
      .evaluateAll((all) => all.map((one) => one.getBoundingClientRect().toJSON() as DOMRect));
  const lefts = async (list: Locator) => (await boxes(list)).map(({ left }) => Math.round(left));

  await test.step("a vector stands over its array, and half of one is half as long", async () => {
    const [vectors, array] = [await lefts(registers), await lefts(memory)];
    expect(vectors.slice(0, 8)).toEqual(array);
    expect(vectors.slice(8)).toEqual(array.slice(0, 4));
    expect(new Set((await boxes(memory)).map(({ top }) => top)).size).toBe(1);
    await expect(w.getByText("1 more, not used")).toBeVisible();
  });

  await test.step("a step in one is the step of the other, and the floor of the stack stays", async () => {
    // From the drawing's own top: the list above it grows.
    const floor = async () => {
      const top = (await w.boundingBox())?.y ?? 0;
      return Math.round(((await boxes(places)).at(-1)?.bottom ?? 0) - top);
    };
    const before = await floor();
    await el.getByRole("button", { name: "Next" }).click();
    await expect(w.locator(".pg-trace-place")).toHaveText("Step 2 of 2 two");
    await expect(w.getByRole("slider")).toHaveAttribute("aria-valuetext", "Step 2 of 2 two");
    await expect(places.getByRole("strong")).toHaveText("8");
    expect(await floor()).toBe(before);
    // Under the seventh box, at which the pointer now points.
    const mark = (await boxes(memory, ".pg-cell-marks"))[0] as DOMRect;
    expect(Math.round(mark.left)).toBe((await lefts(memory))[6]);
  });

  await test.step("a cell leads to its place in the code, by the keyboard too", async () => {
    await w.getByRole("button", { name: "Next" }).focus();
    await p.keyboard.press("Tab");
    const cell = w.getByRole("button", { name: "a+6" });
    await expect(cell).toBeFocused();
    await expect(cell).toHaveCSS("outline-width", "2px");
    await expect(el.locator(".cm-content .pg-linked")).toHaveText("alpha");
  });

  await test.step("where eight do not fit they are two rows of four, and nothing is cut", async () => {
    await p.setViewportSize({ width: 360, height: 900 });
    const tops = async () => (await boxes(memory)).map(({ top }) => Math.round(top));
    await expect.poll(async () => new Set(await tops()).size).toBe(2);
    const [first, ...rest] = await tops();
    expect(rest.slice(0, 4).map((top) => top === first)).toEqual([true, true, true, false]);
    const over = await w
      .locator(".pg-item-cells")
      .evaluate((root) => [
        root.scrollWidth - root.clientWidth,
        root.scrollHeight - root.clientHeight,
      ]);
    expect(over).toEqual([0, 0]);
    expect((await new AxeBuilder({ page: p }).include("#w").analyze()).violations).toEqual([]);
  });
});
