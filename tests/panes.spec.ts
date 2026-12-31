/**
 * Outputs as panes of their own (docs/plan.md D40): `<paidia-output>`
 * before and after its playground, with and without controls, styled on its
 * own; `tabs="none"` and a list of outputs on `<paidia-playground>`. An item in
 * a renderer frame gets the page's tokens where it is shown (D13, D140). Text that comes in
 * pieces is one block, whose nodes stay (D177); a long one is cut into blocks of whole lines and
 * drawn over several frames (D181). Parts of an output and groups of outputs (D174).
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { FULL, openPage, serveFile, servePage } from "./sites.ts";

test("panes show a playground's outputs wherever they are, and run from their own button", async ({
  page,
}) => {
  await openPage(page, `${FULL}/panes.html`);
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
  expect(await pane.evaluate((e) => e.matches(":state(mounted)"))).toBe(true);
});

test("a pane is styled on its own, and follows its playground out and back", async ({ page }) => {
  await openPage(page, `${FULL}/panes.html`);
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
  expect(await out.evaluate((e) => e.matches(":state(mounted)"))).toBe(false);
  await page.evaluate(() => {
    const p = (window as unknown as { kept: Element }).kept;
    document.querySelector("main")?.append(p);
  });
  await expect(out.locator(".pg-pane-title")).toHaveText("Output");
});

test("outputs lists the tabs a playground shows", async ({ page }) => {
  await openPage(page, `${FULL}/panes.html`);
  const q = page.locator("#q");
  await expect(q.locator(".pg-tab")).toHaveText(["Output", "Graph"]);
  await q.locator(".pg-run").click();
  await expect(q.locator(".pg-output")).toContainText('echo "q"');
  await q.evaluate((e) => e.setAttribute("tabs", "all"));
  await expect(q.locator(".pg-tab")).toHaveText(["Output", "Lines", "Graph", "Rich", "Session"]);
});

test("the name of the only output is a caption as tall as a tab, no tab and no stop", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const one = (id: string, tabs: string) =>
    `<paidia-playground id="${id}" language="echo" base="/" tabs="${tabs}" toolbar="run"><pre><code>echo ${id}</code></pre></paidia-playground>`;
  await servePage(
    page,
    `${FULL}/caption.html`,
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>caption</title><script type="module" src="/element/define.js"></script></head><body><main>${one("p", "run")}<button id="after" type="button">After</button>${one("two", "run graph")}</main></body></html>`,
  );
  await openPage(page, `${FULL}/caption.html`);
  const p = page.locator("#p");
  await expect(p.locator(".pg-caption")).toHaveText("Output");
  await expect(p.getByRole("tab")).toHaveCount(0);
  await expect(p.getByRole("tablist")).toHaveCount(0);
  await expect(p.getByRole("group", { name: "Output", exact: true })).toHaveText("Press Run.");
  const height = (id: string) =>
    page.locator(`#${id} .pg-tabs`).evaluate((row) => row.getBoundingClientRect().height);
  await expect(page.locator("#two .pg-tab")).toHaveCount(2);
  expect(await height("p")).toBe(await height("two"));

  await p.locator(".cm-content").click();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Tab");
  await expect(page.locator("#after")).toBeFocused();

  // With another beside it it is a tab, and alone again a caption.
  await p.evaluate((el) => el.setAttribute("tabs", "run graph"));
  await expect(p.getByRole("tablist").getByRole("tab")).toHaveText(["Output", "Graph"]);
  await expect(p.getByRole("tabpanel", { name: "Output" })).toBeVisible();
  await p.evaluate((el) => el.setAttribute("tabs", "graph"));
  await expect(p.locator(".pg-tabs")).toHaveText("Graph");
  await expect(p.getByRole("tab")).toHaveCount(0);
});

test("tabs follow the tabs pattern: one tab stop, arrow keys, panel named by its tab", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await openPage(page, `${FULL}/panes.html`);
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
  await openPage(page, `${FULL}/tokens-test.html`);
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
  await openPage(page, `${FULL}/`);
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

/** An empty page with the elements, for `<paidia-output>` that a test makes itself. */
async function openItemsPage(page: Page): Promise<void> {
  await servePage(
    page,
    `${FULL}/items-test.html`,
    [
      "<!doctype html>",
      '<html lang="en"><head><meta charset="utf-8"><title>items</title>',
      '<script type="module" src="/element/define.js"></script></head>',
      "<body><main></main></body></html>",
    ].join("\n"),
  );
  await openPage(page, `${FULL}/items-test.html`);
}

