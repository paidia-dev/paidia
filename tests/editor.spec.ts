/**
 * The editor in real browsers, under the page's strict policy (no inline
 * styles, scripts only from 'self'): CodeMirror in a shadow root, colours
 * from the package's grammar before activation, and diagnostics and Run from
 * its server after (docs/plan.md D9–D11).
 */
import { drawnHosts } from "./drawn-hosts.ts";
import { FULL, openPage } from "./sites.ts";
import { expect, test } from "@playwright/test";
import * as fc from "fast-check";
import { markup } from "./markup-arbitrary.ts";

const SITE = FULL;
const URI = "playground:///ed/main.echo";

test("highlights, shows the server's diagnostics, runs on Mod+Enter, and breaks no policy", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const violations: string[] = [];
  page.on("console", (m) => {
    // Firefox notes that X-Frame-Options yields to frame-ancestors (D18): by design.
    const text = m.text();
    if (
      /Content.Security.Policy|Refused to/i.test(text) &&
      !/Ignoring .x-frame-options./i.test(text)
    )
      violations.push(text);
  });
  await openPage(page, `${SITE}/`);
  await expect(page.locator("html[data-ready=true]")).toBeAttached();
  await page.evaluate(() => window.harness.load("echo"));
  await page.evaluate((uri) => window.harness.editor("echo", uri, 'echo "hi"\n!wrong'), URI);

  const editor = page.locator("#editor-echo");
  // Playwright's locators pierce open shadow roots.
  await expect(editor.locator(".pg-t-keyword").first()).toHaveText("echo");
  await expect(editor.locator(".pg-t-string, .pg-t-string-expression").first()).toHaveText('"hi"');
  await expect(editor.locator(".cm-lintRange-error")).toHaveCount(1);
  const underline = await editor
    .locator(".cm-lintRange-error")
    .evaluate((el) => getComputedStyle(el).backgroundImage);
  expect(underline).toBe("none");

  await editor.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(" fixed");
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(editor).toHaveAttribute("data-ran", /wrong fixed/);

  expect(violations, violations.join("\n")).toEqual([]);
});

test("a feature's editor part is in every editor the playground makes, once", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await openPage(page, `${SITE}/`);
  await expect(page.locator("html[data-ready=true]")).toBeAttached();
  await page.evaluate(() => window.harness.editorPart("echo", "parted", { editor: "basic" }));
  const mark = page.locator("#parted .test-part");
  // One mark, of the rung it was made for (`toHaveText` with a string holds one element only).
  await expect(mark).toHaveText("basic");
  // A new label makes the editor again: the part is extended into the new one.
  await page.evaluate(() => window.harness.update("parted", { label: "Code with a part" }));
  await expect(page.locator("#parted .cm-content")).toHaveAttribute(
    "aria-label",
    "Code with a part",
  );
  await expect(mark).toHaveText("basic");
  // A higher rung keeps the editor: the part is made again for it.
  await page.evaluate(() => window.harness.update("parted", { editor: "full" }));
  await expect(mark).toHaveText("full");
});

