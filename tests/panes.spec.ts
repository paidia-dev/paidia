/**
 * Outputs as panes of their own (docs/plan.md D40): `<paidia-output>`
 * before and after its playground, with and without controls, styled on its
 * own; `tabs="none"` and a list of outputs on `<paidia-playground>`. An item in
 * a renderer frame gets the page's tokens where it is shown (D13, D140). Text that comes in
 * pieces is one block, whose nodes stay (D177). Parts of an output and groups of outputs (D174).
 */
import { expect, type Locator, test } from "@playwright/test";
import { FULL, openPage, serveFile, servePage } from "./sites.ts";

test("panes show a playground's outputs wherever they are, and run from their own button", async ({
  page,
}) => {
  await page.goto(`${FULL}/panes.html`);
  const p = page.locator("#p");
  const out = page.locator("#out");
  const lines = page.locator("#lines");

  // The playground shows no outputs itself; its toolbar and editor stay. Run says its key.
  await expect(p.locator(".cm-content")).toContainText('echo "pane"');
  await expect(p.locator(".pg-run")).toHaveAttribute("aria-keyshortcuts", "Control+Enter");
  await expect(p.locator(".pg-tabs")).toHaveCount(0);
  await expect(p.locator(".pg-output")).toHaveCount(0);

  // A pane with controls: the output's title and a Run button.
  await expect(out.locator(".pg-pane-title")).toHaveText("Output");
  await expect(out.locator(".pg-output")).toHaveAttribute("data-output", "run");
  await expect(out.locator(".pg-output")).toHaveAttribute("data-status", "idle");
  expect(await page.locator("iframe").count()).toBe(0);

  await out.locator(".pg-run").click();
  await expect(out.locator(".pg-output")).toContainText('echo "pane"');
  await expect(out.locator(".pg-output")).toHaveAttribute("data-status", "ok");
  expect(await out.evaluate((e) => e.matches(":state(ok)"))).toBe(true);

  // The pane placed before its playground shows a change-triggered output
  // once the engine runs; no tab had to be opened.
  await expect(lines.locator(".pg-item-table td").first()).toHaveText('echo "pane"');
  await expect(lines.locator(".pg-pane-toolbar")).toHaveCount(0);

  // The playground's own Run button fills the panes too.
  await p.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(" again");
  await p.locator(".pg-run").click();
  await expect(out.locator(".pg-output")).toContainText('echo "pane" again');
  await expect(lines.locator(".pg-item-table td").first()).toHaveText('echo "pane" again');

  // A pane with no `output` shows the playground's first output.
  const first = await p.evaluate(
    (e) =>
      (e as unknown as { playground: { outputs: { id: string }[] } }).playground.outputs[0]?.id,
  );
  await page.evaluate(() => {
    const pane = document.createElement("paidia-output");
    pane.id = "first";
    pane.setAttribute("for", "p");
    document.querySelector("main, body")?.append(pane);
  });
  const pane = page.locator("#first");
  await expect(pane.locator(".pg-output")).toHaveAttribute("data-output", first ?? "");
  await expect(pane.locator(".pg-output")).toContainText('echo "pane" again');
  expect(await pane.evaluate((e) => e.matches(":state(bound)"))).toBe(true);
});

test("a pane is styled on its own, and follows its playground out and back", async ({ page }) => {
  await page.goto(`${FULL}/panes.html`);
  const out = page.locator("#out");
  await expect(out.locator(".pg-pane-title")).toHaveText("Output");

  // A token set on one pane (through CSSOM: the page's policy has no inline styles).
  await out.evaluate((e) => (e as HTMLElement).style.setProperty("--pg-bg", "rgb(1, 2, 3)"));
  await expect(out.locator(".pg-pane")).toHaveCSS("background-color", "rgb(1, 2, 3)");
  await expect(page.locator("#lines .pg-pane")).not.toHaveCSS("background-color", "rgb(1, 2, 3)");

  // The playground leaves: the pane empties. It comes back: the pane shows it again.
  await page.evaluate(() => {
    const p = document.getElementById("p");
    p?.remove();
    (window as unknown as { kept: Element | null }).kept = p;
  });
  await expect(out.locator(".pg-pane")).toHaveCount(0);
  expect(await out.evaluate((e) => e.matches(":state(bound)"))).toBe(false);
  await page.evaluate(() => {
    const p = (window as unknown as { kept: Element }).kept;
    document.querySelector("main")?.append(p);
  });
  await expect(out.locator(".pg-pane-title")).toHaveText("Output");
});

