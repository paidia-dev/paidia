/**
 * The editor in real browsers, under the page's strict policy (no inline
 * styles, scripts only from 'self'): CodeMirror in a shadow root, colours
 * from the package's grammar before activation, and diagnostics and Run from
 * its server after (docs/plan.md D9–D11).
 */
import { FULL } from "./sites.ts";
import { expect, test } from "@playwright/test";
import fc from "fast-check";

const SITE = FULL;
const URI = "playground:///ed/main.echo";

// Once on the library client, once on the model's session (docs/plan.md D85).
for (const mode of ["client", "session"] as const)
  test(`${mode}: highlights, shows the server's diagnostics, runs on Mod+Enter, and breaks no policy`, async ({
    page,
  }) => {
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
    await page.goto(`${SITE}/`);
    await expect(page.locator("html[data-ready=true]")).toBeAttached();
    await page.evaluate(() => window.harness.load("echo"));
    await page.evaluate(
      ([uri, m]) =>
        window.harness.editor(
          "echo",
          uri as string,
          'echo "hi"\n!wrong',
          m as "client" | "session",
        ),
      [URI, mode],
    );

    const editor = page.locator("#editor-echo");
    // Playwright's locators pierce open shadow roots.
    await expect(editor.locator(".pg-t-keyword").first()).toHaveText("echo");
    await expect(editor.locator(".pg-t-string, .pg-t-string-expression").first()).toHaveText(
      '"hi"',
    );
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

test("a server's Markdown is reduced to formatting and safe links", async ({ page }) => {
  await page.goto(`${SITE}/`);
  await expect(page.locator("html[data-ready=true]")).toBeAttached();
  const clean = async (html: string) =>
    (await page.evaluate((h) => window.harness.toNodes(h), html)).html;

  expect(await clean('<p>a <em>b</em> <code class="x" style="color:red">c</code></p>')).toBe(
    "<p>a <em>b</em> <code>c</code></p>",
  );
  expect(await clean('<a href="https://example.org/" onclick="x()">l</a>')).toBe(
    '<a href="https://example.org/" rel="noopener noreferrer" target="_blank">l</a> (example.org)',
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
});

/** Markup a server could send: nested tags of every kind the parser treats apart, attributes and awkward text. */
const markup = (() => {
  const tags = fc.constantFrom(
    ..."a b p div span pre listing li ul ol dl dd dt h1 h2 table caption colgroup col tbody tr td th".split(
      " ",
    ),
    ..."section address custom-tag font nobr ruby rt marquee template select option form".split(
      " ",
    ),
    ..."textarea xmp noscript style script iframe object button img image svg math mi foreignobject".split(
      " ",
    ),
    ..."desc title body html head frameset details summary blockquote br hr".split(" "),
  );
  const attribute = fc.tuple(
    fc.constantFrom(
      ..."href title onclick style src srcdoc is xmlns lang colspan start target".split(" "),
    ),
    fc.constantFrom(
      "https://example.org/",
      "javascript:x()",
      " JaVaScRiPt:x()",
      "#f",
      "x.html",
      'a"b',
      "</noscript><img src=x onerror=x()>",
      "a&#13;b",
      "",
    ),
  );
  const text = fc.constantFrom(
    "x",
    " ",
    "\n",
    "\n\n",
    "<",
    ">",
    "&",
    "&lt;",
    '"',
    "</p>",
    "<!--",
    "-->",
    "<![CDATA[x]]>",
    "</",
    "\u00a0",
    "&#13;",
    "a\r\nb",
  );
  const { node } = fc.letrec<{ node: string; element: string }>((tie) => ({
    node: fc.oneof({ depthSize: "small" }, text, tie("element")),
    element: fc
      .record({
        tag: tags,
        attributes: fc.array(attribute, { maxLength: 2 }),
        children: fc.array(tie("node"), { maxLength: 4 }),
        close: fc.boolean(),
      })
      .map(
        ({ tag, attributes, children, close }) =>
          `<${tag}${attributes.map(([n, v]) => ` ${n}="${v}"`).join("")}>${children.join("")}${close ? `</${tag}>` : ""}`,
      ),
  }));
  return fc.array(node, { maxLength: 5 }).map((parts) => parts.join(""));
})();

test("the HTML sink's nodes parse again to the same tree, and hold only listed elements and attributes", async ({
  page,
}) => {
  await page.goto(`${SITE}/`);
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
  await page.goto(`${SITE}/`);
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