test("text that comes in pieces is drawn as if it came at once, and what is drawn stays", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await openItemsPage(page);
  const wrong = await page.evaluate(async () => {
    type Items = HTMLElement & { items: unknown[] };
    // The Arabic word is of letters that join, two of them into one glyph; the emoji is of three.
    const text =
      "one\ntwo \u001b[1;31mred\u001b[0m \u001b]8;;https://a.b\u001b\\link\u001b]8;;\u001b\\ e\u0301\u{1F600}.\n" +
      "\u0633\u0644\u0627\u0645\n\u{1F468}\u200d\u{1F469}\u200d\u{1F467}\n";
    const items = (...pieces: string[]) =>
      pieces.map((piece) => ({ kind: "text/x-ansi", data: { stream: "stdout", text: piece } }));
    const show = (piece: string): Items => {
      const view = document.createElement("paidia-output") as Items;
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
        lines.set(line, Math.max(lines.get(line) ?? 0, right));
      }
      return [...lines];
    };
    /** Whether two blocks have the same lines. One in more nodes may end some hundredths of a pixel further. */
    const sameLines = (one: [number, number][], other: [number, number][]) =>
      one.length === other.length &&
      one.every(([line, right], i) => line === other[i]?.[0] && Math.abs(right - other[i][1]) < 1);
    /** The number of blocks, the text of the first by style, whatever its nodes, and its height. */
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
      return JSON.stringify([blocks(view).length, runs, view.offsetHeight]);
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
      const [one, other] = [whole, view].map((each) => widths(blocks(each)[0] as Element));
      return read(view) === read(whole) && sameLines(one ?? [], other ?? []) && kept
        ? []
        : [{ cut, kept, read: read(view), widths: other }];
    });
  });
  expect(wrong).toEqual([]);
});