test("outputs lists the tabs a playground shows", async ({ page }) => {
  await page.goto(`${FULL}/panes.html`);
  const q = page.locator("#q");
  await expect(q.locator(".pg-tab")).toHaveText(["Output", "Graph"]);
  await q.locator(".pg-run").click();
  await expect(q.locator(".pg-output")).toContainText('echo "q"');
  await q.evaluate((e) => e.setAttribute("tabs", "all"));
  await expect(q.locator(".pg-tab")).toHaveText(["Output", "Lines", "Graph", "Rich", "Session"]);
});

test("tabs follow the tabs pattern: one tab stop, arrow keys, panel named by its tab", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await page.goto(`${FULL}/panes.html`);
  const q = page.locator("#q");
  await q.evaluate((e) => e.setAttribute("tabs", "all"));
  const tabs = q.locator(".pg-tab");
  await expect(tabs).toHaveCount(5);
  await expect(tabs.nth(0)).toHaveAttribute("tabindex", "0");
  await expect(tabs.nth(1)).toHaveAttribute("tabindex", "-1");
  const panel = q.locator('[role="tabpanel"]');
  const first = await tabs.nth(0).getAttribute("id");
  await expect(panel).toHaveAttribute("aria-labelledby", first ?? "");
  await expect(tabs.nth(0)).toHaveAttribute(
    "aria-controls",
    (await panel.getAttribute("id")) ?? "",
  );

  await tabs.nth(0).focus();
  await page.keyboard.press("ArrowRight");
  await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true");
  await expect(tabs.nth(1)).toBeFocused();
  await expect(panel).toHaveAttribute(
    "aria-labelledby",
    (await tabs.nth(1).getAttribute("id")) ?? "",
  );
  await page.keyboard.press("End");
  await expect(tabs.nth(4)).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(tabs.nth(0)).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(tabs.nth(4)).toBeFocused();
});

test("a renderer frame gets the page's tokens where its item is shown, each at most 200 characters", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const long = "a".repeat(250);
  await serveFile(
    page,
    `${FULL}/tokens-test.css`,
    "text/css",
    `#p { --pg-accent: rgb(1, 2, 3); --pg-font: ${long}; }`,
  );
  await servePage(
    page,
    `${FULL}/tokens-test.html`,
    [
      "<!doctype html>",
      '<html lang="en"><head><meta charset="utf-8"><title>tokens</title>',
      '<link rel="stylesheet" href="/tokens-test.css">',
      '<script type="module" src="/element/define.js"></script></head>',
      '<body><main><paidia-playground id="p" language="echo" base="/"><pre><code>echo "t"</code></pre></paidia-playground></main></body></html>',
    ].join("\n"),
  );
  await page.goto(`${FULL}/tokens-test.html`);
  const p = page.locator("#p");
  await p.locator(".pg-run").click();
  await expect(p.locator(".pg-output")).toContainText("echo");
  await p.locator(".pg-tab", { hasText: "Rich" }).click();
  await expect(p.locator("iframe.pg-render-frame")).toHaveCount(1);
  const root = page
    .frameLocator("#p iframe.pg-render-frame")
    .frameLocator("iframe")
    .locator("html");
  await expect(root.locator("b")).toHaveText("bold");
  const tokens = await root.evaluate((el) => ({
    accent: el.style.getPropertyValue("--pg-accent").trim(),
    font: el.style.getPropertyValue("--pg-font").trim(),
  }));
  expect(tokens).toEqual({ accent: "rgb(1, 2, 3)", font: "a".repeat(200) });
});