test("a server's Markdown is reduced to formatting and safe links", async ({ page }) => {
  await openPage(page, `${SITE}/`);
  await expect(page.locator("html[data-ready=true]")).toBeAttached();
  const clean = async (html: string) =>
    (await page.evaluate((h) => window.harness.toNodes(h), html)).html;

  expect(await clean('<p>a <em>b</em> <code class="x" style="color:red">c</code></p>')).toBe(
    "<p>a <em>b</em> <code>c</code></p>",
  );
  expect(await clean('<a href="https://example.org/" onclick="x()">l</a>')).toBe(
    '<a href="https://example.org/" rel="noopener noreferrer" target="_blank">l</a> <bdi>(example.org)</bdi>',
  );
  // What draws a text backwards is in none, a tooltip's neither (D115).
  expect(await clean('<abbr title="a&#x202E;b">c&#x202E;d</abbr>')).toBe(
    '<abbr title="ab">cd</abbr>',
  );
  // A link shows where it goes; one that could carry a long query or fragment is its text only (D115).
  expect(await clean(`<a href="https://example.org/?${"q".repeat(80)}">l</a>`)).toBe(
    "<span>l</span>",
  );
  expect(await clean('<a href="#top">l</a>')).toBe(
    '<a href="#top" rel="noopener noreferrer" target="_blank">l</a>',
  );
  for (const href of [
    "javascript:x()",
    " JaVaScRiPt:x()",
    "data:text/html,x",
    "//evil.test/",
    "x.html",
  ])
    expect(await clean(`<a href="${href}">l</a>`)).toBe(
      '<a rel="noopener noreferrer" target="_blank">l</a>',
    );
  // Dropped with what they hold.
  for (const html of [
    "<script>x()</script>",
    '<img src="https://evil.test/x" onerror="x()">',
    '<svg><a href="https://evil.test/">s</a></svg>',
    "<math><mi>x</mi></math>",
    '<video src="https://evil.test/v"></video>',
    '<form action="https://evil.test/"><input name="q"></form>',
    "<style>*{}</style>",
    '<iframe srcdoc="x"></iframe>',
  ])
    expect(await clean(`<div>${html}</div>`)).toBe("<div></div>");
  // A raw-text parent must not let the next parse end an attribute early.
  expect(
    await clean('<noscript><p title="</noscript><img src=x onerror=x()>"></p></noscript>'),
  ).not.toMatch(/<img|<noscript/);
  // Unknown elements become spans (blocks: divs) and keep their text; their attributes go.
  expect(await clean('<custom-tag is="x">kept <b>bold</b></custom-tag>')).toBe(
    "<span>kept <b>bold</b></span>",
  );
  expect(await clean("<section>s</section>")).toBe("<div>s</div>");
  // Whatever comes out has no script, handler or style attribute when parsed again.
  const out = await clean(
    '<b onmouseover="x()" style="a:b">x</b><a ping="https://evil.test/" href="#f">y</a>',
  );
  expect(out).not.toMatch(/onmouseover|style=|ping=/);
  // A list on Object.prototype keeps nothing: the attribute table is read by its own keys.
  await page.evaluate(() => Object.assign(Object.prototype, { p: ["onclick"] }));
  const polluted = await clean('<p onclick="x()">a</p>');
  await page.evaluate(() => Reflect.deleteProperty(Object.prototype, "p"));
  expect(polluted).toBe("<p>a</p>");
});

test("a link in a server's Markdown opens the address it shows, whatever the page's own (D115)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await openPage(page, `${SITE}/`);
  await expect(page.locator("html[data-ready=true]")).toBeAttached();
  /** What a reader sees of a link to `href`, and where it goes from a page of each scheme. */
  const link = (href: string) =>
    page.evaluate((h) => {
      const made = document.createElement("a");
      made.setAttribute("href", h);
      made.textContent = "l";
      const box = document.createElement("div");
      box.innerHTML = window.harness.toNodes(made.outerHTML).html;
      const to = box.querySelector("a")?.getAttribute("href");
      const opens = ["http", "https"].map(
        (scheme) => to && new URL(to, `${scheme}://site.example/book/ch1.html`).href,
      );
      return { shown: box.textContent, opens };
    }, href);

  for (const [href, host, address] of [
    // Without `//`, a page of the same scheme takes these for its own paths.
    [
      "https:docs.example.org/../../../logout",
      "docs.example.org",
      "https://docs.example.org/logout",
    ],
    ["https:/logout", "logout", "https://logout/"],
    ["http:/x", "x", "http://x/"],
    ["http:x/y", "x", "http://x/y"],
    ["https:\\\\docs.example.org\\x", "docs.example.org", "https://docs.example.org/x"],
    ["https:/\\docs.example.org/x", "docs.example.org", "https://docs.example.org/x"],
    ["https:/\t/docs.example.org/x", "docs.example.org", "https://docs.example.org/x"],
    ["https:\ndocs.exa\r\nmple.org/x", "docs.example.org", "https://docs.example.org/x"],
    ["HTTPS:DOCS.EXAMPLE.ORG/X", "docs.example.org", "https://docs.example.org/X"],
    // A space that a URL keeps, and the test of the scheme does not.
    ["\u00a0https://docs.example.org/x", "docs.example.org", "https://docs.example.org/x"],
    [
      "https://docs.example.org\\@evil.test/",
      "docs.example.org",
      "https://docs.example.org/@evil.test/",
    ],
  ] as const)
    expect(await link(href), href).toEqual({ shown: `l (${host})`, opens: [address, address] });
  expect(await link("\u00a0#top")).toEqual({
    shown: "l",
    opens: ["http://site.example/book/ch1.html#top", "https://site.example/book/ch1.html#top"],
  });
  // With a user name or a password it is text: a name looks like a host.
  for (const href of [
    "https://docs.example.org@evil.test/",
    "https://docs.example.org:443@evil.test/",
    "https://:secret@evil.test/",
    "https:docs.example.org@evil.test",
  ])
    expect(await link(href), href).toEqual({ shown: "l", opens: [undefined, undefined] });
});