test("a long text is cut into blocks of whole lines, and reads, measures and copies as one", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await openItemsPage(page);
  const wrong = await page.evaluate(async () => {
    type Items = HTMLElement & { items: unknown[] };
    const lines = (count: number, line: (i: number) => string) =>
      Array.from({ length: count }, (_, i) => `${line(i)}\n`).join("");
    const texts = {
      short: lines(9000, (i) => `x ${i}`),
      wrapped: lines(400, (i) => `${i} ${"some words ".repeat(20)}`),
      // A colour that goes on over the borders, and one word wider than the page.
      coloured: `\u001b[31m${lines(9000, (i) => (i === 7000 ? "w".repeat(400) : i % 999 ? `r ${i}` : `r \u001b[1mbold ${i}`))}`,
      "other letters": lines(9000, (i) => `\u03b1\u03b2\t\u6587 ${i}`),
      // A line longer than a block, and a last one that has no end.
      "long line": `${"ab ".repeat(20_000)}\n${lines(9000, (i) => `y ${i}`)}end`,
    };
    const wrong: string[] = [];
    const frame = () => new Promise((next) => requestAnimationFrame(() => setTimeout(next)));
    const texted = (node: Node) => {
      const walk = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
      const found: Text[] = [];
      while (walk.nextNode()) found.push(walk.currentNode as Text);
      return found;
    };
    const look = async (kind: string, name: string, text: string) => {
      const check = (what: string, got: unknown, want: unknown) => {
        const [a, b] = [JSON.stringify(got), JSON.stringify(want)];
        if (a !== b) wrong.push(`${kind}, ${name}: ${what}: ${a}, not ${b}`.slice(0, 300));
      };
      const view = document.createElement("paidia-output") as Items;
      document.querySelector("main")?.append(view);
      const pre = (of = view) => of.shadowRoot?.querySelector("pre") as HTMLElement;
      const cut = (of = view) => [...pre(of).querySelectorAll<HTMLElement>(".pg-block")];
      const item = (text: string) => ({
        kind,
        data: kind === "text/plain" ? text : { stream: "stdout", text },
      });
      const show = async (upTo: number) => {
        const piece = text.slice(0, upTo);
        view.items = [item(piece)];
        const plain = piece.replaceAll("\u001b[31m", "").replaceAll("\u001b[1m", "");
        while (pre()?.textContent !== plain) await frame();
      };
      await show(1000);
      check("blocks of a short text", cut().length, 0);
      for (const part of [0.2, 0.5, 0.9]) await show(Math.ceil(text.length * part));

      // More text goes to the end: only the last block changes, so only it is laid out again.
      const before = cut().slice(0, -1);
      let records: MutationRecord[] = [];
      const changes = new MutationObserver((more) => {
        records = [...records, ...more];
      });
      changes.observe(pre(), { subtree: true, childList: true, characterData: true });
      await show(text.length);
      records.push(...changes.takeRecords());
      changes.disconnect();
      const blocks = cut();
      check("several blocks", blocks.length > 1 && records.length > 0, true);
      check(
        "a full block that changed",
        before.findIndex((block) => records.some(({ target }) => block.contains(target))),
        -1,
      );
      check(
        "a block that ends inside a line",
        blocks.slice(0, -1).findIndex((block) => !block.textContent?.endsWith("\n")),
        -1,
      );

      // The same nodes in one block are as high and as wide, and each block stays where it was
      // when the reader comes to it.
      const one = pre().cloneNode() as HTMLElement;
      for (const node of pre().childNodes)
        one.append(
          ...(blocks.includes(node as HTMLElement) ? [...node.childNodes] : [node]).map((child) =>
            child.cloneNode(true),
          ),
        );
      pre().after(one);
      const size = (block: HTMLElement) => [block.offsetHeight, block.scrollWidth];
      check("height and width", size(pre()), size(one));
      const [first, second] = blocks as [HTMLElement, HTMLElement];
      const start = () =>
        Math.round(second.getBoundingClientRect().top - pre().getBoundingClientRect().top);
      const at = start();
      for (const block of [second, first]) {
        block.scrollIntoView();
        await frame();
        check("where the second block starts", start(), at);
        check("height and width in view", size(pre()), size(one));
      }

      // Given whole, before it is in the page, it is as high at once, and while the reader scrolls.
      const given = document.createElement("paidia-output") as Items;
      given.items = [item(text)];
      view.after(given);
      while (!pre(given)) await frame();
      check("blocks of a text given whole", cut(given).length, blocks.length);
      for (const block of [first, ...cut(given).slice(-1), ...cut(given).slice(0, 1)]) {
        block.scrollIntoView();
        await frame();
        check("height and width of a text given whole", size(pre(given)), size(one));
      }
      given.remove();

      // From the end of the first block to the start of the second.
      const from = texted(first).at(-1) as Text;
      const to = texted(second)[0] as Text;
      const root = view.shadowRoot as ShadowRoot & { getSelection?(): Selection };
      const selection = getSelection() as Selection;
      selection.setBaseAndExtent(from, from.length - 3, to, 2);
      await frame();
      check(
        "copied",
        (root.getSelection?.() ?? selection).toString(),
        from.data.slice(-3) + to.data.slice(0, 2),
      );
      selection.removeAllRanges();
      view.remove();
    };
    for (const [name, text] of Object.entries(texts)) {
      await look("text/x-ansi", name, text);
      if (name !== "coloured") await look("text/plain", name, text);
    }
    return wrong;
  });
  expect(wrong).toEqual([]);
});

