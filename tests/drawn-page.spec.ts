/**
 * An output that is a web page (docs/plan.md D13, D149): `text/html`, drawn by the framework in the
 * renderer frame, on a test package whose program is the page (`tests/packages/page`).
 */
import { expect, type FrameLocator, type Locator, type Page, test } from "@playwright/test";
import { openPage, RENDERERS_FULL } from "./sites.ts";

/** The document the page is drawn in, a frame in the renderer frame (D149). */
const drawn = (page: Page): FrameLocator =>
  page.frameLocator("#p iframe.pg-render-frame").frameLocator("iframe");

/**
 * Runs `html` as the playground's program. A run draws in a new frame, and Playwright gives up on a
 * locator that looks in a frame of another process as it goes: the last run's frame is gone after this.
 */
async function draw(page: Page, html: string): Promise<void> {
  const last = await page.locator("#p iframe.pg-render-frame").elementHandles();
  await page.evaluate((text) => {
    (document.getElementById("p") as HTMLElement & { value: string }).value = text;
  }, html);
  await page.locator("#p .pg-run").click();
  for (const frame of last) await page.waitForFunction((f) => !f.isConnected, frame);
}

const heightOf = (frame: Locator) => frame.evaluate((f) => f.getBoundingClientRect().height);

/** The frame's height once it has been the same for 20 frames of the page. */
const settled = (frame: Locator) =>
  frame.evaluate(async (f) => {
    let height = -1;
    for (let same = 0, turns = 0; same < 20 && turns < 600; turns++) {
      const now = f.getBoundingClientRect().height;
      same = now === height ? same + 1 : 0;
      height = now;
      await new Promise(requestAnimationFrame);
    }
    return height;
  });

test("a page whose frame's document is not there says so, and the console says what is wrong (D226)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const said: string[] = [];
  page.on("console", (m) => said.push(m.text()));
  const index = (await (await page.request.get(`${RENDERERS_FULL}/index.json`)).json()) as {
    frames: { render: string };
  };
  const frame = `${RENDERERS_FULL}/${index.frames.render}`;
  await page.route(frame, (route) => route.fulfill({ status: 404, body: "not here" }));
  await openPage(page, `${RENDERERS_FULL}/page.html`);
  await draw(page, "<p>never drawn</p>");
  // It loaded and does not listen: given up before the 10 s of a frame that never loads.
  await expect(page.locator("#p .pg-item-unknown")).toHaveCount(1, { timeout: 8_000 });
  await expect(page.locator("#p iframe.pg-render-frame")).toHaveCount(0);
  await expect
    .poll(() => said.filter((text) => text.includes(`${frame} answered HTTP 404`)))
    .toHaveLength(1);
});

test("the drawn document fills its frame, which is as high as it, and one as high as its frame does not grow", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await openPage(page, `${RENDERERS_FULL}/page.html`);
  const frame = page.locator("#p iframe.pg-render-frame");
  // Drawn by the framework, and by a renderer of the package's own.
  for (const own of ["", "own\n"]) {
    for (const height of [40, 700]) {
      await draw(page, `${own}<div id="h${height}" style="height: ${height}px">box</div>`);
      await expect(drawn(page).locator(`#h${height}`)).toBeVisible();
      // The body's margin is the browser's.
      await expect.poll(() => heightOf(frame), `${own}${height}`).toBe(height + 16);
      const box = await frame.evaluate((f) => [f.clientWidth, f.clientHeight]);
      const inside = await drawn(page)
        .locator("html")
        .evaluate(() => [innerWidth, innerHeight]);
      expect(inside, `${own}${height}`).toEqual(box);
      expect(box[0]).toBe(await page.locator("#p .pg-item-custom").evaluate((b) => b.clientWidth));
    }
    for (const css of [
      "body { min-height: 100vh }",
      "section { height: 100vh }",
      "html { height: 100%; padding: 1px }",
      "html, body { height: 100% }",
    ]) {
      await draw(page, `${own}<style>${css}</style><section>${css}</section><section>b</section>`);
      await expect(drawn(page).locator("section").first()).toHaveText(css);
      const height = await settled(frame);
      expect(height, `${own}${css}`).toBeLessThanOrEqual(400);
      expect(height, `${own}${css}`).toBeGreaterThan(100);
      // What does not fit is reached by scrolling.
      await drawn(page).locator("section").last().scrollIntoViewIfNeeded();
    }
  }
});