test("a renderer frame gets only the reader's own text values, and none if the reader throws", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await page.goto(`${FULL}/`);
  await expect(page.locator("html[data-ready=true]")).toBeAttached();
  const seen = await page.evaluate(() => window.harness.tokenFrames());
  // The list of names is the kernel's: a reader that pushes to it throws, and changes nothing.
  expect(seen).toEqual({ pushes: 12, own: 12 });
  const tokens = async (reader: string) => {
    const root = page.frameLocator(`#tok-${reader} iframe`).frameLocator("iframe").locator("html");
    await expect(root.locator("b")).toHaveText("bold");
    return root.evaluate((el) => ({
      accent: el.style.getPropertyValue("--pg-accent").trim(),
      fg: el.style.getPropertyValue("--pg-fg").trim(),
    }));
  };
  expect(await tokens("own")).toEqual({ accent: "rgb(1, 2, 3)", fg: "" });
  expect(await tokens("number")).toEqual({ accent: "", fg: "rgb(1, 1, 1)" });
  for (const reader of ["pushes", "inherited", "throws"])
    expect(await tokens(reader), reader).toEqual({ accent: "", fg: "" });
});

test("text that comes in pieces is drawn as if it came at once, and what is drawn stays", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await servePage(
    page,
    `${FULL}/pieces-test.html`,
    [
      "<!doctype html>",
      '<html lang="en"><head><meta charset="utf-8"><title>pieces</title>',
      '<script type="module" src="/element/define.js"></script></head>',
      "<body><main></main></body></html>",
    ].join("\n"),
  );
  await page.goto(`${FULL}/pieces-test.html`);
  const wrong = await page.evaluate(async () => {
    type Items = HTMLElement & { items: unknown[] };
    // The Arabic word is of letters that join, two of them into one glyph; the emoji is of three.
    const text =
      "one\ntwo \u001b[1;31mred\u001b[0m \u001b]8;;https://a.b\u001b\\link\u001b]8;;\u001b\\ e\u0301\u{1F600}.\n" +
      "\u0633\u0644\u0627\u0645\n\u{1F468}\u200d\u{1F469}\u200d\u{1F467}\n";
    const items = (...pieces: string[]) =>
      pieces.map((piece) => ({ kind: "text/x-ansi", data: { stream: "stdout", text: piece } }));
    const show = (piece: string): Items => {
      const view = document.createElement("paidia-items") as Items;
      view.items = items(piece);
      document.querySelector("main")?.append(view);
      return view;
    };
    const blocks = (view: Items) => [...(view.shadowRoot?.querySelectorAll("pre") ?? [])];
    /** How far each line of the block goes: letters that do not join take another width. */
    const widths = (block: Element) => {
      const range = document.createRange();
      range.selectNodeContents(block);
      const lines = new Map<number, number>();
      for (const { bottom, right } of range.getClientRects()) {
        const line = Math.round(bottom - block.getBoundingClientRect().top);
        lines.set(line, Math.max(lines.get(line) ?? 0, Math.round(right)));
      }
      return [...lines];
    };
    /** The number of blocks, the text of the first by style, whatever its nodes, and its size. */
    const read = (view: Items) => {
      const runs: { style: string; text: string }[] = [];
      for (const node of blocks(view)[0]?.childNodes ?? []) {
        const style = (node as Element).className ?? "";
        const text = node.textContent ?? "";
        // Two halves of a character in two nodes would be drawn as two characters.
        if (/[\ud800-\udbff]$/.test(text)) return "half a character";
        const last = runs.at(-1);
        if (last?.style === style) last.text += text;
        else runs.push({ style, text });
      }
      const [block] = blocks(view);
      return JSON.stringify([blocks(view).length, runs, view.offsetHeight, block && widths(block)]);
    };
    const drawn = async (views: Items[]) => {
      while (!views.every((view) => blocks(view).length > 0))
        await new Promise((next) => setTimeout(next, 20));
      await new Promise((next) => requestAnimationFrame(() => setTimeout(next)));
    };
    const whole = show(text);
    const cuts = Array.from({ length: text.length - 1 }, (_, i) => i + 1);
    const views = cuts.map((cut) => show(text.slice(0, cut)));
    await drawn([whole, ...views]);
    const first = views.map((view) => blocks(view)[0]?.firstChild);
    // The next character, then the rest: each goes on where the one before it ended.
    for (const count of [2, 3]) {
      cuts.forEach((cut, i) => {
        const pieces = [text.slice(0, cut), text.slice(cut, cut + 1), text.slice(cut + 1)];
        (views[i] as Items).items = items(...pieces.slice(0, count));
      });
      await drawn(views);
    }
    return cuts.flatMap((cut, i) => {
      const view = views[i] as Items;
      const kept = blocks(view)[0]?.firstChild === first[i];
      return read(view) === read(whole) && kept ? [] : [{ cut, kept, read: read(view) }];
    });
  });
  expect(wrong).toEqual([]);
});