test("a text that grows faster than it can be drawn is drawn over several frames", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await openItemsPage(page);
  const wrong = await page.evaluate(async () => {
    type Items = HTMLElement & { items: unknown[] };
    const PER_FRAME = 65_536;
    const wrong: string[] = [];
    const frame = () => new Promise((next) => requestAnimationFrame(next));
    const lines = (before: (i: number) => string) =>
      Array.from({ length: 60_000 }, (_, i) => `${before(i)}x ${i}\n`);
    const plain = lines(() => "");
    const cases = {
      "text/x-ansi": plain,
      // More than half of it is escapes, so what a frame draws often ends inside one.
      "text/x-ansi, coloured": lines((i) => `\u001b[0;0;0;0;0;3${i % 8}m`),
      "text/plain": plain,
    };
    for (const [name, text] of Object.entries(cases)) {
      const kind = name.split(",")[0] as string;
      const view = document.createElement("paidia-output") as Items;
      document.querySelector("main")?.append(view);
      const show = (count: number, before = "") => {
        const piece = before + text.slice(0, count).join("");
        view.items = [
          { kind, data: kind === "text/plain" ? piece : { stream: "stdout", text: piece } },
        ];
      };
      const drawn = () => view.shadowRoot?.querySelector("pre")?.textContent ?? "";
      show(1);
      while (drawn() === "") await frame();
      const steps = [drawn().length];
      // It goes on growing by a line a frame while most of it is still to come.
      for (let count = 50_000; drawn().length < plain.slice(0, count).join("").length; ) {
        show(++count);
        steps.push(drawn().length);
        await frame();
      }
      const most = Math.max(...steps.map((now, i) => now - (steps[i - 1] ?? now)));
      if (most > PER_FRAME) wrong.push(`${name}: ${most} characters in a frame`);
      show(text.length);
      while (drawn().length < plain.join("").length) await frame();
      if (drawn() !== plain.join("")) wrong.push(`${name}: not the text`);

      // Another text in its place while some of the first is still to come.
      show(text.length, text.join(""));
      show(1);
      for (let i = 0; i < 4; i++) await frame();
      if (drawn() !== plain[0]) wrong.push(`${name}: ${drawn().slice(0, 40)}`);

      // One given whole: more of it at once, so that a page seldom grows, and the rest by frame.
      show(0);
      show(text.length);
      const given = [drawn().length];
      while (drawn().length < plain.join("").length) {
        await frame();
        given.push(drawn().length);
      }
      const [first = 0, ...rest] = given;
      if (first <= PER_FRAME || first > 4 * PER_FRAME) wrong.push(`${name}: ${first} at once`);
      if (rest.some((now, i) => now - (given[i] ?? 0) > PER_FRAME))
        wrong.push(`${name}: given whole, then ${rest.slice(0, 5)}`);
      view.remove();
    }
    return wrong;
  });
  expect(wrong).toEqual([]);
});

type Finds = { find(text: string): boolean };

