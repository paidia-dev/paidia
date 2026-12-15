/**
 * `<paidia-playground>` on a page under the strict policy: the static code
 * before activation, a Run button that names the download, one engine (one
 * frame) shared by two playgrounds, outputs, and the second editor's
 * diagnostics once the first activated the language.
 */
import { FULL } from "./sites.ts";
import { expect, test } from "@playwright/test";

const SITE = FULL;

test("two playgrounds share one engine, and break no policy", { tag: "@cross-browser" }, async ({
  page,
}) => {
  const violations: string[] = [];
  page.on("console", (m) => {
    const text = m.text();
    if (
      /Content.Security.Policy|Refused to/i.test(text) &&
      !/Ignoring .x-frame-options./i.test(text)
    )
      violations.push(text);
  });
  await page.goto(`${SITE}/element.html`);
  const first = page.locator("#first");
  const second = page.locator("#second");

  // Before activation: highlighted code, a Run button with the download, no frame.
  await expect(first.locator(".pg-t-keyword").first()).toHaveText("echo");
  await expect(first.locator(".pg-run")).toHaveText(/^Run \(\d+ (B|kB)\)$/);
  expect(await page.locator("iframe").count()).toBe(0);

  await first.locator(".pg-run").click();
  await expect(first.locator(".pg-output")).toContainText('hello, echo "one"');
  await expect(first.locator(".pg-run")).toHaveText("Run");
  expect(await page.locator("iframe").count()).toBe(1);

  // Semantic tokens from the server: a class the grammar never gives.
  await expect(first.locator(".pg-t-type")).toHaveText("Shout");

  // The second shares the engine: no download, and its editor gets diagnostics.
  await expect(second.locator(".pg-run")).toHaveText("Run");
  await expect(second.locator(".cm-lintRange-error")).toHaveCount(1);
  // The element says what its editor shows: the `lsp` feature loads after the editor is made.
  await expect
    .poll(() =>
      second.evaluate((el) => (el as unknown as { diagnostics: unknown[] }).diagnostics.length),
    )
    .toBe(1);
  await second.locator(".pg-run").click();
  await expect(second.locator(".pg-output")).toContainText('echo "two"\n!wrong');
  expect(await page.locator("iframe").count()).toBe(1);

  // The other output, produced on change: its text cannot give it (a line with "!"), so it
  // answers error with the reason (D64).
  await second.locator(".pg-tab", { hasText: "Lines" }).click();
  await expect(second.locator(".pg-output")).toHaveAttribute("data-status", "error");
  await expect(second.locator(".pg-item-diagnostics")).toContainText("a bang");

  // A graph, laid out by the host and drawn as SVG.
  await second.locator(".pg-tab", { hasText: "Graph" }).click();
  await expect(second.locator("svg.pg-item-graph .pg-graph-node")).toHaveCount(2);
  await expect(second.locator("svg.pg-item-graph .pg-graph-edge")).toHaveCount(1);

  expect(violations, violations.join("\n")).toEqual([]);
});

test("keeps the reader's edits, restores them, and Reset brings the original back", async ({
  page,
}) => {
  await page.goto(`${SITE}/element.html`);
  const second = page.locator("#second");
  await expect(second.locator(".cm-content")).toContainText('echo "two"');
  await second.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(" kept");
  await page.waitForTimeout(1500);
  await page.reload();
  await expect(second.locator(".cm-content")).toContainText("!wrong kept");
  await second.locator(".pg-reset").click();
  await expect(second.locator(".cm-content")).not.toContainText("kept");
  await page.waitForTimeout(300);
  await page.reload();
  await expect(second.locator(".cm-content")).not.toContainText("kept");
});