/** A playground of the package whose run has parts (`tests/packages/parts`), and panes beside it. */
const partsPage = (code: string, attributes: string, ...rest: string[]) =>
  [
    "<!doctype html>",
    '<html lang="en"><head><meta charset="utf-8"><title>parts</title>',
    '<script type="module" src="/element/define.js"></script></head><body><main>',
    `<paidia-playground id="p" language="parts" base="/" ${attributes}><pre><code>${code}</code></pre></paidia-playground>`,
    ...rest,
    "</main></body></html>",
  ].join("\n");

const isIn = (pane: Locator, state: string) =>
  pane.evaluate((e, name) => e.matches(`:state(${name})`), state);

test("parts of one run stand where the page puts them: named, waiting and empty each for itself", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await servePage(
    page,
    `${FULL}/parts-test.html`,
    partsPage(
      "out hello\nerr careful\nout again\nfig teal",
      'tabs="none"',
      '<paidia-output id="figures" for="p" output="run.figures"></paidia-output>',
      '<paidia-output id="text" for="p" output="run.stdout run.stderr" controls></paidia-output>',
      '<paidia-output id="problems" for="p" output="run.problems"></paidia-output>',
      '<paidia-output id="out" for="p" output="run.stdout"></paidia-output>',
    ),
  );
  await openPage(page, `${FULL}/parts-test.html`);
  const [figures, text, problems] = ["#figures", "#text", "#problems"].map((id) =>
    page.locator(id),
  ) as [Locator, Locator, Locator];
  await expect(figures.getByRole("group", { name: "Figures" })).toHaveText("Press Run.");
  await expect(problems.getByRole("group", { name: "Problems" })).toHaveText("Press Run.");
  await expect(text.locator(".pg-pane-title")).toHaveText("Printed and Errors");

  await text.getByRole("button", { name: "Run" }).click();
  // Two parts in one pane keep the order the program wrote in; the figure is in its own place.
  await expect(text.locator(".pg-item")).toHaveText(["run 1 hello", "careful", "again"]);
  await expect(text.locator(".pg-stderr")).toHaveText("careful");
  await expect(figures.locator("img:visible")).toHaveCount(1);
  await expect(figures.locator(".pg-item:visible")).toHaveCount(1);
  // The part the run left empty says so: a hint, not a failure.
  await expect(problems.locator(".pg-output")).toHaveText("Nothing to show.");
  await expect(problems.locator(".pg-placeholder")).toHaveCount(1);
  await expect(problems.locator(".pg-status")).toHaveCount(0);
  expect(await Promise.all([figures, text, problems].map((e) => isIn(e, "empty")))).toEqual([
    false,
    false,
    true,
  ]);
  expect(await isIn(problems, "ok")).toBe(true);
  // One press is one run, however many panes show it.
  await page.locator("#p .pg-run").click();
  await expect(text.locator(".pg-output")).toContainText("run 2");

  // A text that grows keeps its nodes in a part's pane too, though another stream comes between (D177).
  const blocks = await page.evaluate(async () => {
    type Shows = HTMLElement & { playground: { seed(snapshot: unknown): void } };
    const block = () => [
      ...(document.querySelector("#out")?.shadowRoot?.querySelectorAll("pre") ?? []),
    ];
    const print = (stream: string, text: string) => ({
      kind: "text/x-ansi",
      data: { stream, text },
    });
    const seed = async (...items: unknown[]) => {
      const snapshot = { snapshot: 1, output: "run", language: "parts", status: "ok", items };
      (document.querySelector("#p") as Shows).playground.seed(snapshot);
      await new Promise((done) => setTimeout(done, 100));
    };
    await seed(print("stdout", "a\n"));
    const [first] = block();
    const node = first?.firstChild;
    await seed(print("stdout", "a\n"), print("stderr", "no\n"), print("stdout", "b\n"));
    return block().map((now) => [now.textContent, now === first && now.firstChild === node]);
  });
  expect(blocks).toEqual([["a\nb\n", true]]);
});