test("a long text is found, printed and copied whole", {
  tag: "@cross-browser",
}, async ({ page, browserName }) => {
  await openItemsPage(page);
  const text = Array.from({ length: 9000 }, (_, i) => `x ${i}\n`).join("");
  await page.evaluate((text) => {
    const view = document.createElement("paidia-output") as HTMLElement & { items: unknown[] };
    view.items = [{ kind: "text/x-ansi", data: { stream: "stdout", text } }];
    document.querySelector("main")?.append(view, document.createElement("textarea"));
  }, text);
  const pre = page.locator("paidia-output pre");
  await expect.poll(() => pre.evaluate((e) => e.textContent)).toBe(text);
  expect(await pre.locator(".pg-block").count()).toBeGreaterThan(1);

  // It scrolls in the pane, which is no higher than 24 lines, and with the keyboard (D224).
  const pane = page.locator("paidia-output .pg-output");
  const scrolled = () => pane.evaluate((e) => e.scrollTop);
  const lines = () => pane.evaluate((e) => e.clientHeight / 21);
  expect(await lines()).toBeLessThan(26);
  await expect(pane).toHaveAttribute("tabindex", "0");
  await pane.focus();
  await page.keyboard.press("End");
  // A browser may scroll there step by step: only at the end is it over.
  const left = () => pane.evaluate((e) => e.scrollHeight - e.clientHeight - e.scrollTop);
  await expect.poll(left).toBeLessThan(2);
  await pane.evaluate((e) => e.scrollTo(0, 0));

  // WebKit's `find()` looks into no shadow tree, whatever is in it. Chromium's scrolls the page and no box
  // in it, whatever the box is. Firefox scrolls a moment later.
  if (browserName !== "webkit") {
    const find = "x 8765";
    expect(await page.evaluate((text) => (window as unknown as Finds).find(text), find)).toBe(true);
    if (browserName === "firefox") await expect.poll(scrolled).toBeGreaterThan(1000);
  }

  // Every line has a box, also far from the window.
  for (const media of ["print", "screen"] as const) {
    await page.emulateMedia({ media });
    // On paper all of it stands.
    if (media === "print") expect(await lines()).toBeGreaterThan(8000);
    // biome-ignore lint/performance/useDomNodeTextContent: this one leaves out what has no box
    expect((await pre.innerText()).match(/.+/g)).toEqual(text.match(/.+/g));
  }

  await pre.evaluate((e) => getSelection()?.setBaseAndExtent(e, 0, e, e.childNodes.length));
  await page.keyboard.press("ControlOrMeta+c");
  await page.locator("textarea").focus();
  await page.keyboard.press("ControlOrMeta+v");
  // Firefox copies the last line break too, Chromium and WebKit do not.
  const pasted = async () => (await page.locator("textarea").inputValue()).trimEnd();
  await expect.poll(pasted).toBe(text.trimEnd());

  // A site lifts the limit, and a short output is no stop of the keyboard.
  const view = page.locator("paidia-output");
  await view.evaluate((e: HTMLElement) => e.style.setProperty("--pg-output-max-height", "none"));
  await expect.poll(lines).toBeGreaterThan(8000);
  await expect(pane).not.toHaveAttribute("tabindex");
  await view.evaluate((e: HTMLElement & { items?: unknown[] }) => {
    e.removeAttribute("style");
    e.items = [{ kind: "text/plain", data: "short" }];
  });
  await expect(pane).toHaveText("short");
  await expect(pane).not.toHaveAttribute("tabindex");

  await test.step("the error stream is said and not copied (WCAG 1.3.1, 1.4.1)", async () => {
    await page.evaluate(() => {
      const view = document.querySelector("paidia-output") as HTMLElement & { items: unknown[] };
      const print = (stream: string, text: string) => ({
        kind: "text/x-ansi",
        data: { stream, text },
      });
      view.items = [print("stdout", "one\n"), print("stderr", "two\n"), print("stdout", "three\n")];
      const field = document.querySelector("textarea") as HTMLTextAreaElement;
      field.value = "";
      field.blur();
    });
    const items = page.locator("paidia-output");
    await expect(items.locator(".pg-item-body")).toHaveText(["one", "Error output:two", "three"]);
    await expect(items.locator(".pg-stderr")).toHaveCSS("border-inline-start-style", "solid");
    await items.evaluate((e) => {
      const texts = e.shadowRoot?.querySelectorAll("pre") ?? [];
      const [first, last] = [texts[0], texts[texts.length - 1]] as [Element, Element];
      getSelection()?.setBaseAndExtent(first, 0, last, last.childNodes.length);
    });
    await page.keyboard.press("ControlOrMeta+c");
    await page.locator("textarea").focus();
    await page.keyboard.press("ControlOrMeta+v");
    await expect.poll(async () => (await pasted()).match(/.+/g)).toEqual(["one", "two", "three"]);
  });

  await test.step("a verdict's message and values and dim text in an error keep their contrast (WCAG 1.4.3)", async () => {
    await page.evaluate(() => {
      const view = document.querySelector("paidia-output") as HTMLElement & { items: unknown[] };
      view.items = [
        {
          kind: "application/vnd.playground.verdicts+json",
          data: [
            { name: "sorts", ok: true, message: "in 3 steps" },
            { name: "keeps", ok: false, message: "the sum", expected: "[2]", got: "[\n]" },
            { name: "waits", ok: false, skipped: "slow" },
          ],
        },
        {
          kind: "text/x-ansi",
          data: { stream: "stderr", text: "bad \u001b[2mat line 3\u001b[0m" },
        },
      ];
    });
    const items = page.locator("paidia-output");
    await expect(items.locator(".pg-verdict-message")).toHaveText([
      "in 3 steps",
      "the sum",
      "slow",
    ]);
    await expect(items.locator(".pg-verdict-values")).toHaveText("Expected:[2]Got:[ ]");
    await expect(items.locator(".pg-ansi-dim")).toHaveText("at line 3");
    const { violations } = await new AxeBuilder({ page })
      .include("paidia-output")
      .withRules(["color-contrast"])
      .analyze();
    expect(
      violations.flatMap((v) => v.nodes.map((n) => `${n.target}: ${n.any[0]?.message}`)),
    ).toEqual([]);
  });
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
  // An SVG without a title of its own has its output's: it is not passed over (WCAG 1.1.1).
  await expect(figures.getByRole("img", { name: "Output" })).toHaveCount(1);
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
      `<details open>${pane("figures", "run.figures")}</details>`,
      pane("stdout", "run.stdout"),
      pane("problems", "run.problems"),
      pane("whole", "run"),
    ),
  );
  await openPage(page, `${FULL}/parts-fail.html`);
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
  // It loads while it is drawn (D196), then the page hides it.
  await expect(panes).toHaveText(Array(4).fill("Press Run."));
  await page.locator("details").evaluate((e) => e.removeAttribute("open"));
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
  // What the run before gave stays below, where it gave something (D229).
  const before = "Stopped.This output is from an earlier run.hello";
  await expect(panes).toHaveText(["Stopped.", before, "Stopped.", before]);
  expect(await empty()).toEqual([]);
  // The verdict, the other output that Run makes, was done before: the program did not finish.
  await expect(page.locator("#p .pg-sr[role=status]")).toHaveText("");
});