test("a share link pre-fills one playground and runs nothing", async ({ page }) => {
  await page.goto(`${SITE}/element.html`);
  // The fragment's format: deflate-raw, then base64url (core/storage.ts).
  const payload = await page.evaluate(async () => {
    const bytes = new TextEncoder().encode(
      JSON.stringify({ language: "echo", files: [{ name: "main", text: "echo shared" }] }),
    );
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"));
    const out = new Uint8Array(await new Response(stream).arrayBuffer());
    return btoa(String.fromCharCode(...out))
      .replaceAll("+", "-")
      .replaceAll("/", "_")
      .replace(/=+$/, "");
  });
  // A fresh load, as a reader opens a link: a same-page fragment change reloads nothing.
  await page.goto("about:blank");
  await page.goto(`${SITE}/element.html#pg.first=${payload}`);
  await expect(page.locator("#first .cm-content")).toContainText("echo shared");
  await expect(page.locator("#second .cm-content")).toContainText('echo "two"');
  await page.waitForTimeout(500);
  expect(await page.locator("iframe").count()).toBe(0);

  // A new model, made when the site changes a `remake` attribute, holds the link's text as foreign,
  // and Reset brings the page's own text back, never the link's as the page's (D105).
  type El = HTMLElement & {
    value: string;
    defaultValue: string;
    reset(): Promise<void>;
    playground: { code: string; provenance: string };
  };
  const first = page.locator("#first");
  await first.evaluate((el) => {
    (window as unknown as { was: unknown }).was = (el as El).playground;
    el.setAttribute("argv", "-v");
  });
  await expect
    .poll(() =>
      first.evaluate((el) => (el as El).playground !== (window as unknown as { was: unknown }).was),
    )
    .toBe(true);
  expect(await first.evaluate((el) => (el as El).playground.provenance)).toBe("foreign");
  expect(await first.evaluate((el) => (el as El).playground.code)).toBe("echo shared");
  await first.evaluate((el) => (el as El).reset());
  expect(
    await first.evaluate((el) => [(el as El).value === (el as El).defaultValue, (el as El).value]),
  ).toEqual([true, expect.not.stringContaining("shared")]);
  expect(await first.evaluate((el) => (el as El).playground.provenance)).toBe("page");

  // The reader's text, kept through a new model, gives way to the page's on Reset too.
  const second = page.locator("#second");
  await second.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(" typed");
  await second.evaluate((el) => {
    (window as unknown as { was: unknown }).was = (el as El).playground;
    el.setAttribute("argv", "-v");
  });
  await expect
    .poll(() =>
      second.evaluate(
        (el) => (el as El).playground !== (window as unknown as { was: unknown }).was,
      ),
    )
    .toBe(true);
  expect(await second.evaluate((el) => (el as El).value)).toContain(" typed");
  await second.evaluate((el) => (el as El).reset());
  expect(
    await second.evaluate((el) => [
      (el as El).value === (el as El).defaultValue,
      (el as El).playground.provenance,
    ]),
  ).toEqual([true, "page"]);
});

test("the page's own run() of a link's program is refused until the reader has run it (D105)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await page.clock.install();
  await page.goto(`${SITE}/element.html`);
  const payload = await page.evaluate(async () => {
    const bytes = new TextEncoder().encode(
      JSON.stringify({ language: "echo", files: [{ name: "main", text: "echo from a link" }] }),
    );
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"));
    const out = new Uint8Array(await new Response(stream).arrayBuffer());
    return btoa(String.fromCharCode(...out))
      .replaceAll("+", "-")
      .replaceAll("/", "_")
      .replace(/=+$/, "");
  });
  await page.goto("about:blank");
  await page.goto(`${SITE}/element.html#pg.first=${payload}`);
  await expect(page.locator("#first .cm-content")).toContainText("echo from a link");
  type El = HTMLElement & { run(): Promise<unknown> };
  const call = () =>
    page.evaluate(() =>
      (document.getElementById("first") as El).run().then(
        () => "ran",
        (e: { code?: string }) => e.code ?? String(e),
      ),
    );
  expect(await call()).toBe("foreign-code");
  // Nothing started: no frame.
  expect(await page.locator("iframe").count()).toBe(0);
  // Out of the page past its grace period, the element drops its model and keeps the link's text;
  // the site writing that text back keeps it foreign, so the next model refuses it too.
  type Kept = HTMLElement & { value: string; playground: { provenance: string } | undefined };
  await page.evaluate(() => {
    const el = document.getElementById("first") as Kept;
    (window as unknown as { kept: Kept }).kept = el;
    el.remove();
  });
  await page.clock.runFor(31_000);
  expect(
    await page.evaluate(() => {
      const el = (window as unknown as { kept: Kept }).kept;
      const dropped = el.playground === undefined;
      const text = el.value;
      el.value = text;
      document.querySelector("main")?.prepend(el);
      return [dropped, text];
    }),
  ).toEqual([true, "echo from a link"]);
  expect(await call()).toBe("foreign-code");
  expect(await page.locator("#first").evaluate((el) => (el as Kept).playground?.provenance)).toBe(
    "foreign",
  );
  // The reader's own Run is the consent; the page's calls work after it.
  await page.locator("#first .pg-run").click();
  await expect(page.locator("#first .pg-output")).toContainText("from a link");
  expect(await call()).toBe("ran");
});