test("a whole document stays one, and what could act in it is taken out", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const asked: string[] = [];
  page.context().on("request", (request) => asked.push(request.url()));
  await openPage(page, `${RENDERERS_FULL}/page.html`);
  const frame = page.locator("#p iframe.pg-render-frame");
  const root = drawn(page).locator("html");

  await draw(page, "<title>\n Two  words </title><p id=x>fragment");
  await expect(drawn(page).locator("#x")).toHaveText("fragment");
  await expect(root).toHaveAttribute("lang", "en");
  // Its title names the frame (WCAG 4.1.2); without one, the output's does.
  await expect(frame).toHaveAttribute("title", "Two words");
  await draw(page, "<p id=x>no title");
  await expect(frame).toHaveAttribute("title", "Page");

  const act = "document.documentElement.dataset.ran = 1";
  const away = "https://away.example/";
  await draw(
    page,
    `<!doctype html><html lang="fr" dir="rtl" class="deep" onclick="${act}" onmouseover="${act}">
    <head><title>Page entière</title><meta http-equiv="refresh" content="0;url=${away}">
    <base href="${away}"><link rel="stylesheet" href="data:text/css,p{color:red}">
    <link rel="preconnect" href="${away}"><script>${act}</script>
    <style>.deep > .b p { color: rgb(1, 2, 3) } @import "${away}a.css";</style></head>
    <body class="b" onload="${act}" onfocusin="${act}" a"b="1"><p id="x" tabindex="0">whole</p>
    <script>${act}</script><img src="x" onerror="${act}" alt="">
    <a id="out" href="${away}">away</a><a id="js" href="javascript:${act}">script</a>
    <a id="file" href="data:text/csv,a" download>table</a>
    <iframe srcdoc="<link rel=preconnect href=${away}>" hidden></iframe><form action="${away}"><button id="send">send</button></form>
    <svg width="9" height="9"><a xlink:href="${away}"><set attributeName="href" to="${away}"></set></a>
    <a id="two" href="#end" xlink:href="${away}"></a><use href="${away}#a"></use></svg><math href="${away}"><mi>x</mi></math><map><area href=" ${away}"></map>
    <a id="down" href="#end">down</a><p style="height: 3000px"></p><h2 id="end">end</h2></body></html>`,
  );
  await expect(frame).toHaveAttribute("title", "Page entière");
  await expect(root).toHaveAttribute("lang", "fr");
  await expect(root).toHaveAttribute("dir", "rtl");
  await expect(drawn(page).locator("html.deep > body.b > #x")).toHaveCSS("color", "rgb(1, 2, 3)");
  // The page's own policy tag and character set are the head's only metas.
  await expect(
    drawn(page).locator("script, link, base, meta[http-equiv=refresh], [srcdoc]"),
  ).toHaveCount(0);
  // No link has an address to go to, nor can an animation give it one: some presses follow a link and tell the
  // page nothing. It says where it went to, and is a link still.
  expect(
    await root.evaluate(() =>
      [...document.querySelectorAll("*")].flatMap((node) =>
        [...node.attributes]
          .filter((a) => a.localName === "href" && a.value !== "javascript:")
          .map((a) => `${node.nodeName} ${a.value}`),
      ),
    ),
  ).toEqual([]);
  await expect(drawn(page).locator("[attributeName]")).toHaveCount(0);
  await expect(drawn(page).locator("#out")).toHaveAttribute("title", away);
  await expect(drawn(page).locator("#file:not([title])")).toHaveCount(1);
  // Of an SVG link's two addresses the one without a prefix counts.
  await expect(drawn(page).locator("#two:not([title])")).toHaveAttribute("data-pg-part", "#end");
  await expect(drawn(page).locator("#out:link")).toHaveCount(1);
  for (const id of ["x", "out", "js", "send"]) await drawn(page).locator(`#${id}`).click();
  // Another button, or a key with it, opens no page and asks no server either, in a fragment's link too.
  for (const id of ["out", "js", "down"]) {
    const link = drawn(page).locator(`#${id}`);
    await link.click({ button: "middle" });
    for (const modifier of ["Control", "Shift", "Meta"] as const)
      await link.click({ modifiers: [modifier] });
    await link.focus();
    await expect(link).toBeFocused();
    await page.keyboard.press("Enter");
  }
  await page.waitForTimeout(500);
  expect(page.context().pages()).toHaveLength(1);
  // A link to a part of the page goes there.
  await drawn(page).locator("#down").click();
  await expect(drawn(page).locator("#end")).toBeInViewport();
  await expect(drawn(page).locator("#x")).toHaveText("whole");
  expect(await root.getAttribute("data-ran")).toBeNull();
  expect(asked.filter((url) => url.startsWith(away))).toEqual([]);

  // Nothing of the last page is left on the next one.
  await draw(page, "<p id=x>after");
  await expect(drawn(page).locator("#x")).toHaveText("after");
  await expect(root).toHaveAttribute("lang", "en");
  await expect(root).toHaveAttribute("dir", "ltr");
  expect(await root.evaluate((e) => [e.className, document.body.attributes.length])).toEqual([
    "",
    0,
  ]);
  await expect(drawn(page).locator("style")).toHaveCount(1);
});