test("Stop is heard while a run prints without end, and what it printed is then drawn whole", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await servePage(
    page,
    `${FULL}/flood-test.html`,
    partsPage("flood", 'tabs="none"', '<paidia-output for="p" output="run"></paidia-output>'),
  );
  await openPage(page, `${FULL}/flood-test.html`);
  await page.locator("#p .pg-run").click();
  const pre = page.locator("paidia-output pre");
  await pre.evaluate((e) => {
    // What each frame draws: the page hears a press between two of them.
    const drawn = [e.textContent.length];
    Object.assign(window, { drawn });
    new MutationObserver(() => drawn.push(e.textContent.length)).observe(e, {
      subtree: true,
      childList: true,
      characterData: true,
    });
  });
  const drawn = () => page.evaluate(() => (window as unknown as { drawn: number[] }).drawn);
  await expect.poll(async () => (await drawn()).at(-1)).toBeGreaterThan(500_000);
  await page.locator("#p .pg-stop").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("paidia-output .pg-output")).toHaveAttribute(
    "data-status",
    "cancelled",
  );
  // Stop goes, and Run has its focus (WCAG 2.4.3).
  await expect(page.locator("#p .pg-run")).toBeFocused();

  const all = await page.locator("#p").evaluate((e) => {
    type Pg = { playground: { output(id: string): { items: { data: { text: string } }[] } } };
    const { items } = (e as unknown as Pg).playground.output("run");
    return items.map((item) => item.data.text).join("");
  });
  await expect.poll(async () => (await drawn()).at(-1)).toBe(all.length);
  expect(await pre.evaluate((e) => e.textContent)).toBe(all);
  const steps = (await drawn()).map((now, i, lengths) => now - (lengths[i - 1] ?? now));
  expect(Math.max(...steps)).toBeLessThanOrEqual(65_536);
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
      '<paidia-output id="tree" for="p" output="tree"></paidia-output>',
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
  const tall = () =>
    page
      .locator("paidia-output")
      .evaluateAll((panes) => panes.map((e) => e.getBoundingClientRect().height));
  const still = await tall();
  await edit("quiet");
  await expect(group.locator(".pg-output.pg-stale")).toHaveCount(3);
  // The output that waits for a Refresh says so on its own too: only `change` follows the code.
  for (const pane of [group, page.locator("#tree")])
    await expect(pane.locator('[part="outdated"]:visible')).toHaveText([
      "This output may be out of date.",
    ]);
  // The words have their place before they come (D106).
  expect(await tall()).toEqual(still);
  await group.locator(".pg-run").click();
  await expect(group.locator(".pg-section")).toHaveText([
    "Verdictwords: 1",
    "OutputNothing to show.",
    "Treetree of 2",
  ]);
  await expect(group.locator(".pg-output.pg-stale")).toHaveCount(0);
  await expect(group.locator('[part="outdated"]:visible')).toHaveText([""]);

  // One press that fails is one failure, though every output was to come from it.
  await edit("fail no paper");
  await group.locator(".pg-run").click();
  await expect(group.locator(".pg-status:visible")).toHaveText(["Could not run: no paper"]);
  // So is what is said of the results below it, which are of the run before (D229).
  await expect(group.locator('[part="outdated"]:visible')).toHaveText([
    "This output is from an earlier run.",
  ]);
  await expect(group.locator(".pg-section-title:visible")).toHaveText(["Verdict", "Tree"]);
  expect(await isIn(group, "failed")).toBe(true);
  expect(await isIn(group, "empty")).toBe(false);
});