test("a check-only language activates instead of running", async ({ page }) => {
  await page.goto(`${FULL}/element.html`);
  const third = page.locator("#third");
  await expect(third.locator(".pg-run")).toHaveText(/^Activate \(\d+ (B|kB)\)$/);
  await expect(third.locator(".pg-tabs")).toHaveCount(0);
  await third.locator(".pg-run").click();
  await expect(third.locator(".pg-run")).toHaveCount(0);
  await expect(third.locator(".cm-lintRange-warning")).toHaveCount(1);
});

test("draws HTML in a renderer frame, where scripts stay put; a package's own kind needs the site's say (D109)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await page.goto(`${FULL}/element.html`);
  const second = page.locator("#second");
  await second.locator(".pg-run").click();
  await expect(second.locator(".pg-output")).toContainText("echo");
  await second.locator(".pg-tab", { hasText: "Rich" }).click();
  const frames = second.locator("iframe.pg-render-frame");
  await expect(frames).toHaveCount(1);
  await expect(second.locator(".pg-item-unknown")).toContainText("needs a renderer");
  await expect(frames.nth(0)).toHaveAttribute("sandbox", "allow-scripts");
  await expect(
    page.frameLocator("#second iframe.pg-render-frame >> nth=0").locator("b"),
  ).toHaveText("bold");
  const ran = await page
    .frameLocator("#second iframe.pg-render-frame >> nth=0")
    .locator("body")
    .evaluate(() => (window as unknown as { ran?: boolean }).ran ?? false);
  expect(ran).toBe(false);
  expect(await page.evaluate(() => (window as unknown as { ran?: boolean }).ran ?? false)).toBe(
    false,
  );
});

test("keymap=vim loads Vim's bindings, and switching back restores the default", async ({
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
  await page.goto(`${SITE}/element.html`);
  const first = page.locator("#first");
  const content = first.locator(".cm-content");
  await expect(content).toContainText("echo");
  const before = (await content.textContent()) ?? "";

  await first.evaluate((e) => e.setAttribute("keymap", "vim"));
  await expect(first.locator(".cm-vimMode, .cm-fat-cursor").first()).toBeAttached();
  await content.click();
  await page.keyboard.press("Escape");
  await page.keyboard.type("gg");
  await page.keyboard.press("0");
  // Normal mode: `x` deletes the first character instead of typing it.
  await page.keyboard.type("x");
  await expect(content).toHaveText(before.slice(1));
  // Ctrl/⌘+Enter still runs in normal mode.
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(first.locator(".pg-output")).toContainText('cho "one"');

  await first.evaluate((e) => e.setAttribute("keymap", "default"));
  await expect(first.locator(".cm-fat-cursor")).toHaveCount(0);
  await page.keyboard.type("x");
  await expect(content).toContainText("x");
  expect(violations, violations.join("\n")).toEqual([]);
});

test("in dark mode, a token set on an ancestor wins, and the active line is the playgrounds'", async ({
  page,
}) => {
  await page.goto(`${SITE}/element.html`);
  const first = page.locator("#first");
  await expect(first.locator(".cm-content")).toContainText("echo");
  // Dark by `color-scheme`, which every browser here honours (Playwright's
  // Firefox does not emulate prefers-color-scheme).
  await first.evaluate((e) => (e.style.colorScheme = "dark"));
  // A site's token on an ancestor of the element (CSSOM: no style attribute).
  await page.evaluate(() =>
    document.querySelector("main")?.style.setProperty("--pg-code-bg", "rgb(1, 2, 3)"),
  );
  await expect(first.locator(".cm-editor")).toHaveCSS("background-color", "rgb(1, 2, 3)");
  await first.locator(".cm-content").click();
  // A tint of the text colour: 5% of it.
  await expect(first.locator(".cm-activeLine")).toHaveCSS("background-color", /\/ 0\.05\)$/);
  // The Run button's text is dark on the dark theme's light accent.
  await expect(first.locator(".pg-run")).toHaveCSS("color", "rgb(16, 21, 28)");
});