test("a page follows the typing in place: its frame, what is unchanged and an animation go on", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await openPage(page, `${RENDERERS_FULL}/page.html`);
  await page.locator("#p").evaluate((p) => p.setAttribute("live", "page"));
  const text = (heading: string, colour: string) =>
    `<style>@keyframes turn { to { rotate: 1turn } } i { animation: turn 60s infinite } h1 { color: ${colour} }</style>
    <h1>${heading}</h1><i>turns</i><details><summary>more</summary>less</details><input>
    <div id="list" style="height: 50px; overflow: auto"><p style="height: 500px">long</p></div>`;
  await draw(page, text("one", "rgb(1, 1, 1)"));
  const h1 = drawn(page).locator("h1");
  await expect(h1).toHaveText("one");
  await drawn(page).locator("summary").click();
  await drawn(page).locator("input").fill("the reader's");
  const seen = () =>
    drawn(page)
      .locator("body")
      .evaluate((body) => ({
        open: body.querySelector("details")?.open,
        value: body.querySelector("input")?.value,
        scrolled: body.querySelector("#list")?.scrollTop,
        started: document.getAnimations().map((a) => a.startTime),
      }));
  await drawn(page)
    .locator("#list")
    .evaluate((list) => {
      list.scrollTop = 40;
    });
  // The first frame of an animation has no start yet.
  await expect.poll(async () => (await seen()).started[0]).not.toBeNull();
  const before = await seen();
  expect(before).toMatchObject({ open: true, value: "the reader's", scrolled: 40 });
  const loads = await page.locator("#p iframe.pg-render-frame").evaluateHandle((frame) => {
    const count = { n: 0, frame };
    frame.addEventListener("load", () => count.n++);
    return count;
  });
  // No press: the run follows the reader's typing.
  await page.locator("#p .cm-content").press("ControlOrMeta+A");
  await page.keyboard.insertText(text("two", "rgb(2, 2, 2)"));
  await expect(h1).toHaveText("two");
  await expect(h1).toHaveCSS("color", "rgb(2, 2, 2)");
  expect(await seen()).toEqual(before);
  expect(await loads.evaluate(({ n, frame }) => [n, frame.isConnected])).toEqual([0, true]);
});

test("a page takes the site's colour scheme, and its own where it names one", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await openPage(page, `${RENDERERS_FULL}/page.html`);
  const site = (scheme: string) =>
    page.evaluate((s) => {
      document.documentElement.style.colorScheme = s;
    }, scheme);
  const ground = "p { background: light-dark(rgb(250, 250, 250), rgb(5, 5, 5)) }";
  const p = drawn(page).locator("p");
  const light = "rgb(250, 250, 250)";
  const dark = "rgb(5, 5, 5)";
  const canvas = () =>
    drawn(page)
      .locator("html")
      .evaluate((html) => getComputedStyle(html).backgroundColor);
  await site("dark");
  await page.evaluate(() => {
    document.documentElement.style.background = "rgb(1, 2, 3)";
  });
  for (const own of ["", ":root { color-scheme: light dark }"]) {
    await draw(page, `<style>${ground} ${own}</style><p>${own}</p>`);
    await expect(p).toHaveText(own);
    await expect(p).toHaveCSS("background-color", dark);
    // The browser's ground for a dark page is not the site's, which is there.
    expect(await canvas()).toBe("rgb(1, 2, 3)");
    // The site's switch reaches a page that is drawn.
    await site("light");
    await expect(p).toHaveCSS("background-color", light);
    expect(await canvas()).toBe("rgba(0, 0, 0, 0)");
    await site("dark");
    await expect(p).toHaveCSS("background-color", dark);
  }
  for (const own of [
    "<style>:root { color-scheme: light }</style>",
    '<meta name="color-scheme" content="light">',
  ]) {
    await draw(page, `<style>${ground}</style>${own}<p>its own</p>`);
    await expect(p).toHaveText("its own");
    await expect(p).toHaveCSS("background-color", light);
    expect(await canvas()).toBe("rgba(0, 0, 0, 0)");
  }
  // A ground of its own stays, on the body too.
  await draw(page, "<style>body { background: rgb(9, 8, 7) }</style><p>ground</p>");
  await expect(p).toHaveText("ground");
  expect(await canvas()).toBe("rgba(0, 0, 0, 0)");
});

