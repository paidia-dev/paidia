/**
 * Trusted Types (docs/plan.md D122): a page that enforces them
 * (`require-trusted-types-for 'script'; trusted-types paidia`, what `paidia headers
 * --trusted-types` prints) runs the framework with no violation, and its one policy makes
 * markup only inside the kernel's own `toNodes` call.
 *
 * The browser decides what a sink accepts, so these run in three browsers; a browser without
 * Trusted Types skips the enforcement with its reason (Chromium 83, Firefox 148, Safari 26).
 * A page whose `trusted-types` leaves out `paidia-loader` gets the loader's error that says so
 * (D143).
 * The pages are the default build served with the policy added to its header: the elements
 * with a server's diagnostics, hover, a graph (dagre), Vim's keymap and a Markdown hover
 * (`marked`), and the goals view with a tag's Markdown detail (D95).
 */
import { createHash } from "node:crypto";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { importMap } from "../packages/build/inline-scripts.ts";
import * as fc from "fast-check";
import { startTestServer, type TestServer } from "../packages/testing/serve.ts";
import { markup } from "./markup-arbitrary.ts";
import { openPage, servePage } from "./sites.ts";

const dir = process.env["E2E_DIR"] ?? join(import.meta.dirname, "..", ".cache", "e2e");

let server: TestServer;
test.beforeAll(async () => {
  server = await startTestServer({ dir, trustedTypes: ["paidia-test"] });
});
test.afterAll(async () => {
  await server.close();
});

/** Collects every policy violation and Trusted Types error the page reports. */
async function watch(page: Page): Promise<string[]> {
  const found: string[] = [];
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (event) => {
      // The inert document the property test parses into reports the handler attributes it keeps.
      if (!/trusted-types/.test(event.violatedDirective)) return;
      (window as unknown as { __tt: string[] }).__tt.push(
        `${event.violatedDirective}: ${event.sample}`,
      );
    });
    (window as unknown as { __tt: string[] }).__tt = [];
  });
  page.on("console", (message) => {
    const text = message.text();
    if (/Trusted ?Types?|TrustedHTML|TrustedScript|Refused to|require-trusted/i.test(text))
      found.push(text);
  });
  page.on("pageerror", (error) => found.push(error.message));
  return found;
}

const reported = (page: Page) =>
  page.evaluate(() => (window as unknown as { __tt: string[] }).__tt);

test("a page that enforces Trusted Types runs the elements, the editor, Vim and a graph with no violation", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const found = await watch(page);
  await openPage(page, `${server.url}/element.html`);
  test.skip(
    !(await page.evaluate(() => "trustedTypes" in window)),
    "this browser has no Trusted Types",
  );
  const first = page.locator("#first");
  const second = page.locator("#second");

  await test.step("run, outputs, diagnostics and a graph", async () => {
    await first.locator(".pg-run").click();
    await expect(first.locator(".pg-output")).toContainText('hello, echo "one"');
    await expect(second.locator(".cm-lintRange-error")).toHaveCount(1);
    await second.locator(".pg-run").click();
    await second.locator(".pg-tab", { hasText: "Graph" }).click();
    await expect(second.locator("svg.pg-item-graph .pg-graph-node")).toHaveCount(2);
  });

  await test.step("Vim's keymap", async () => {
    expect(await reported(page), "violations before Vim").toEqual([]);
    await first.evaluate((e) => e.setAttribute("keymap", "vim"));
    await expect(first.locator(".cm-vimMode, .cm-fat-cursor").first()).toBeAttached();
  });

  await test.step("a server's Markdown: hover is made by toNodes", async () => {
    const hover = await first.evaluate(async (e) => {
      type Lsp = { hover(at: number): Promise<{ text: string } | null> };
      type Ready = { ready: Promise<{ feature(name: "lsp"): Promise<Lsp> }> };
      return (await (await (e as unknown as Ready).ready).feature("lsp")).hover(2);
    });
    expect(hover?.text).toMatch(/echo: \d+ characters/);
  });

  expect(await reported(page), "violations").toEqual([]);
  expect(found, found.join("\n")).toEqual([]);

  // Last, since it is itself a violation: the page does enforce.
  await test.step("the sink is enforced", async () => {
    const outcome = await page.evaluate(() => {
      try {
        document.createElement("div").innerHTML = "<b>x</b>";
        return "assigned";
      } catch (error) {
        return (error as Error).name;
      }
    });
    expect(outcome).toBe("TypeError");
    // A page script cannot make the framework's policy again, nor one of its own: it has no way
    // to a TrustedHTML, so the policy's `createHTML` is never in reach outside `toNodes`.
    const policies = await page.evaluate(() =>
      ["paidia", "other"].map((name) => {
        try {
          (
            window as unknown as {
              trustedTypes: { createPolicy(name: string, rules: object): unknown };
            }
          ).trustedTypes.createPolicy(name, { createHTML: (text: string) => text });
          return `${name}: made`;
        } catch (error) {
          return `${name}: ${(error as Error).name}`;
        }
      }),
    );
    expect(policies).toEqual(["paidia: TypeError", "other: TypeError"]);
  });
});