test("a page that produces HTML: its markup stays, a move keeps the editor, its text is live, a form submits the code (D118)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await page.goto(`${SITE}/element.html`);
  await page.evaluate(() => {
    const form = document.createElement("form");
    form.id = "f";
    form.innerHTML =
      '<label id="l" for="g">Code</label><fieldset id="fs"><paidia-playground id="g" name="snippet" language="echo" base="/" chrome="none"><pre><code>echo "g"</code></pre></paidia-playground></fieldset><button id="after" type="button">After</button>';
    document.querySelector("main")?.append(form);
  });
  type El = HTMLElement & { value: string; defaultValue: string; run(): Promise<unknown> };
  const g = page.locator("#g");
  const content = g.locator(".cm-content");
  const value = () => g.evaluate((e) => (e as El).value);
  const light = () => g.evaluate((e) => e.innerHTML + [...e.getAttributeNames()].sort().join());
  await expect(content).toContainText('echo "g"');

  await test.step("typing and running leave the page's markup alone, and a label focuses the editor", async () => {
    const before = await light();
    // A real click: the label has a box (the gate's fontconfig maps the generic families, `modules/dev/e2e.nix`).
    await page.locator("#l").click();
    await expect(content).toBeFocused({ timeout: 10_000 });
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.type(" x");
    expect(await value()).toBe('echo "g" x');
    await g.evaluate((e) => void (e as El).run());
    await page.waitForTimeout(300);
    expect(await light()).toBe(before);
  });

  await test.step("a removal and reinsertion in one task keeps the editor and its undo history", async () => {
    await g.evaluate((e) => {
      (window as unknown as { kept: Element | null }).kept =
        e.shadowRoot?.querySelector(".cm-content") ?? null;
      const parent = e.parentNode as Node;
      e.remove();
      parent.appendChild(e);
    });
    await page.waitForTimeout(300);
    expect(
      await g.evaluate(
        (e) =>
          (window as unknown as { kept: Element }).kept ===
          e.shadowRoot?.querySelector(".cm-content"),
      ),
    ).toBe(true);
    await content.click();
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(value).toBe('echo "g"');
  });

  await test.step("the page's text is live: a new text replaces, the same text keeps, an echo is ignored", async () => {
    await g.evaluate((e) => {
      const code = e.querySelector("code") as Element;
      code.textContent = 'echo "new"';
    });
    await expect.poll(value).toBe('echo "new"');
    await content.click();
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.type("1");
    await g.evaluate((e) => {
      (e.querySelector("code") as Element).textContent = 'echo "new"';
    });
    await page.waitForTimeout(200);
    expect(await value()).toBe('echo "new"1');
    // The element reported 'echo "new"1'; a framework writes it back late, after more typing.
    await g.evaluate((e) => {
      const el = e as El;
      (window as unknown as { echoed: string }).echoed = el.value;
    });
    await page.keyboard.type("2");
    await g.evaluate((e) => {
      (e as El).value = (window as unknown as { echoed: string }).echoed;
    });
    await page.waitForTimeout(200);
    expect(await value()).toBe('echo "new"12');
  });

  await test.step("input and change carry the current value; the form submits it; reset restores the page's text", async () => {
    const seen = await g.evaluate((e) => {
      const log: string[] = [];
      (window as unknown as { log: string[] }).log = log;
      for (const type of ["input", "change"])
        e.addEventListener(type, () => log.push(`${type}:${(e as El).value}`));
      return log.length;
    });
    expect(seen).toBe(0);
    await content.click();
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.type("3");
    await page.locator("#after").click();
    const log = await page.evaluate(() => (window as unknown as { log: string[] }).log);
    expect(log).toContain('input:echo "new"123');
    expect(log.at(-1)).toBe('change:echo "new"123');
    expect(
      await page.evaluate(() =>
        new FormData(document.getElementById("f") as HTMLFormElement).get("snippet"),
      ),
    ).toBe('echo "new"123');
    await page.evaluate(() => (document.getElementById("f") as HTMLFormElement).reset());
    await expect.poll(value).toBe('echo "new"');
  });

  await test.step("a disabled fieldset makes it read-only", async () => {
    await page.evaluate(
      () => ((document.getElementById("fs") as HTMLFieldSetElement).disabled = true),
    );
    await expect(content).toHaveAttribute("aria-readonly", "true");
    await page.evaluate(
      () => ((document.getElementById("fs") as HTMLFieldSetElement).disabled = false),
    );
    await expect(content).not.toHaveAttribute("aria-readonly", "true");
  });
});