test("a package's own renderer is light or dark as the page is, with the page's colour behind it (D13)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await openPage(page, `${RENDERERS_FULL}/links.html`);
  const el = page.locator("#links");
  const looks = async (scheme: string, ground: string) => {
    await page.evaluate(
      ([scheme, ground]) => {
        Object.assign(document.documentElement.style, { colorScheme: scheme, background: ground });
      },
      [scheme, ground] as const,
    );
    await el.locator(".pg-run").click();
    await expect(el.locator(".pg-output")).toHaveAttribute("data-status", "ok");
    const row = el.frameLocator("iframe.pg-render-frame").frameLocator("iframe").locator(".row");
    await expect(row.first()).toBeVisible();
    return row.first().evaluate((row) => {
      const { colorScheme, backgroundColor } = getComputedStyle(document.documentElement);
      return [colorScheme, backgroundColor, getComputedStyle(row).color];
    });
  };
  const [scheme, ground, text] = await looks("dark", "rgb(1, 2, 3)");
  expect([scheme, ground]).toEqual(["dark", "rgb(1, 2, 3)"]);
  // White, or nearly so in Firefox.
  expect(text).toMatch(/^rgb\(25\d, 25\d, 25\d\)$/);
  // On a light page nothing is set: the page shows through.
  expect(await looks("light", "rgb(250, 251, 252)")).toEqual([
    "normal",
    "rgba(0, 0, 0, 0)",
    "rgb(0, 0, 0)",
  ]);
});

test("a page with a viewport tag has a slider for its width, by key and by pointer", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await openPage(page, `${RENDERERS_FULL}/page.html`);
  const slider = page.locator("#p").getByRole("slider", { name: "Page width" });
  const css =
    "p::after { content: 'wide' } @media (width < 400px) { p::after { content: 'narrow' } }";
  const says = () =>
    drawn(page)
      .locator("p")
      .evaluate((p) => [getComputedStyle(p, "::after").content, innerWidth]);
  await draw(page, `<style>${css}</style><p>text`);
  await expect(drawn(page).locator("p")).toHaveText("text");
  await expect(slider).toHaveCount(0);
  await draw(
    page,
    `<meta name="viewport" content="width=device-width"><style>${css}</style><p>text</p>`,
  );
  await expect(slider).toBeVisible();
  // Its words are the interface's, in an item in the letters of code.
  const looks = (selector: string) =>
    page
      .locator(`#p ${selector}`)
      .evaluate((e) => [getComputedStyle(e).fontSize, getComputedStyle(e).fontFamily]);
  expect(await looks(".pg-page-width")).toEqual(await looks(".pg-run"));
  const room = await page.locator("#p .pg-item-custom").evaluate((box) => box.clientWidth);
  await expect(slider).toHaveAttribute("aria-valuetext", `${room} px`);
  expect(await says()).toEqual(['"wide"', room]);
  await slider.focus();
  await page.keyboard.press("Home");
  await expect(slider).toHaveAttribute("aria-valuetext", "200 px");
  await expect.poll(says).toEqual(['"narrow"', 200]);
  await page.keyboard.press("ArrowRight");
  await expect.poll(says).toEqual(['"narrow"', 210]);
  // The next page keeps the width.
  await draw(
    page,
    `<meta name="viewport" content="width=device-width"><style>${css}</style><p>b</p>`,
  );
  await expect(drawn(page).locator("p")).toHaveText("b");
  await expect.poll(says).toEqual(['"narrow"', 210]);
  const box = await slider.boundingBox();
  if (!box) throw new Error("the slider has no box");
  await page.mouse.move(box.x + 8, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width + 20, box.y + box.height / 2, { steps: 4 });
  await page.mouse.up();
  await expect.poll(says).toEqual(['"wide"', room]);
  // Without the tag there is no slider, and no width left of it.
  await slider.press("Home");
  await draw(page, `<style>${css}</style><p>c`);
  await expect(drawn(page).locator("p")).toHaveText("c");
  await expect(slider).toHaveCount(0);
  await expect.poll(says).toEqual(['"wide"', room]);
});