test("where the site asks, the last line of a pane says how long its runs took (D191)", async ({
  page,
}) => {
  const script =
    'import { configure } from "./element/define.js"; configure({ showRunTime: true });';
  await serveFile(page, `${FULL}/timed.js`, "text/javascript", script);
  await servePage(
    page,
    `${FULL}/timed.html`,
    partsPage(
      "out hello",
      'tabs="run tree"',
      '<paidia-output id="group" for="p" output="result"></paidia-output>',
      '<paidia-output id="part" for="p" output="run.stdout"></paidia-output>',
      '<script type="module" src="./timed.js"></script>',
    ),
  );
  await openPage(page, `${FULL}/timed.html`);
  const times = page.locator('[part="run-time"]');
  const run = page.locator("#p .pg-run");
  await expect(page.locator("#group")).toContainText("Press Run.");
  await expect(times).toHaveCount(0);
  await run.click();
  // One line for each pane, a group's too, after all its items.
  const said = /^Finished in [\d.,]+ m?s$/;
  await expect(times).toHaveText([said, said, said]);
  for (const time of await times.all())
    expect(await time.evaluate((e) => e.nextElementSibling)).toBeNull();
  // The run's own time: the engine's start, which this press waited for, is not in it.
  const ms = await page.evaluate(() => {
    type Timed = HTMLElement & { playground: { output(id: string): { ms?: number } } };
    return (document.querySelector("#p") as Timed).playground.output("run").ms;
  });
  expect(ms).toBeGreaterThan(0);
  expect(ms).toBeLessThan(1000);
  // An output that waits for a Refresh is not Run's, and a run that failed took no time to speak of.
  await page.locator("#p").getByRole("tab", { name: "Tree" }).click();
  await expect(page.locator("#p").locator('[part="run-time"]')).toHaveCount(0);
  await page.locator("#p .cm-content").click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("fail no paper");
  await run.click();
  await expect(page.locator("#group")).toContainText("Could not run: no paper");
  await expect(page.locator("#group").locator('[part="run-time"]')).toHaveText("");
  // A part the run left empty says that first.
  await page.locator("#p .cm-content").click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("quiet");
  await run.click();
  await expect(page.locator("#part .pg-output")).toHaveText(/^Nothing to show\.Finished in /);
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
  await openPage(page, `${FULL}/tabs-test.html`);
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
      '</pre><template data-outputs>[{"snapshot":1,"output":"run","language":"parts","items":[{"kind":"text/x-ansi","data":{"stream":"stderr","text":"kept"}}],"status":"ok"}]</template></paidia-playground>',
    ),
  );
  await openPage(page, `${FULL}/whole-test.html`);
  const p = page.locator("#p");
  await expect(p.locator(".pg-tab")).toHaveText(["Verdict", "Output"]);
  const pane = page.locator("#whole .pg-output");
  // An output stored or built before the package had parts.
  await expect(pane.locator("pre")).toHaveText("kept");
  // Its name for a reader who does not see it is its title; no other attribute is new.
  const named = page.locator("#whole").getByRole("group", { name: "Output" });
  await expect(named.locator("pre")).toHaveText("kept");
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
  await expect(pane).toHaveText("Nothing to show.");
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
      '<paidia-control id="pin" for="p" name="pin" output="run.stderr"></paidia-control>',
    ),
  );
  await openPage(page, `${FULL}/compare-test.html`);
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