test("every pane says itself that its run failed or was stopped, and one a run left empty stays so while the next one runs", async ({
  page,
}) => {
  const pane = (id: string, output: string) =>
    `<paidia-output id="${id}" for="p" output="${output}"></paidia-output>`;
  await servePage(
    page,
    `${FULL}/parts-fail.html`,
    partsPage(
      "out hello\nfail out of ink",
      'tabs="none"',
      `<details>${pane("figures", "run.figures")}</details>`,
      pane("stdout", "run.stdout"),
      pane("problems", "run.problems"),
      pane("whole", "run"),
    ),
  );
  await page.goto(`${FULL}/parts-fail.html`);
  const panes = page.locator("paidia-output .pg-output");
  const press = async (code: string) => {
    await page.locator("#p").evaluate((e, text) => {
      (e as unknown as { playground: { code: string } }).playground.code = text;
    }, code);
    await page.locator("#p .pg-run").click();
  };
  const empty = () =>
    page
      .locator("paidia-output")
      .evaluateAll((all) => all.filter((e) => e.matches(":state(empty)")).map((e) => e.id));
  await expect(panes).toHaveText(Array(4).fill("Press Run."));
  await page.locator("#p .pg-run").click();
  await expect(panes).toHaveText(Array(4).fill("Could not run: out of ink"));
  expect(await empty()).toEqual([]);

  await press("quiet\nout hello");
  const nothing = "Nothing to show.";
  await expect(panes).toHaveText([nothing, "hello", nothing, "hello"]);
  expect(await empty()).toEqual(["figures", "problems"]);
  // A page may hide a pane with nothing to show: the next press does not bring it back and away.
  await press("wait");
  await expect(page.locator("#problems .pg-output")).toHaveAttribute("data-status", "running");
  expect(await empty()).toEqual(["figures", "problems"]);
  await page.locator("#p .pg-stop").click();
  await expect(panes).toHaveText(Array(4).fill("Stopped."));
  expect(await empty()).toEqual([]);
  // The verdict, the other output that Run makes, was done before: the program did not finish.
  await expect(page.locator("#p .pg-sr[role=status]")).toHaveText("");
});