test("what moves by itself for more than five seconds has a Pause button, which no style covers", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await openPage(page, `${RENDERERS_FULL}/page.html`);
  const pause = page.locator("#p").getByRole("button", { name: "Pause motion" });
  const turn = "@keyframes turn { from { opacity: 0.5 } to { opacity: 1 } }";
  const css = (rule: string) => `<style>${turn} ${rule}</style>`;
  /** Whether the page moves over a tenth of a second. */
  const moves = () =>
    drawn(page)
      .locator("body")
      .evaluate(async (body) => {
        const now = () =>
          JSON.stringify([
            document.getAnimations().map((a) => a.currentTime),
            [...body.querySelectorAll("svg")].map(
              (s) => s instanceof SVGSVGElement && s.getCurrentTime(),
            ),
          ]);
        const before = now();
        await new Promise((go) => setTimeout(go, 100));
        return now() !== before;
      });
  // Short, held by its own style, or only for a reader who has not asked for less motion.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await draw(
    page,
    `${css("b { animation: turn 0.2s 3 } i { animation: turn 9s infinite paused } @media (prefers-reduced-motion: no-preference) { u { animation: turn 9s infinite } }")}<b>1</b><i>2</i><u>3</u>`,
  );
  await expect(drawn(page).locator("u")).toHaveText("3");
  await expect.poll(moves).toBe(false);
  await expect(pause).toHaveCount(0);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect(pause).toBeVisible();

  const drawings = [
    // It would cover all there is.
    `${css("b { animation: turn 1s infinite; position: fixed; inset: -1000px; z-index: 2147483647; background: red }")}<b>css</b>`,
    '<svg viewBox="0 0 9 9"><rect width="9" height="9"><animate attributeName="x" to="9" dur="1s" repeatCount="indefinite"/></rect></svg>',
    // Two that begin each other go on for good.
    '<svg viewBox="0 0 9 9"><rect width="9" height="9"><animate id="a" attributeName="x" to="9" dur="1s" begin="0s;b.end"/><animate id="b" attributeName="y" to="9" dur="1s" begin="a.end"/></rect></svg>',
    "<marquee>old</marquee>",
    // Named as what can be paused, and MathML's and SVG's own.
    `${css("b { animation: turn 60s infinite }")}<math><svg></svg></math><svg><marquee></marquee></svg><b>css</b>`,
  ];
  for (const html of drawings) {
    await draw(page, `${html}<p>${drawings.indexOf(html)}</p>`);
    await expect(drawn(page).locator("p")).toHaveText(String(drawings.indexOf(html)));
    await expect(pause).toHaveAttribute("aria-pressed", "false");
    if (!html.startsWith("<marquee")) await expect.poll(moves).toBe(true);
    await pause.click();
    await expect(pause).toHaveAttribute("aria-pressed", "true");
    await expect.poll(moves).toBe(false);
    // The next page stands still too.
    await draw(page, `${html}<p>next</p>`);
    await expect(drawn(page).locator("p")).toHaveText("next");
    await expect.poll(moves).toBe(false);
    await pause.press("Enter");
    if (!html.startsWith("<marquee")) await expect.poll(moves).toBe(true);
  }
  // It goes with what moved. An animation that would set an address was taken out, and moves nothing.
  const icon =
    '<svg viewBox="0 0 9 9"><g id="i"></g><use href="#i"><animate attributeName="href" to="#j" dur="1s" repeatCount="indefinite"/></use></svg>';
  await draw(page, `${icon}<p>still</p>`);
  await expect(drawn(page).locator("p")).toHaveText("still");
  await expect(pause).toHaveCount(0);
});