test("under the policy, toNodes gives nodes that parse again to the same tree", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await watch(page);
  await openPage(page, `${server.url}/`);
  await expect(page.locator("html[data-ready=true]")).toBeAttached();
  test.skip(
    !(await page.evaluate(() => "trustedTypes" in window)),
    "this browser has no Trusted Types",
  );
  await fc.assert(
    fc.asyncProperty(markup, async (input) => {
      const out = await page.evaluate((m) => window.harness.toNodes(m), input);
      expect(out.outside, out.html).toEqual([]);
      expect(out.stable, out.html).toBe(true);
    }),
    { numRuns: 100 },
  );
  expect(await reported(page), "violations").toEqual([]);
});

/** A page of the test server, written here: the playgrounds its test needs, with the default's own scripts. */
function pageOf(title: string, body: string[]): string {
  return [
    "<!doctype html>",
    `<html lang="en"><head><meta charset="utf-8"><title>${title}</title>`,
    '<link rel="stylesheet" href="/element/static.css">',
    '<script type="module" src="/element/define.js"></script></head>',
    `<body><main>${body.join("\n")}</main></body></html>`,
  ].join("\n");
}

test("a page that enforces Trusted Types runs marks, compare, the input fields, copy, download, rename, code actions and the goals view with no violation", {
  tag: "@cross-browser",
}, async ({ page, context, browserName }) => {
  const found = await watch(page);
  if (browserName === "chromium")
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const pages: Record<string, string> = {
    "/tt-marks.html": pageOf("marks", [
      '<paidia-playground id="mk" language="links" base="/" bands toolbar="run pin" markers="{1} ins={3} &quot;beta&quot;"><pre><code>alpha\nbeta\ngamma</code></pre></paidia-playground>',
      '<paidia-output id="cmp" for="mk" output="run" compare="pinned"></paidia-output>',
      '<paidia-playground id="df" language="links" base="/" diff><pre><code> alpha\n-beta\n+BETAX\n gamma</code></pre></paidia-playground>',
    ]),
    "/tt-input.html": pageOf("input", [
      '<paidia-playground id="p" language="echo" base="/" title="My demo" argv="--page" inputs toolbar="run copy download"><pre><code>hello</code></pre></paidia-playground>',
    ]),
    "/tt-requests.html": pageOf("requests", [
      '<paidia-playground id="r" language="checker" base="/" scope="r" start="focus" toolbar="format rename code-actions"><pre><code>let foo = 1   \nfn {\n  foo\n}\nTODO later</code></pre></paidia-playground>',
    ]),
    "/tt-steps.html": pageOf("steps", [
      '<paidia-playground id="st" language="steps" base="/" toolbar="step"><pre><code>intro n.\nsimpl.</code></pre></paidia-playground>',
    ]),
  };
  // Each page keeps the server's headers, its policy with Trusted Types among them.
  for (const [path, body] of Object.entries(pages))
    await servePage(page, `${server.url}${path}`, body);

  await openPage(page, `${server.url}/tt-marks.html`);
  test.skip(
    !(await page.evaluate(() => "trustedTypes" in window)),
    "this browser has no Trusted Types",
  );
  const mk = page.locator("#mk");
  const df = page.locator("#df");
  await test.step("marks, a diff fence, bands and the compare pane", async () => {
    await expect(mk.locator(".cm-line.pg-line-ins")).toContainText("gamma");
    await expect(df.locator(".pg-removed")).toContainText("beta");
    await mk.locator(".pg-run").click();
    await expect(mk.locator(".pg-item-code .pg-map[data-pg-band]").first()).toContainText("ALPHA");
    await mk.getByRole("button", { name: /pin/i }).click();
    await mk.locator(".cm-content").click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type("x");
    await mk.locator(".pg-run").click();
    await expect(page.locator("#cmp").locator(".pg-diff-ins").first()).toContainText("GAMMAX");
  });

  await test.step("the input fields, Copy and Download", async () => {
    await openPage(page, `${server.url}/tt-input.html`);
    const own = page.locator("#p");
    const fields = own.locator(".pg-input");
    await fields.getByLabel("Input").fill("|IN");
    await own.locator(".pg-run").click();
    await expect(own.locator(".pg-output")).toContainText("hello|IN");
    if (browserName === "chromium") {
      await own.getByRole("button", { name: "Copy", exact: true }).click();
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("hello");
    }
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      own.getByRole("button", { name: "Download", exact: true }).click(),
    ]);
    expect(download.suggestedFilename()).toBe("My-demo.zip");
  });

  await test.step("a static view with notes a build answered (D96)", async () => {
    await openPage(page, `${server.url}/static-notes.html`);
    await expect(page.locator("#noted .pg-note-hover")).toHaveCount(1);
    await expect(page.locator("#noted .cm-editor")).toBeVisible();
    expect(await page.locator("#injected").count()).toBe(0);
  });

  await test.step("rename and code actions", async () => {
    await openPage(page, `${server.url}/tt-requests.html`);
    const r = page.locator("#r");
    await expect(r.locator(".cm-editor")).toBeVisible();
    await r.locator(".cm-content").click();
    for (const name of ["format", "rename", "code-actions"])
      await expect(r.locator(`button[part~=${name}]`)).toBeEnabled({ timeout: 15000 });
    // The server's keys reach the editor with its marks, after it is ready (chunks of their own).
    await expect(r.locator(".cm-lintRange-warning")).toHaveCount(1);
    await page.keyboard.press("ControlOrMeta+Home");
    for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowRight");
    await page.keyboard.press("F2");
    const input = r.locator(".pg-rename-input");
    await input.fill("bar");
    await input.press("Enter");
    await expect
      .poll(() => page.evaluate(() => (document.getElementById("r") as { value?: string }).value))
      .toContain("let bar = 1");
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.press("Home");
    await page.keyboard.press("Control+.");
    await expect(r.locator(".pg-list li")).toHaveText(["Replace TODO with DONE"]);
    await page.keyboard.press("Enter");
    await r.locator("button[part~='format']").click();
  });

  await test.step("the goals view and a tag's Markdown detail (D95)", async () => {
    await openPage(page, `${server.url}/tt-steps.html`);
    const st = page.locator("#st");
    await st.getByRole("button", { name: "Step", exact: true }).click();
    await expect(st.locator(".pg-item-goals")).toContainText("n : nat");
    await st.locator(".pg-tag", { hasText: "nat" }).first().hover();
    await expect(st.locator(".pg-tag-detail strong")).toHaveText("nat");
  });

  expect(await reported(page), "violations").toEqual([]);
  expect(found, found.join("\n")).toEqual([]);
});