test("<paidia-control> draws or wraps a control, names its states, and an empty one keeps its box (D118)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await page.goto(`${SITE}/element.html`);
  await page.evaluate(() => {
    const main = document.querySelector("main") as HTMLElement;
    main.insertAdjacentHTML(
      "beforeend",
      '<paidia-playground id="h" language="echo" base="/" chrome="none"><pre><code>echo "h"</code></pre></paidia-playground><paidia-control id="drawn" for="h" name="run"></paidia-control><paidia-control id="wrapped" for="h" name="run"><button id="mine" type="button">Go</button></paidia-control><paidia-control id="edit" for="h" name="edit"></paidia-control>',
    );
  });
  const drawn = page.locator("#drawn button");
  await expect(drawn).toBeVisible();
  // The framework's button: the part `run`, its label, the name of the control.
  await expect(page.locator("#drawn")).toHaveAttribute("name", "run");
  expect(
    await page
      .locator("#drawn")
      .evaluate((e) => e.shadowRoot?.querySelector('[part="run"]') !== null),
  ).toBe(true);
  // A site's own button stays the control: pressed, it runs, and it is marked while running.
  await page.locator("#mine").click();
  await expect(page.locator("#h .cm-content")).toBeVisible();
  await expect
    .poll(() =>
      page
        .locator("#h")
        .evaluate(
          (e) =>
            (e as HTMLElement & { output(id: string): { status: string } }).output("run").status,
        ),
    )
    .toBe("ok");
  // Edit is hidden while the code is editable.
  expect(await page.locator("#edit").evaluate((e) => e.matches(":state(unavailable)"))).toBe(true);

  await test.step("a press on the site's own button before the control's chunk loads runs once (D61)", async () => {
    const early = await page.context().newPage();
    // The control's chunk arrives late; the playground's own is not held.
    await early.route("**/element/control-*.js", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      await route.continue();
    });
    await early.goto(`${SITE}/element.html`);
    await early.evaluate(() => {
      const main = document.querySelector("main") as HTMLElement;
      main.insertAdjacentHTML(
        "beforeend",
        '<paidia-playground id="e" language="echo" base="/" chrome="none"><pre><code>echo "e"</code></pre></paidia-playground><paidia-control id="early" for="e" name="run" load="eager"><button id="go" type="button">Go</button></paidia-control>',
      );
      const el = document.getElementById("e") as HTMLElement;
      const w = window as unknown as { starts: number };
      w.starts = 0;
      let was = false;
      el.addEventListener("playground-state", () => {
        const now = el.matches(":state(running)");
        if (now && !was) w.starts++;
        was = now;
      });
    });
    await early.locator("#go").click();
    await expect
      .poll(
        () =>
          early
            .locator("#e")
            .evaluate(
              (e) =>
                (e as never as { output(id: string): { status: string } }).output("run").status,
            ),
        { timeout: 15000 },
      )
      .toBe("ok");
    await early.waitForTimeout(1000);
    expect(await early.evaluate(() => (window as unknown as { starts: number }).starts)).toBe(1);
    await early.close();
  });
});