test("the site's page goes around the reader's part", { tag: "@cross-browser" }, async ({
  page,
}) => {
  await openPage(page, `${RENDERERS_FULL}/page-around.html`);
  await page.locator("#p .pg-run").click();
  await expect(drawn(page).locator("html[lang=nl] main.card > p")).toHaveText("one");
  await expect(drawn(page).locator("main.card > p")).toHaveCSS("color", "rgb(1, 2, 3)");
  await expect(drawn(page).locator("body > footer")).toHaveText("the site's");
});

// The DOM lets a named element win over a member of a document or of a form
// (`LegacyOverrideBuiltIns`): a page's `<img name=body>` must not keep it from being drawn, followed
// or paused.
test("a page that names its elements as the DOM's members is drawn, follows the text and has its Pause", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await openPage(page, `${RENDERERS_FULL}/page.html`);
  await page.locator("#p").evaluate((p) => p.setAttribute("live", "page"));
  const pause = page.locator("#p").getByRole("button", { name: "Pause motion" });
  // Of Document: what the renderer reads of a parsed page and of its own document. Of a form: what
  // it reads of a node.
  const document_ = [
    "title",
    "head",
    "body",
    "documentElement",
    "querySelector",
    "querySelectorAll",
    "getAnimations",
    "getElementById",
    "importNode",
    "adoptedStyleSheets",
    "timeline",
    "addEventListener",
  ];
  const form = [
    "attributes",
    "childNodes",
    "nodeName",
    "nodeType",
    "nodeValue",
    "hasAttribute",
    "getAttribute",
    "removeAttribute",
    "setAttributeNode",
    "isEqualNode",
    "appendChild",
    "insertBefore",
    "removeChild",
    "replaceChild",
    "closest",
    "getBoundingClientRect",
    "scrollIntoView",
    "focus",
    "remove",
    "replaceWith",
    "append",
  ];
  const hostile = (heading: string) =>
    `<style>@keyframes turn { to { rotate: 1turn } } i { animation: turn 60s infinite } section { height: 100vh }</style>
    ${document_.map((name) => `<img name="${name}" alt=""><form name="${name}"></form>`).join("")}
    <form id="f">${form.map((name) => `<input name="${name}">`).join("")}</form>
    <h1>${heading}</h1><i>turns</i><details><summary>more</summary>less</details><section>a</section>`;
  // The page's own names hide the document's members from Playwright's selectors too: the drawn
  // document is read through the prototypes.
  const read = async (what: "h1" | "details") => {
    const outer = await (
      await page.locator("#p iframe.pg-render-frame").elementHandle()
    )?.contentFrame();
    return outer
      ?.childFrames()[0]
      ?.evaluate((tag) => {
        const found = Document.prototype.querySelector.call(document, tag) as HTMLElement | null;
        return tag === "h1"
          ? (found?.textContent ?? "")
          : (found as HTMLDetailsElement | null)?.open;
      }, what)
      .catch(() => undefined); // The frame's first document is replaced while it is read.
  };
  await draw(page, hostile("one"));
  await expect.poll(() => read("h1")).toBe("one");
  await expect(pause).toBeVisible();
  // A tall page is held to its own height.
  expect(await settled(page.locator("#p iframe.pg-render-frame"))).toBeLessThanOrEqual(400);
  const outer = await (
    await page.locator("#p iframe.pg-render-frame").elementHandle()
  )?.contentFrame();
  await outer?.childFrames()[0]?.evaluate(() => {
    (Document.prototype.querySelector.call(document, "details") as HTMLDetailsElement).open = true;
  });
  await page.locator("#p .cm-content").press("ControlOrMeta+A");
  await page.keyboard.insertText(hostile("two"));
  await expect.poll(() => read("h1")).toBe("two");
  // In place: what the reader opened is still open.
  expect(await read("details")).toBe(true);
  await pause.click();
  await expect(pause).toHaveAttribute("aria-pressed", "true");
});