test("a group is one pane with one Run, a named section for each output", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await servePage(
    page,
    `${FULL}/group-test.html`,
    partsPage(
      "out hello",
      'tabs="none"',
      '<paidia-output id="group" for="p" output="result" controls></paidia-output>',
      // What the package shows first: its group.
      '<paidia-output id="first" for="p"></paidia-output>',
    ),
  );
  // The pane's height from its first paint on: the group's chunk comes into a box of its size (D106).
  await page.addInitScript(() => {
    const heights: number[] = [];
    Object.assign(window, { heights });
    const tick = () => {
      const pane = document.querySelector("#group")?.shadowRoot?.querySelector(".pg-pane");
      const height = Math.round(pane?.getBoundingClientRect().height ?? 0);
      if (height > 0 && heights.at(-1) !== height) heights.push(height);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await openPage(page, `${FULL}/group-test.html`);
  const group = page.locator("#group");
  await expect(group.getByRole("group", { name: "Result" })).toHaveCount(1);
  await expect(group.locator(".pg-pane-title")).toHaveText("Result");
  await expect(group.locator(".pg-placeholder:visible")).toHaveText(["Press Run."]);
  await expect(group.locator(".pg-section:visible")).toHaveCount(1);
  await expect(group.locator(".pg-run")).toHaveCount(1);
  const heights = await page.evaluate(() => (window as unknown as { heights: number[] }).heights);
  expect(heights, JSON.stringify(heights)).toHaveLength(1);
  await group.locator(".pg-run").click();
  await expect(group.locator(".pg-section-title")).toHaveText(["Verdict", "Output", "Tree"]);
  await expect(group.getByRole("group", { name: "Verdict" })).toContainText("words: 2");
  await expect(group.getByRole("group", { name: "Output" })).toContainText("run 1\nhello");
  await expect(group.getByRole("group", { name: "Tree" })).toContainText("tree of 1");
  expect(await isIn(group, "ok")).toBe(true);
  await expect(page.locator("#first .pg-section-title")).toHaveText(["Verdict", "Output", "Tree"]);
  await expect(page.locator("#first")).toContainText("run 1");

  const edit = async (line: string) => {
    await page.locator("#p .cm-content").click();
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.type(line);
    await page.keyboard.press("Enter");
  };
  // The group's Run fills the output that waits for a Refresh too, and an output with nothing to
  // show says so under its title.
  await edit("quiet");
  await expect(group.locator(".pg-output.pg-stale")).toHaveCount(3);
  await group.locator(".pg-run").click();
  await expect(group.locator(".pg-section")).toHaveText([
    "Verdictwords: 1",
    "OutputNothing to show.",
    "Treetree of 2",
  ]);
  await expect(group.locator(".pg-output.pg-stale")).toHaveCount(0);

  // One press that fails is one failure, though every output was to come from it.
  await edit("fail no paper");
  await group.locator(".pg-run").click();
  await expect(group.locator(".pg-status:visible")).toHaveText(["Could not run: no paper"]);
  await expect(group.locator(".pg-section:visible")).toHaveCount(0);
  expect(await isIn(group, "failed")).toBe(true);
  expect(await isIn(group, "empty")).toBe(false);
});

test("the page's copy of a group stays until its sections' items can be drawn, or an output runs (D86)", async ({
  page,
}) => {
  const figure = { kind: "image/svg+xml", data: "<svg xmlns='http://www.w3.org/2000/svg'/>" };
  const outputs = [
    { snapshot: 1, output: "run", language: "parts", status: "ok", items: [figure] },
  ];
  // JSON that the HTML parser reads as no markup, as a build writes it.
  const json = JSON.stringify(outputs).replaceAll("<", "\\u003c");
  const built = `<template data-outputs>${json}</template><div slot="output-result">as built</div>`;
  const html = partsPage("out hi", "").replace("</paidia-playground>", (end) => built + end);
  await servePage(page, `${FULL}/parts-copy.html`, html);
  const copy = page.locator("#p > [slot=output-result]");
  let held = true;
  const waiting: (() => void)[] = [];
  await page.route(/\/view-svg[^/]*\.js$/, async (route) => {
    if (held) await new Promise<void>((go) => waiting.push(go));
    await route.continue();
  });
  await openPage(page, `${FULL}/parts-copy.html`);
  await expect.poll(() => waiting.length).toBeGreaterThan(0);
  await expect(copy).toBeVisible();
  await expect(page.locator("#p .pg-section:visible")).toHaveCount(0);
  held = false;
  for (const go of waiting) go();
  await expect(page.locator("#p .pg-section:visible img:visible")).toHaveCount(1);
  await expect(copy).toBeHidden();
});

test("a playground's tabs hold a group in place of its outputs, and take the names of parts", async ({
  page,
}) => {
  await servePage(page, `${FULL}/tabs-test.html`, partsPage("out hello\nfig teal", ""));
  await page.goto(`${FULL}/tabs-test.html`);
  const p = page.locator("#p");
  await expect(p.locator(".pg-tab")).toHaveText(["Result", "Lines"]);
  await p.locator(".pg-run").click();
  const panel = p.getByRole("tabpanel", { name: "Result" });
  await expect(panel.locator(".pg-section-title")).toHaveText(["Verdict", "Output", "Tree"]);
  await expect(panel).toContainText("hello");
  // Names are looked up in the manifest, in its order; what it does not declare is no tab.
  await p.evaluate((e) =>
    e.setAttribute("tabs", "lines run.figures run run.nope constructor __proto__ result.run"),
  );
  await expect(p.locator(".pg-tab")).toHaveText(["Output", "Figures", "Lines"]);
  await p.locator(".pg-tab", { hasText: "Figures" }).click();
  await expect(
    p.getByRole("tabpanel", { name: "Figures" }).locator(".pg-item:visible"),
  ).toHaveCount(1);
  await expect(p.locator('[role="tabpanel"] img:visible')).toHaveCount(1);
});

test("a page that names whole outputs has them as before parts and groups (D174)", async ({
  page,
}) => {
  await servePage(
    page,
    `${FULL}/whole-test.html`,
    partsPage(
      "quiet",
      'tabs="check run"',
      '<paidia-output id="whole" for="p" output="run"></paidia-output>',
    ).replace(
      "</pre></paidia-playground>",
      '</pre><template data-outputs>{"run":[{"kind":"text/x-ansi","data":{"stream":"stderr","text":"kept"}}]}</template></paidia-playground>',
    ),
  );
  await page.goto(`${FULL}/whole-test.html`);
  const p = page.locator("#p");
  await expect(p.locator(".pg-tab")).toHaveText(["Verdict", "Output"]);
  const pane = page.locator("#whole .pg-output");
  // An output stored or built before the package had parts.
  await expect(pane).toHaveText("kept");
  // Its name for a reader who does not see it is its title; no other attribute is new.
  await expect(page.locator("#whole").getByRole("group", { name: "Output" })).toHaveText("kept");
  expect(await pane.evaluate((e) => e.getAttributeNames().sort())).toEqual([
    "aria-label",
    "aria-live",
    "class",
    "data-output",
    "data-status",
    "part",
    "role",
  ]);
  await p.locator(".pg-run").click();
  await expect(pane).toHaveAttribute("data-status", "ok");
  // Nothing printed: an output shown whole stays empty, without a word.
  await expect(pane).toHaveText("");
  expect(
    await page.evaluate(
      () =>
        performance.getEntriesByType("resource").filter((r) => r.name.includes("/arranged-"))
          .length,
    ),
  ).toBe(0);
});

test("a part compares with the same part of the pinned result; a group is shown, not compared", async ({
  page,
}) => {
  const warnings: string[] = [];
  page.on("console", (m) => m.type() === "warning" && warnings.push(m.text()));
  await servePage(
    page,
    `${FULL}/compare-test.html`,
    partsPage(
      "quiet\nout same\nerr old",
      'tabs="none"',
      '<paidia-output id="out" for="p" output="run.stdout" compare="pinned"></paidia-output>',
      '<paidia-output id="err" for="p" output="run.stderr" compare="pinned"></paidia-output>',
      '<paidia-output id="group" for="p" output="result" compare="pinned"></paidia-output>',
      '<paidia-control id="pin" for="p" name="diff" output="run.stderr"></paidia-control>',
    ),
  );
  await page.goto(`${FULL}/compare-test.html`);
  await page.locator("#p .pg-run").click();
  await expect(page.locator("#group")).toContainText("same");
  await page.locator("#pin").getByRole("button").click();
  await page.locator("#p").evaluate((e) => {
    (e as unknown as { playground: { code: string } }).playground.code = "quiet\nout same\nerr new";
  });
  await page.locator("#p .pg-run").click();
  await expect(page.locator("#err .pg-diff-line")).toHaveText(["-old", "+new"]);
  await expect(page.locator("#out .pg-status")).toHaveText("No differences.");
  await expect(page.locator("#group .pg-compare")).toHaveCount(0);
  expect(warnings.filter((w) => w.includes("without comparing"))).toHaveLength(1);
});