test("the session chip draws with no Trusted Types violation", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const found = await watch(page);
  await openPage(page, `${server.url}/sessions.html`);
  test.skip(
    !(await page.evaluate(() => "trustedTypes" in window)),
    "this browser has no Trusted Types",
  );
  const a = page.locator("#a");
  await expect(a.locator(".pg-session")).toContainText("Session nb · 0 runs");
  await a.evaluate((e) => (e as unknown as { run(o: string): Promise<unknown> }).run("session"));
  await expect(a.locator(".pg-session")).toContainText("Run 1");
  await a.locator(".pg-session").getByRole("button", { name: "Reset session" }).click();
  await expect(a.locator(".pg-session")).toContainText("Session nb · 0 runs");
  expect(await reported(page), "violations").toEqual([]);
  expect(found, found.join("\n")).toEqual([]);
});

test("a page whose trusted-types leaves out paidia-loader gets the error that names it", {
  tag: "@cross-browser",
}, async ({ page }) => {
  // The loader's own error (D143): what the directive must list, with the browser's reason as cause.
  // A table of the mapped directory, which the page's import map names (D151); the policy is asked
  // for before the first script, so the files need not be there.
  const prefix = "@paidia/core/cdn/mapped/";
  const table = JSON.stringify({
    prefix,
    chunks: { "define.js": { hash: `sha384-${"A".repeat(64)}`, imports: [] } },
  });
  const integrity = `sha384-${createHash("sha384").update(table).digest("base64")}`;
  const map = importMap(`${server.url}/tt/`, prefix);
  await page.route(`${server.url}/tt/cdn/mapped/chunks.json`, (route) =>
    route.fulfill({ contentType: "application/json", body: table }),
  );
  // A policy of its own, not the server's: the import map's hash and the loader's directive.
  await page.route(`${server.url}/tt-loader.html`, (route) =>
    route.fulfill({
      contentType: "text/html",
      headers: {
        "Content-Security-Policy": `default-src 'none'; script-src 'self' ${map.hash}; connect-src 'self'; require-trusted-types-for 'script'; trusted-types paidia`,
      },
      body: `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>loader</title>${map.element}<script type="module" src="/tt-loader.js"></script></head><body></body></html>`,
    }),
  );
  await page.route(`${server.url}/tt-loader.js`, (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: [
        'import { defineFrom } from "/element/loader.js";',
        `defineFrom("/tt/cdn/mapped/", { integrity: ${JSON.stringify(integrity)} }).then(`,
        '  () => { document.body.dataset.outcome = "loaded"; },',
        "  (error) => {",
        '    document.body.dataset.outcome = error.constructor.name + ": " + error.message;',
        '    document.body.dataset.cause = String(error.cause?.name ?? "");',
        "  },",
        ");",
      ].join("\n"),
    }),
  );
  await openPage(page, `${server.url}/tt-loader.html`);
  test.skip(
    !(await page.evaluate(() => "trustedTypes" in window)),
    "this browser has no Trusted Types",
  );
  const body = page.locator("body");
  await expect(body).toHaveAttribute("data-outcome", /^Error: /);
  await expect(body).toHaveAttribute(
    "data-outcome",
    /"paidia-loader".*`trusted-types` directive must list `paidia-loader`.*`paidia headers --trusted-types`/,
  );
  await expect(body).toHaveAttribute("data-cause", "TypeError");
});