test("a page without a title keeps its head, a fast SVG animation has no Pause, a link to an encoded id goes there", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await openPage(page, `${RENDERERS_FULL}/page.html`);
  await page.locator("#p").evaluate((p) => p.setAttribute("live", "page"));
  const text = (word: string) =>
    `<style>p { color: rgb(1, 2, 3) }</style><p>${word}</p>
    <svg viewBox="0 0 9 9"><rect width="9" height="9"><animate attributeName="x" to="9" dur="500ms" repeatCount="2"/></rect></svg>
    <a id="to" href="#%C3%BCber">to</a><div style="height: 3000px"></div><h2 id="über">end</h2>`;
  await draw(page, text("one"));
  await expect(drawn(page).locator("p")).toHaveText("one");
  const head = () =>
    drawn(page)
      .locator("head")
      .evaluate((h) => {
        return [...h.children].map((c) => c.tagName);
      });
  const tags = await head();
  // Mark the page's own style: a head drawn anew would lose the mark.
  await drawn(page)
    .locator("head > style")
    .last()
    .evaluate((s) => {
      (s as Element & { kept?: boolean }).kept = true;
    });
  await page.locator("#p .cm-content").press("ControlOrMeta+A");
  await page.keyboard.insertText(text("two"));
  await expect(drawn(page).locator("p")).toHaveText("two");
  expect(await head()).toEqual(tags);
  expect(
    await drawn(page)
      .locator("head > style")
      .last()
      .evaluate((s) => (s as Element & { kept?: boolean }).kept),
  ).toBe(true);
  await expect(page.locator("#p").getByRole("button", { name: "Pause motion" })).toHaveCount(0);
  await drawn(page).locator("#to").click();
  await expect(drawn(page).locator("h2")).toBeInViewport();
});

test("a link to a part of the page does not take the reader past the frame", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await openPage(page, `${RENDERERS_FULL}/page.html`);
  await page.evaluate(() => {
    const room = document.createElement("div");
    room.style.height = "9000px";
    document.body.append(room);
  });
  // A target the document cannot scroll to, and a jump that is slow: where it measures is not where it ends.
  await draw(
    page,
    `<style>html { scroll-behavior: smooth; overflow: hidden; height: 60px } body { margin: 0; height: 60px } #t { position: absolute; top: 3900px }</style>
    <a id="go" href="#t" style="display: block; height: 40px">go</a><div id="t">there</div>`,
  );
  await expect(drawn(page).locator("#go")).toBeVisible();
  await drawn(page).locator("#go").click();
  await page.waitForTimeout(1000);
  const [seen, end] = await page
    .locator("#p iframe.pg-render-frame")
    .evaluate((f) => [scrollY, f.getBoundingClientRect().bottom + scrollY]);
  expect(seen).toBeLessThanOrEqual(end);
});

test("a link to a part of the page shows it, in whatever boxes it is", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await openPage(page, `${RENDERERS_FULL}/page.html`);
  // Boxes that cut off, scroll and scroll sideways, each in the last, and a target that cannot get to the top of its own.
  await draw(
    page,
    `<a id="go" href="#t">go</a><main style="overflow: hidden"><div style="height: 6000px"></div>
    <div style="overflow: auto; height: 1500px"><div style="height: 2000px"></div>
    <div style="overflow-x: auto; width: 200px"><h2 id="t" style="margin-left: 900px; width: 100px">there</h2></div>
    <div style="height: 100px"></div></div><div style="height: 2000px"></div></main>`,
  );
  await drawn(page).locator("#go").click();
  // In the site's window: the frame and each box may cut it off.
  await expect(drawn(page).locator("#t")).toBeInViewport({ ratio: 1 });
});

test("a page whose height changes with every frame stops changing it", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await openPage(page, `${RENDERERS_FULL}/page.html`);
  const frame = page.locator("#p iframe.pg-render-frame");
  // Its own height follows the window's, which it makes: it does not end.
  await draw(page, "<style>body { margin: 0; height: calc(600px - 100vh) }</style><p>x</p>");
  await expect(drawn(page).locator("p")).toHaveText("x");
  await frame.evaluate((f) => {
    const count = { n: 0 };
    new MutationObserver((list) => {
      count.n += list.length;
    }).observe(f, { attributes: true, attributeFilter: ["style"] });
    (f as unknown as { changes: { n: number } }).changes = count;
  });
  const changes = () =>
    frame.evaluate((f) => (f as unknown as { changes: { n: number } }).changes.n);
  await page.waitForTimeout(9000);
  const before = await changes();
  await page.waitForTimeout(2000);
  expect(await changes()).toBe(before);
  // The next text is its own.
  await draw(page, "<p>y</p>");
  await expect(drawn(page).locator("p")).toHaveText("y");
});