test("a link's host is drawn in its own order, whatever the server wrote before it (D115)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const markdown = [
    // An override in the link's words, and before the link: it lasts to the end of the paragraph.
    "[\u202eE1](https://docs.example.org/1)",
    "See \u202ehere [E1](https://docs.example.org/2)",
    "See &#x202E;here [E1](https://docs.example.org/3)",
    // More of them than the bidirectional algorithm nests: from the 63rd on, no isolate holds.
    `See ${"\u202e".repeat(130)}here [E1](https://docs.example.org/4)`,
    // In a sentence from right to left, the first digit would stand after the letters.
    "\u2067[\u05d0\u05d1](https://4.example.org/)",
  ].join("\n\n");
  const hosts = [...Array(4).fill("(docs.example.org)"), "(4.example.org)"];
  await openPage(page, `${FULL}/markup.html`);
  const row = page.locator("#row0");
  for (const provenance of ["site", "foreign"] as const) {
    await row.evaluate(
      async (el, [text, provenance]) => {
        type Model = { loadText(text: string, options: { provenance: string }): void };
        (await (el as unknown as { ready: Promise<Model> }).ready).loadText(text, { provenance });
      },
      [`md:${markdown}`, provenance] as const,
    );
    await row.locator(".pg-run").click();
    await expect(row.locator(".pg-output")).toContainText("from roles");
    // The server has a worker of its own, which starts once the reader is in the code (D178).
    await row.locator(".cm-content").focus();
    await expect
      .poll(() =>
        row.evaluate(async (el) => {
          type Model = { state: { server: string } };
          return (await (el as unknown as { ready: Promise<Model> }).ready).state.server;
        }),
      )
      .toBe("ready");
    // The pointer at rest on the code, as an event: WebKit's own does not reach the editor here.
    const box = await row.locator(".cm-line").first().boundingBox();
    await row
      .locator(".cm-line")
      .first()
      .dispatchEvent("mousemove", {
        bubbles: true,
        composed: true,
        clientX: (box?.x ?? 0) + 20,
        clientY: (box?.y ?? 0) + 8,
      });
    const tooltip = row.locator(".cm-lsp-documentation");
    await expect(tooltip).toContainText("4.example.org");
    // Foreign code's answer is text, with no link (D115).
    await expect(tooltip.locator("a")).toHaveCount(provenance === "site" ? 5 : 0);
    expect(await drawnHosts(tooltip), provenance).toEqual(hosts);
  }
});

test("the HTML sink's nodes parse again to the same tree, and hold only listed elements and attributes", async ({
  page,
}) => {
  await openPage(page, `${SITE}/`);
  await expect(page.locator("html[data-ready=true]")).toBeAttached();
  await fc.assert(
    fc.asyncProperty(markup, async (input) => {
      const out = await page.evaluate((m) => window.harness.toNodes(m), input);
      expect(out.outside, out.html).toEqual([]);
      expect(out.stable, out.html).toBe(true);
    }),
    { numRuns: 400 },
  );
});

test("browser storage keeps programs, and of two saves from one version only one wins", async ({
  page,
}) => {
  await openPage(page, `${SITE}/`);
  await expect(page.locator("html[data-ready=true]")).toBeAttached();
  const result = await page.evaluate(async () => {
    const storage = window.harness.browserStorage(`test-${crypto.randomUUID()}`);
    const program = (text: string) => ({ language: "echo", files: [{ name: "a", text }] });
    const first = await storage.save("k", program("1"));
    const loaded = await storage.load("k");
    const saves = await Promise.allSettled([
      storage.save("k", program("2"), first.version),
      storage.save("k", program("3"), first.version),
    ]);
    return {
      loaded: loaded?.files[0]?.text,
      sameVersion: loaded?.version === first.version,
      states: saves.map((s) => s.status),
      reason: saves.flatMap((s) => (s.status === "rejected" ? [String(s.reason)] : [])),
      kept: (await storage.load("k"))?.files[0]?.text,
      listed: (await storage.list()).entries.length,
    };
  });
  expect(result).toMatchObject({ loaded: "1", sameVersion: true, listed: 1 });
  expect(result.states.toSorted()).toEqual(["fulfilled", "rejected"]);
  expect(result.reason[0]).toContain("changed since it was loaded");
  expect(["2", "3"]).toContain(result.kept);
});