test("an item is 12 px from the next and has nothing below it at the end, whatever it draws, and the words around it look alike", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const kind = (name: string, data: object) => ({
    kind: `application/vnd.playground.${name}+json`,
    data,
  });
  // A header that says 9000 by 9000 pixels, which no page gives its browser.
  const base64 = "iVBORw0KGgoAAAANSUhEUgAAIygAACMoCAIAAADit+Xt";
  const text = (data: string) => ({ kind: "text/plain", data });
  const items = {
    text: [text("one")],
    none: [kind("goals", { goals: [] })],
    unknown: [{ kind: "application/vnd.other.thing+json", data: {} }],
    goals: [
      kind("goals", {
        goals: [
          {
            hypotheses: [{ names: ["n"], type: { text: "nat" } }],
            conclusion: { text: "True" },
          },
        ],
      }),
    ],
    graph: [kind("graph", { nodes: [{ id: "a", label: "a" }], edges: [] })],
    image: [{ kind: "image/png", data: { base64, alt: "large" } }],
    steps: [kind("trace", { steps: [{ items: [text("one")] }], more: true })],
    actions: [{ ...text("one"), id: "a", actions: [{ id: "go", title: "Go" }] }],
  };
  const all = Object.entries(items).flatMap(([name, own]) => [
    [name, own] as const,
    [`${name}-among`, [text("one"), ...own, text("one")]] as const,
  ]);
  const url = `${FULL}/spacing-test.html`;
  const panes = all.map(([id]) => `<paidia-output id="${id}"></paidia-output>`).join("");
  await servePage(
    page,
    url,
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>spacing</title><script type="module" src="/element/define.js"></script></head><body><main>${panes}</main></body></html>`,
  );
  await openPage(page, url);
  await page.evaluate((all) => {
    for (const [id, items] of all)
      (document.getElementById(id) as HTMLElement & { items: unknown }).items = items;
  }, all);
  /** The place of each line, drawing and button of a pane from its top, and how far its end is from the last. */
  const seen = (id: string) =>
    page.locator(`#${id} .pg-output`).evaluate((pane) => {
      const { top, bottom } = pane.getBoundingClientRect();
      const boxes = [...pane.querySelectorAll("pre, p, svg, button")]
        .filter((e) => !e.closest(".pg-sr, .pg-dated") && e.getClientRects().length > 0)
        .map((e) => e.getBoundingClientRect());
      return {
        at: boxes.map((box) => [box.top - top, box.bottom - top].map(Math.round)),
        below: Math.round(bottom - Math.max(...boxes.map((box) => box.bottom))),
      };
    });
  await expect(page.locator("#graph-among svg")).toBeVisible();
  for (const name of Object.keys(items)) {
    // One line is lower than the least pane: its end says nothing of what is below it.
    const { at, below } = await seen(`${name}-among`);
    expect(below, name).toBe((await seen("text-among")).below);
    const [before, after] = [at[0], at.at(-1)] as [number[], number[]];
    const own = at.slice(1, -1).flat();
    expect(Math.min(...own) - (before[1] as number), name).toBe(12);
    expect((after[0] as number) - Math.max(...own), name).toBe(12);
  }
  for (const name of ["goals", "graph", "steps", "actions"])
    expect((await seen(name)).below, name).toBe((await seen("text-among")).below);
  // The line about the steps and the buttons are as far from what they are about.
  expect((await seen("steps")).at.at(-1)?.[0]).toBe(
    ((await seen("steps")).at.at(-2)?.[1] ?? 0) + 12,
  );
  expect((await seen("actions")).at[1]?.[0]).toBe(((await seen("actions")).at[0]?.[1] ?? 0) + 12);
  const looks = (selector: string) =>
    page
      .locator(selector)
      .evaluateAll((all) =>
        all.map((e) => [getComputedStyle(e).fontSize, getComputedStyle(e).fontFamily]),
      );
  const around = await page
    .locator("#text .pg-output")
    .evaluate((pane) => getComputedStyle(pane).fontFamily);
  const words = await looks("paidia-output :is(.pg-note-line, .pg-actions > button)");
  expect(words).toHaveLength(10);
  expect(words).toEqual(words.map(() => ["14px", around]));
});

test("a result that follows a control of the page changes where it stands, and no button or line comes and goes (D274)", async ({
  page,
}) => {
  const url = `${FULL}/slider-test.html`;
  await servePage(
    page,
    url,
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>slider</title><script type="module" src="/element/define.js"></script></head><body><main><paidia-playground id="p" language="echo" base="/"><pre><code>echo 0</code></pre></paidia-playground></main></body></html>',
  );
  await openPage(page, url);
  await expect(page.locator("#p .cm-line")).toHaveText("echo 0");
  const seen = await page.locator("#p").evaluate(async (element) => {
    const p = element as HTMLElement & {
      value: string;
      run(output: string, options?: { live: boolean }): Promise<unknown>;
    };
    const root = p.shadowRoot as ShadowRoot;
    const frame = () => new Promise(requestAnimationFrame);
    await p.run("run");
    await frame();
    await frame();
    const item = root.querySelector(".pg-item-frame");
    const look = () =>
      JSON.stringify([
        ...[...root.querySelectorAll("button")].map((b) => [b.textContent, b.disabled]),
        root.querySelector(".pg-dated")?.textContent,
      ]);
    const rest = look();
    const others = new Set<string>();
    // Each look while a run goes on, also one that a fast program ends before it is painted.
    const watch = new MutationObserver(() => {
      const runs = root.querySelector('.pg-output[data-status="running"]');
      if (runs && look() !== rest) others.add(look());
    });
    watch.observe(root, { subtree: true, childList: true, attributes: true, characterData: true });
    for (let n = 1; n <= 12; n++) {
      p.value = `echo ${n}`;
      await p.run("run", { live: true });
      await frame();
    }
    await frame();
    watch.disconnect();
    return { others: [...others], stays: item?.isConnected };
  });
  expect(seen).toEqual({ others: [], stays: true });
  await expect(page.locator("#p .pg-output")).toContainText("12");
});
