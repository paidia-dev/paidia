/**
 * `<paidia-playground>` on a page under the strict policy: the static code
 * before activation, a Run button that names the download, one engine (one
 * frame) shared by two playgrounds, outputs, and the second editor's
 * diagnostics once the first activated the language.
 */
import { requestsOf } from "./rows.ts";
import { FULL, openPage, serveFile, servePage, shareLink } from "./sites.ts";
import { expect, test } from "@playwright/test";
import {
  ATTRIBUTES,
  type AttributeRow,
  CONTROL_ATTRIBUTES,
  OUTPUT_ATTRIBUTES,
  optionOf,
} from "../packages/data/attributes.ts";

const SITE = FULL;

/** A page that holds only what its test needs: the static view's sheet, the elements and `body`. */
const pageOf = (title: string, body: string): string =>
  [
    "<!doctype html>",
    `<html lang="en"><head><meta charset="utf-8"><title>${title}</title>`,
    '<link rel="stylesheet" href="/element/static.css">',
    `<script type="module" src="/element/define.js"></script></head><body><main>`,
    body,
    "</main></body></html>",
  ].join("\n");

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
  await openPage(page, `${SITE}/element.html`);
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
      second.evaluate(
        (el) =>
          (el as unknown as { playground: { snapshot: { diagnostics: unknown[] } } }).playground
            .snapshot.diagnostics.length,
      ),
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

test("an attribute's wrong value is one warning, with the element and what it takes (D228)", async ({
  page,
}) => {
  const warnings: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "warning") warnings.push(m.text());
  });
  const body = `
    <paidia-playground id="a" language="echo" base="/" editor="nome" tabs="run nope" live="run nope"
      toolbar="run zzz -rest" readonly="false" load="eager"><pre><code>echo "a"</code></pre></paidia-playground>
    <paidia-output for="a" load="eager" layout=""></paidia-output>
    <paidia-playground id="held" language="echo" base="/held/" load="eager"></paidia-playground>
    <paidia-output for="held" load="eager"></paidia-output>
    <paidia-playground id="gone" language="echo" base="/" load="eager"></paidia-playground>
    <paidia-output id="after" for="gone" load="eager"></paidia-output>
    <paidia-output for="b" load="eager"></paidia-output>`;
  // A name that was right stays right where the page takes that playground away at once, also one whose
  // package never came, so that its view was never drawn.
  await page.route("**/held/**", () => {});
  await page.addInitScript(() => {
    document.addEventListener(
      "playground-bind",
      ({ target }) => {
        if ((target as Element).id !== "after") return;
        for (const id of ["gone", "held"]) document.getElementById(id)?.remove();
      },
      true,
    );
  });
  await servePage(page, `${SITE}/wrong.html`, pageOf("Wrong", body));
  await openPage(page, `${SITE}/wrong.html`);
  // The value counts as absent: the whole editor, and the tab the package has.
  await expect(page.locator("#a .cm-content")).toHaveAttribute("contenteditable", "true");
  await expect(page.locator("#a").getByRole("tab")).toHaveCount(0);
  await expect
    .poll(() => warnings.sort())
    .toEqual([
      '<paidia-output> for="b": takes the id of a <paidia-playground> of the same document or shadow root, and none has this one',
      '<paidia-playground id="a"> editor="nome": takes "none", "plain", "basic", "full", not "nome"',
      expect.stringMatching(
        /^<paidia-playground id="a"> live="run nope": the package "echo" has no output "nope"; it has "run", /,
      ),
      expect.stringMatching(
        /^<paidia-playground id="a"> tabs="run nope": the package "echo" has no output, part or group "nope"; it has "run", /,
      ),
      '<paidia-playground id="a"> toolbar="run zzz -rest": "-rest" is no built-in control and no site control\'s name (a site\'s has a dot: acme.submit), and is left out',
      '<paidia-playground id="a"> toolbar="run zzz -rest": "zzz" is no built-in control and no site control\'s name (a site\'s has a dot: acme.submit), and is left out',
    ]);
  await expect(page.locator("#a").getByRole("button", { name: "Run" })).toBeVisible();
});

test("keeps the reader's edits, restores them, and Reset brings the original back", async ({
  page,
}) => {
  await openPage(page, `${SITE}/element.html`);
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
  // Undone, it is kept again at once, as the reader's (D171). The button takes no second press yet.
  await page.waitForTimeout(600);
  await second.locator(".pg-reset").click();
  await expect(second.locator(".cm-content")).toContainText("!wrong kept");
  await page.waitForTimeout(300);
  await page.reload();
  await expect(second.locator(".cm-content")).toContainText("!wrong kept");
  expect(
    await second.evaluate(
      (el) => (el as unknown as { playground: { provenance: string } }).playground.provenance,
    ),
  ).toBe("reader");
  // Right after typing, Reset is a step of its own for the editor's key too.
  await second.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(" again");
  await second.locator(".pg-reset").click();
  await expect(second.locator(".cm-content")).not.toContainText("kept");
  await second.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(second.locator(".cm-content")).toContainText("!wrong kept again");
  await second.locator(".pg-reset").click();
  await expect(second.locator(".cm-content")).not.toContainText("kept");
  await page.waitForTimeout(300);
  await page.reload();
  await expect(second.locator(".cm-content")).not.toContainText("kept");
});

test("Undo and Redo take the editor's own steps: whose the text was, and the focus, stay (D171)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await openPage(page, `${SITE}/element.html#${shareLink("first", "echo shared")}`);
  const first = page.locator("#first");
  await first.evaluate((el) => el.setAttribute("toolbar", "run reset undo redo"));
  const code = first.locator(".cm-content");
  const undo = first.getByRole("button", { name: "Undo", exact: true });
  const redo = first.getByRole("button", { name: "Redo", exact: true });
  const reset = first.locator('[part~="reset"]');
  /** The text, whose it is, and what the site's own `run()` of it comes to. */
  const now = () =>
    first.evaluate(async (el) => {
      const pg = (el as unknown as { playground: Record<"code" | "provenance", string> })
        .playground;
      const run = (pg as unknown as { run(): Promise<unknown> }).run();
      const ran = await run.then(
        () => "ran",
        (error: { code: string }) => error.code,
      );
      return [pg.code, pg.provenance, ran];
    });
  await expect(code).toHaveText("echo shared");
  await expect(undo).toHaveAttribute("aria-disabled", "true");
  await expect(undo).toHaveAttribute("aria-keyshortcuts", /^(Control|Meta)\+z$/);

  // Right after typing: Reset is a step of its own, and Undo gives what Undo reset does.
  const theirs = ["echo shared!", "foreign", "foreign-code"];
  await code.click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("!");
  await reset.click();
  await expect(redo).toHaveAttribute("aria-disabled", "true");
  await undo.click();
  await expect(code).toHaveText("echo shared!");
  expect(await now()).toEqual(theirs);
  await expect(reset).toHaveAccessibleName("Reset");
  await reset.click();
  await expect(reset).toHaveAccessibleName("Undo reset");
  await page.waitForTimeout(600);
  await reset.click();
  await expect(code).toHaveText("echo shared!");
  expect(await now()).toEqual(theirs);

  // A step into what was there before the site's other text.
  await first.evaluate((el) => {
    (el as unknown as { playground: { code: string } }).playground.code = "echo site";
  });
  expect((await now()).slice(1)).toEqual(["site", "ran"]);
  await undo.click();
  expect((await now()).slice(1)).toEqual(["foreign", "foreign-code"]);

  // A press leaves the focus in the editor, and on the button itself, also at the last step.
  await code.click();
  await redo.click();
  await expect(code).toBeFocused();
  await undo.focus();
  await expect(async () => {
    await page.keyboard.press("Enter");
    await expect(undo).toHaveAttribute("aria-disabled", "true", { timeout: 100 });
  }).toPass({ timeout: 10_000 });
  await undo.click({ force: true });
  await expect(undo).toBeFocused();
});

test("a share link pre-fills one playground and runs nothing", async ({ page }) => {
  await openPage(page, `${SITE}/element.html#${shareLink("first", "echo shared")}`);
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
    el.setAttribute("scope", "another");
  });
  await expect
    .poll(() =>
      first.evaluate((el) => (el as El).playground !== (window as unknown as { was: unknown }).was),
    )
    .toBe(true);
  expect(await first.evaluate((el) => (el as El).playground.provenance)).toBe("foreign");
  expect(await first.evaluate((el) => (el as El).playground.code)).toBe("echo shared");
  // It is still nobody's work: the next link opens in its place (D270).
  await page.evaluate((hash) => location.assign(`#${hash}`), shareLink("first", "echo next"));
  await expect(first.locator(".cm-content")).toContainText("echo next");
  await first.evaluate((el) => (el as El).reset());
  expect(
    await first.evaluate((el) => [(el as El).value === (el as El).defaultValue, (el as El).value]),
  ).toEqual([true, expect.not.stringContaining("shared")]);
  expect(await first.evaluate((el) => (el as El).playground.provenance)).toBe("site");

  // The reader's text, kept through a new model, gives way to the page's on Reset too.
  const second = page.locator("#second");
  await second.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(" typed");
  await second.evaluate((el) => {
    (window as unknown as { was: unknown }).was = (el as El).playground;
    el.setAttribute("scope", "another");
  });
  await expect
    .poll(() =>
      second.evaluate(
        (el) => (el as El).playground !== (window as unknown as { was: unknown }).was,
      ),
    )
    .toBe(true);
  // Theirs there too: a link that comes now waits (D270).
  await page.evaluate((hash) => location.assign(`#${hash}`), shareLink("second", "echo next"));
  await expect(second.getByRole("alert")).toContainText("This link has another program.");
  expect(await second.evaluate((el) => (el as El).value)).toContain(" typed");
  await second.evaluate((el) => (el as El).reset());
  expect(
    await second.evaluate((el) => [
      (el as El).value === (el as El).defaultValue,
      (el as El).playground.provenance,
    ]),
  ).toEqual([true, "site"]);
});

test("the page's own run() of a link's program is refused until the reader has run it (D105)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await page.clock.install();
  await openPage(page, `${SITE}/element.html#${shareLink("first", "echo from a link")}`);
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
    // The grace period starts in the next task.
    return new Promise((resolve) => setTimeout(resolve, 0));
  });
  // The clock jumps, and does not run: the frame would have none of that time to answer in (D231).
  await page.clock.fastForward(31_000);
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

test("the form state the browser restores after Back never makes a link's text the reader's (D105)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  // Served with `no-store`: Back loads the page again and the browser restores its form state.
  await page.route(`${SITE}/element.html`, async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      headers: { ...response.headers(), "cache-control": "no-store" },
    });
  });
  await openPage(page, `${SITE}/element.html#${shareLink("second", "echo from a link")}`);
  const second = page.locator("#second");
  await expect(second.locator(".cm-content")).toContainText("echo from a link");
  type El = HTMLElement & { value: string; playground: { provenance: string } };
  expect(await second.evaluate((el) => (el as El).playground.provenance)).toBe("foreign");
  // The link is gone from the address; Back comes to the page without it.
  await page.evaluate(() => history.replaceState(null, "", location.pathname));
  await openPage(page, `${SITE}/reader.html`);
  await page.goBack();
  await expect(second.locator(".cm-content")).toContainText('echo "two"');
  await page.waitForTimeout(500);
  expect(
    await second.evaluate((el) => [
      (el as El).value.includes("from a link"),
      (el as El).playground.provenance,
    ]),
  ).toEqual([false, "site"]);
});

test("a command presses a built-in control, or a site's that says command: true, and no command admits a link's program but the reader's Run (D137)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await openPage(page, `${SITE}/reader.html#${shareLink("a", "echo from a link")}`);
  test.skip(
    await page.evaluate(() => !("CommandEvent" in globalThis)),
    "the browser has no command events",
  );
  await expect(page.locator("#a .cm-content")).toContainText("echo from a link");
  // Two controls of the site, one a command and one not, and a button in the page for each. A
  // press records its event and asks for a run with it.
  await page.evaluate(async () => {
    const { defineControl } = (await import("/element/controls.js" as string)) as {
      defineControl(control: unknown): void;
    };
    const w = window as unknown as { pressed: Record<string, unknown>[] };
    w.pressed = [];
    const press =
      (name: string) =>
      async (pg: { run(o?: string, p?: unknown): Promise<unknown> }, event: Event) => {
        const seen: Record<string, unknown> = { name, type: event.type, trusted: event.isTrusted };
        w.pressed.push(seen);
        seen["run"] = await pg.run(undefined, { by: event }).then(
          () => "ran",
          (e: { code?: string }) => e.code ?? String(e),
        );
      };
    const state = () => ({ label: "Site" });
    defineControl({ name: "test.plain", state, press: press("test.plain") });
    defineControl({ name: "test.cmd", command: true, state, press: press("test.cmd") });
    for (const name of ["test.plain", "test.cmd"]) {
      const button = document.createElement("button");
      button.id = name.replace(".", "-");
      button.type = "button";
      button.textContent = name;
      button.setAttribute("commandfor", "a");
      button.setAttribute("command", `--${name}`);
      document.querySelector("main")?.append(button);
    }
  });
  const pressed = () =>
    page.evaluate(() => (window as unknown as { pressed: Record<string, unknown>[] }).pressed);

  await test.step("a synthetic command and a script's click() run nothing", async () => {
    await page.evaluate(() => {
      const a = document.getElementById("a") as HTMLElement;
      const CommandCtor = (
        globalThis as unknown as { CommandEvent: new (t: string, i: unknown) => Event }
      ).CommandEvent;
      for (const command of ["--run", "--test.cmd"])
        a.dispatchEvent(new CommandCtor("command", { command, source: a }));
      document.getElementById("site-run")?.click();
      document.getElementById("test-cmd")?.click();
    });
    await expect.poll(async () => (await pressed()).length).toBe(2);
    await page.waitForTimeout(500);
    expect(await page.locator("iframe").count()).toBe(0);
    expect((await pressed()).map((p) => p["run"])).toEqual(["foreign-code", "foreign-code"]);
  });

  await test.step("a real press of a site's control that is no command presses nothing", async () => {
    await page.locator("#test-plain").click();
    await page.waitForTimeout(500);
    expect((await pressed()).filter((p) => p["name"] === "test.plain")).toEqual([]);
  });

  await test.step("a real press of a site's command presses it with the reader's event, which runs no link's program", async () => {
    await page.locator("#test-cmd").click();
    await expect
      .poll(async () => (await pressed()).at(-1))
      .toEqual({ name: "test.cmd", type: "command", trusted: true, run: "foreign-code" });
    expect(await page.locator("iframe").count()).toBe(0);
  });

  await test.step("the reader's press of a site's --run runs it", async () => {
    await page.locator("#site-run").click();
    await expect(page.locator("#a .pg-output")).toContainText("from a link");
  });
});

test("a check-only language activates instead of running", async ({ page }) => {
  await openPage(page, `${FULL}/element.html`);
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
  await openPage(page, `${FULL}/element.html`);
  const second = page.locator("#second");
  await second.locator(".pg-run").click();
  await expect(second.locator(".pg-output")).toContainText("echo");
  await second.locator(".pg-tab", { hasText: "Rich" }).click();
  const frames = second.locator("iframe.pg-render-frame");
  await expect(frames).toHaveCount(1);
  await expect(second.locator(".pg-item-unknown")).toContainText("cannot be shown here");
  await expect(frames.nth(0)).toHaveAttribute("sandbox", "allow-scripts");
  // Its page has no title: the frame has the output's (D202).
  await expect(frames.nth(0)).toHaveAttribute("title", "Rich");
  await expect(
    page
      .frameLocator("#second iframe.pg-render-frame >> nth=0")
      .frameLocator("iframe")
      .locator("b"),
  ).toHaveText("bold");
  const ran = await page
    .frameLocator("#second iframe.pg-render-frame >> nth=0")
    .frameLocator("iframe")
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
  await openPage(page, `${SITE}/element.html`);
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

test("what the site says for every playground holds where a playground's own attribute does not say (D228)", async ({
  page,
}) => {
  const defaults = {
    editor: "basic",
    wrap: true,
    toolbar: "run copy",
    load: "eager",
    storage: "session",
  };
  await serveFile(
    page,
    `${SITE}/defaults.js`,
    "text/javascript",
    `import { configure } from "/element/define.js"; configure(${JSON.stringify({ defaults })});`,
  );
  const one = (id: string, attributes = "") =>
    `<div class="spacer"></div><paidia-playground id="${id}" language="echo" base="/" ${attributes}><pre><code>echo "${id}"</code></pre></paidia-playground>`;
  await servePage(
    page,
    `${SITE}/defaults.html`,
    pageOf(
      "Defaults",
      one("a") +
        one("b", 'editor="none" wrap="false" toolbar="run"') +
        one("twin") +
        one("twin") +
        one("").replace(' id=""', ""),
    )
      .replace("/element/define.js", "/defaults.js")
      .replace("</head>", '<link rel="stylesheet" href="/autorun.css"></head>'),
  );
  await openPage(page, `${SITE}/defaults.html`);
  const [a, b] = [page.locator("#a"), page.locator("#b")];
  // `load`: its code is there, far below the window; its editor comes with the reader.
  await expect(a.locator(".pg-copy")).toHaveCount(1);
  await a.scrollIntoViewIfNeeded();
  await expect(a.locator(".cm-lineWrapping")).toHaveCount(1);
  await expect(b.locator(".pg-run")).toBeVisible();
  await expect(b.locator(".pg-copy, .cm-content")).toHaveCount(0);
  const props = () =>
    a.evaluate((el) => {
      const pg = el as HTMLElement & { wrap: boolean };
      pg.wrap = false;
      return el.getAttribute("wrap");
    });
  // A flag the site has on is turned off for one playground, from its script too.
  expect(await props()).toBe("false");
  await expect(a.locator(".cm-lineWrapping")).toHaveCount(0);
  // The edits are kept under the id: a playground with none, or with another's, keeps none for all.
  const kept = () =>
    page.evaluate(() =>
      [...document.querySelectorAll("paidia-playground")].map(
        (el) => (el as HTMLElement & { storage: string }).storage,
      ),
    );
  await expect.poll(kept).toEqual(["session", "session", "none", "none", "none"]);
  // One that a script adds later under an id in use keeps none, and the one that has the id goes on.
  await page.evaluate(() => {
    const late = document.createElement("paidia-playground");
    late.id = "a";
    late.setAttribute("language", "echo");
    late.setAttribute("base", "/");
    late.append(document.createElement("pre"));
    late.firstElementChild?.append(document.createElement("code"));
    document.body.append(late);
  });
  await expect(page.locator("paidia-playground").last().locator(".pg-copy")).toHaveCount(1);
  await expect.poll(kept).toEqual(["session", "session", "none", "none", "none", "none"]);
});

test("the reader's settings hold for every playground of the page and after a reload (D191)", async ({
  page,
}) => {
  const one = (attributes: string) =>
    `<paidia-playground language="echo" base="/" load="eager" toolbar="run keymap wrap" ${attributes}><pre><code>echo ${"long ".repeat(80)}</code></pre></paidia-playground>`;
  await servePage(page, `${SITE}/settings.html`, pageOf("settings", one("") + one('id="b" wrap')));
  await openPage(page, `${SITE}/settings.html`);
  const wraps = page.getByRole("button", { name: "Wrap lines" });
  const vim = page.getByRole("checkbox", { name: "Vim keys" });
  const wrapped = page.locator(".cm-lineWrapping");
  const cursor = page.locator(".cm-vimMode, .cm-fat-cursor");
  await expect(page.locator(".cm-content")).toHaveCount(2);
  await expect(wrapped).toHaveCount(1);
  await wraps.first().click();
  await vim.last().check();
  const chosen = async () => {
    await expect(wrapped).toHaveCount(2);
    for (const at of [0, 1]) {
      await expect(wraps.nth(at)).toHaveAttribute("aria-pressed", "true");
      await expect(vim.nth(at)).toBeChecked();
      await page.locator(".cm-content").nth(at).focus();
      await expect(
        page.locator("paidia-playground").nth(at).locator(cursor).first(),
      ).toBeAttached();
    }
  };
  await chosen();
  await page.reload();
  await chosen();
  // A rung that always wraps has no such button.
  await page.locator("#b").evaluate((el) => el.setAttribute("editor", "plain"));
  await expect(wraps).toHaveCount(1);
});

test("in dark mode, a token set on an ancestor wins, and the active line is the playgrounds'", async ({
  page,
}) => {
  await openPage(page, `${SITE}/element.html`);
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
  await openPage(page, `${SITE}/element.html`);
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

  await test.step("a removal and reinsertion in one task, across awaits, keeps the editor and its undo history", async () => {
    await g.evaluate(async (e) => {
      Object.assign(window, {
        kept: e.shadowRoot?.querySelector(".cm-content") ?? null,
        view: e.shadowRoot?.firstElementChild ?? null,
      });
      const parent = e.parentNode as Node;
      e.remove();
      // A framework's commit may resolve promises between the removal and the insertion.
      await Promise.resolve();
      await Promise.resolve();
      parent.appendChild(e);
    });
    await page.waitForTimeout(300);
    expect(
      await g.evaluate((e) => {
        const w = window as unknown as { kept: Element; view: Element };
        return [
          w.kept === e.shadowRoot?.querySelector(".cm-content"),
          w.view === e.shadowRoot?.firstElementChild,
        ];
      }),
    ).toEqual([true, true]);
    await content.click();
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(value).toBe('echo "g"');
  });

  await test.step("`playground-bind` names the model at a change of the language and when it leaves and comes back", async () => {
    // Of itself alone: a control in it names its own, and the event bubbles.
    const told = await g.evaluate(async (e) => {
      type Bind = CustomEvent<{ playground: { language?: string } | undefined }>;
      const el = e as El & { playground: unknown };
      const log: (boolean | undefined)[] = [];
      const heard = (event: Event) => {
        const { playground } = (event as Bind).detail;
        if (event.target === e) log.push(playground && playground === el.playground);
      };
      e.addEventListener("playground-bind", heard);
      const settled = () => new Promise((resolve) => setTimeout(resolve, 100));
      const first = el.playground;
      e.setAttribute("scope", "own");
      await settled();
      log.push(el.playground === first);
      const parent = e.parentNode as Node;
      e.remove();
      await settled();
      parent.appendChild(e);
      await settled();
      e.removeAttribute("scope");
      await settled();
      e.removeEventListener("playground-bind", heard);
      return log;
    });
    expect(told).toEqual([true, false, undefined, true, true]);
    await expect(content).toContainText('echo "g"');
  });

  await test.step("the page's text is live: a new text replaces, the same text keeps, and every write of `value` counts", async () => {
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
    // A page's own undo: it writes a text that the element told of while the reader typed.
    await page.keyboard.type("2");
    expect(await value()).toBe('echo "new"12');
    expect(
      await g.evaluate((e) => {
        const el = e as El;
        el.value = 'echo "new"1';
        return el.value;
      }),
    ).toBe('echo "new"1');
    await expect(content).toContainText('echo "new"1');
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.type("2");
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

  await test.step("a disabled fieldset makes it read-only and disables its controls, pressed or not", async () => {
    await g.evaluate((e) => e.removeAttribute("chrome"));
    const run = g.locator(".pg-run");
    await run.hover();
    await page.mouse.down();
    await page.evaluate(
      () => ((document.getElementById("fs") as HTMLFieldSetElement).disabled = true),
    );
    await expect(content).toHaveAttribute("aria-readonly", "true");
    await expect(run).toBeDisabled();
    await page.mouse.up();
    await page.mouse.down();
    await page.mouse.up();
    // What a release leaves to do comes in a task of its own.
    await page.evaluate(() => new Promise((done) => setTimeout(done)));
    await expect(run).toBeDisabled();
    await page.evaluate(
      () => ((document.getElementById("fs") as HTMLFieldSetElement).disabled = false),
    );
    await expect(content).not.toHaveAttribute("aria-readonly", "true");
    await expect(run).toBeEnabled();
  });
});

test("a property reads one type before and after the element's code loads (D69)", async ({
  page,
}) => {
  await openPage(page, `${SITE}/element.html`);
  type El = HTMLElement & {
    live: unknown;
    storage: unknown;
    runTimeoutMs: unknown;
    ready: Promise<unknown>;
  };
  const read = () =>
    page.evaluate(() => {
      const e = document.getElementById("typed") as El;
      return { live: e.live, storage: e.storage, runTimeoutMs: e.runTimeoutMs };
    });
  await page.evaluate(() => {
    const e = document.createElement("paidia-playground");
    e.id = "typed";
    for (const [name, value] of Object.entries({
      language: "echo",
      base: "/",
      load: "click",
      live: "out",
      storage: "cloud",
      "run-timeout": "5000",
    }))
      e.setAttribute(name, value);
    e.textContent = 'echo "t"';
    document.querySelector("main")?.append(e);
  });
  const before = await read();
  expect(before).toEqual({ live: ["out"], storage: "none", runTimeoutMs: 5000 });
  await page.evaluate(() => (document.getElementById("typed") as El).ready);
  expect(await read()).toEqual(before);
});

test("a method of a playground not in a document waits until it is inserted, then settles", async ({
  page,
}) => {
  await openPage(page, `${SITE}/element.html`);
  const settled = await page.evaluate(async () => {
    type El = HTMLElement & { run(): Promise<{ outputs: object }>; ready: Promise<unknown> };
    const e = document.createElement("paidia-playground") as El;
    for (const [name, value] of Object.entries({ language: "echo", base: "/", load: "eager" }))
      e.setAttribute(name, value);
    e.textContent = 'echo "later"';
    let done = false;
    const run = e.run().then((result) => {
      done = true;
      return result;
    });
    await new Promise((r) => setTimeout(r, 500));
    const before = done;
    document.querySelector("main")?.append(e);
    const result = await run;
    return { before, after: done, outputs: Object.keys(result.outputs).length > 0 };
  });
  expect(settled).toEqual({ before: false, after: true, outputs: true });
});

test("a session attribute the model does not take is dropped with one warning; the element mounts and runs (D98)", async ({
  page,
}) => {
  const warnings: string[] = [];
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "warning" && m.text().includes("session=")) warnings.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(e.message));
  await openPage(page, `${SITE}/element.html`);
  await page.evaluate(() => {
    const e = document.createElement("paidia-playground");
    e.id = "bad-session";
    for (const [name, value] of Object.entries({
      language: "echo",
      base: "/",
      load: "eager",
      session: "bad name!",
    }))
      e.setAttribute(name, value);
    e.textContent = 'echo "s"';
    document.querySelector("main")?.append(e);
  });
  const el = page.locator("#bad-session");
  await el.locator(".pg-run").click();
  await expect(el.locator(".pg-output")).toContainText('echo "s"');
  await el.evaluate((e) => e.setAttribute("session", "bad name!"));
  await page.waitForTimeout(100);
  expect(warnings).toHaveLength(1);
  expect(warnings[0]).toContain('<paidia-playground id="bad-session"> session="bad name!"');
  // From script, the property is a TypeError that names it.
  const thrown = await el.evaluate((e) => {
    try {
      (e as unknown as { session: string }).session = "also bad!";
      return "";
    } catch (error) {
      return String(error);
    }
  });
  expect(thrown).toMatch(/^TypeError: <paidia-playground>\.session/);
  expect(errors).toEqual([]);
});

test("every attribute is live: a change does what its row's `live` says (D139)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await servePage(
    page,
    `${SITE}/attributes.html`,
    pageOf(
      "attributes",
      '<form id="wf"><paidia-playground id="w" language="echo" base="/" load="eager"><pre><code>echo "w"</code></pre></paidia-playground></form><paidia-output id="wo" for="w" output="run" controls></paidia-output><paidia-control id="wc" for="w" name="run"></paidia-control>',
    ),
  );
  await openPage(page, `${SITE}/attributes.html`);
  const w = page.locator("#w");
  await expect(w.locator(".cm-content")).toContainText('echo "w"');
  await w.locator(".pg-run").click();
  await expect(page.locator("#wo")).toContainText("w");
  // The output's toolbar is a chunk of its own.
  await expect(page.locator("#wo .pg-pane-toolbar .pg-run")).toBeVisible();

  /**
   * What a `view` row changes: the element's shadow tree (not what the editor holds, static or
   * live), its style sheets, or the entries of its form; `null`: nothing at run time in this page,
   * and why.
   */
  type Effect = "shadow" | "sheets" | "form" | null;
  const effects = (id: string) =>
    page.locator(`#${id}`).evaluate((el) => {
      const root = el.shadowRoot;
      const nodes = root ? [...root.querySelectorAll("*")] : [];
      const form = el.closest("form");
      return {
        shadow: nodes
          .filter((e) => !e.parentElement?.closest(".pg-editor"))
          .map((e) => `${e.localName}.${e.getAttribute("class") ?? ""}`)
          .join(" "),
        sheets: root?.adoptedStyleSheets.length ?? 0,
        form: form ? [...new FormData(form).keys()].join(" ") : "",
      };
    });
  /**
   * What a row with `effect` is compared on: the sheets only for a row about them, as a lazy part
   * of the default look (a comparison's marks, D90) joins every root once it is used.
   */
  const seenOf = (
    { sheets, ...rest }: Awaited<ReturnType<typeof effects>>,
    effect: Effect,
  ): object => (effect === "sheets" ? { sheets, ...rest } : rest);
  const seen = async (id: string, effect: Effect) => seenOf(await effects(id), effect);
  /** A value of the row other than `was`; a few rows name the one that shows. */
  const otherOf = (name: string, row: AttributeRow, was: string | null): string | null =>
    ({ tabs: "none", toolbar: "run", compare: "lines" })[name] ??
    (row.type === "boolean"
      ? was === null
        ? ""
        : null
      : (row.values?.findLast((v) => v !== was) ??
        (row.type === "number" || row.type === "duration-ms" ? "1234" : "x")));
  const attribute = (id: string, name: string, value: string | null) =>
    page.locator(`#${id}`).evaluate(
      (el, [name, value]) => {
        if (typeof value === "string") el.setAttribute(name as string, value);
        else el.removeAttribute(name as string);
      },
      [name, value],
    );
  /**
   * The element's effects at rest: the ring of a run that ended is gone (it stays 600 ms), and two
   * reads 100 ms apart agree.
   */
  const settled = async (id: string) => {
    let last = await effects(id);
    await expect
      .poll(async () => {
        const was = last;
        last = await effects(id);
        const rests = !last.shadow.includes("pg-indicator-svg");
        return rests && JSON.stringify(last) === JSON.stringify(was);
      })
      .toBe(true);
    return last;
  };
  /**
   * A row's effect; or with it the other attributes it needs (`layout` needs `compare`) and what
   * they draw, each part of which is a chunk of its own: the baseline is read once that is there.
   */
  type Expected = Effect | { effect: Effect; with: Record<string, string>; drawn: string };
  /** Each `view` row changes what it says, and changing it back restores the element. */
  const walk = async (
    id: string,
    table: Readonly<Record<string, AttributeRow>>,
    expected: Record<string, Expected>,
  ) => {
    const views = Object.keys(table).filter((name) => table[name]?.live === "view");
    expect(Object.keys(expected).sort()).toEqual(views.sort());
    for (const [name, entry] of Object.entries(expected)) {
      const {
        effect,
        with: given = {},
        drawn,
      } = typeof entry === "object" && entry !== null ? entry : { effect: entry };
      const label = Object.entries(given).map(([k, v]) => ` with ${k}="${v}"`);
      await test.step(`#${id} ${name}: ${effect ?? "no run-time effect"}${label.join("")}`, async () => {
        const row = table[name] as AttributeRow;
        const was = await page
          .locator(`#${id}`)
          .evaluate((el, name) => el.getAttribute(name), name);
        for (const [other, value] of Object.entries(given)) await attribute(id, other, value);
        const parts = drawn ? page.locator(`#${id} ${drawn}`) : undefined;
        if (parts) await expect(parts.first()).toBeAttached();
        const before = await settled(id);
        await attribute(id, name, otherOf(name, row, was));
        if (effect)
          await expect.poll(async () => (await effects(id))[effect]).not.toEqual(before[effect]);
        else {
          await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 50)));
          expect(await seen(id, effect)).toEqual(seenOf(before, effect));
        }
        await attribute(id, name, was);
        await expect.poll(() => seen(id, effect)).toEqual(seenOf(before, effect));
        for (const other of Object.keys(given)) await attribute(id, other, null);
        if (parts) await expect(parts).toHaveCount(0);
      });
    }
  };
  await walk("wo", OUTPUT_ATTRIBUTES, {
    for: "shadow",
    output: "shadow",
    // The wave of a sound: this output is text.
    view: null,
    compare: "shadow",
    // How a comparison is laid out: unified or side by side, an output compared with itself.
    layout: { effect: "shadow", with: { compare: "run" }, drawn: ".pg-diff-row" },
    controls: "shadow",
    chrome: "shadow",
    // Of items the page gives, with no playground: this one follows a playground.
    language: null,
    base: null,
    unstyled: "sheets",
    // When to load: the element is loaded.
    load: null,
  });
  // A pane made again for the same playground does not name it again (`playground-bind`).
  const binds = await page.locator("#wo").evaluate(async (el) => {
    let count = 0;
    el.addEventListener("playground-bind", () => count++);
    const settle = () => new Promise((resolve) => setTimeout(resolve, 100));
    el.setAttribute("chrome", "none");
    el.removeAttribute("controls");
    await settle();
    el.removeAttribute("chrome");
    el.setAttribute("controls", "");
    await settle();
    return count;
  });
  expect(binds).toBe(0);
  await walk("wc", CONTROL_ATTRIBUTES, {
    for: "shadow",
    name: "shadow",
    // The output a press concerns: read when pressed.
    output: null,
    // What a phrase marks in the code, of the control `mark` alone.
    markers: null,
    unstyled: "sheets",
    load: null,
  });
  type Watch = { model: unknown; changed: string[] };
  /** Sets or removes the attribute, and notes what the model it had was told. */
  const change = (name: string, value: string | null) =>
    w.evaluate(
      (el, [name, value]) => {
        type Model = Record<string, unknown> & { update(patch: object): void };
        const model = (el as unknown as { playground: Model }).playground;
        const watch = { model, changed: [] as string[] };
        (window as unknown as { watch: Watch }).watch = watch;
        const update = model.update.bind(model);
        model.update = (patch) => {
          watch.changed.push(...Object.keys(patch));
          update(patch);
        };
        if (typeof value === "string") el.setAttribute(name as string, value);
        else el.removeAttribute(name as string);
      },
      [name, value],
    );
  const now = () =>
    w.evaluate((el) => {
      const { model, changed } = (window as unknown as { watch: Watch }).watch;
      const current = (el as unknown as { playground: { code: string } }).playground;
      return {
        remade: current !== model && current !== undefined,
        changed: [...new Set(changed)],
        kept: current?.code === (model as { code: string }).code,
      };
    });
  /** What each of the playground's `view` rows changes (`effects`). */
  const VIEW: Record<string, Effect> = {
    tabs: "shadow",
    toolbar: "shadow",
    chrome: "shadow",
    unstyled: "sheets",
    name: "form",
    // Outputs computed at build time: read by the build, not the page.
    precompute: null,
    // When to load: the element is loaded.
    load: null,
  };
  expect(Object.keys(VIEW).sort()).toEqual(
    Object.keys(ATTRIBUTES)
      .filter((name) => ATTRIBUTES[name as keyof typeof ATTRIBUTES].live === "view")
      .sort(),
  );
  for (const [name, row] of Object.entries(ATTRIBUTES) as [string, AttributeRow][]) {
    await test.step(`${name}: ${row.live}`, async () => {
      const option = optionOf(name, row);
      const was = await w.evaluate((el, name) => el.getAttribute(name), name);
      const other = otherOf(name, row, was);
      const before = row.live === "view" ? await settled("w") : await effects("w");
      for (const value of [other, was]) {
        await change(name, value);
        if (row.live === "remake") {
          // A new model, with the code as it was.
          await expect.poll(now).toMatchObject({ remade: true, kept: true });
        } else {
          await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 50)));
          // `update`: the same model takes the row's option; `view`: the model is not told.
          expect(await now()).toEqual({
            remade: false,
            changed: row.live === "update" ? [option] : [],
            kept: true,
          });
          const effect = VIEW[name];
          // `view`: the element shows the change, and shows what it did once the value is back.
          if (effect && value === other)
            await expect.poll(async () => (await effects("w"))[effect]).not.toEqual(before[effect]);
          else if (row.live === "view")
            await expect
              .poll(() => seen("w", effect ?? null))
              .toEqual(seenOf(before, effect ?? null));
        }
      }
    });
  }
  // `wrap` changes the editor that is there (D170): its text, selection and undo history stay.
  const lines = () =>
    w.evaluate((el) => {
      const editor = el.shadowRoot?.querySelector(".pg-editor")?.shadowRoot;
      const [box] = [...(editor?.querySelectorAll(".cm-scroller") ?? [])] as [HTMLElement];
      const known = window as unknown as { box?: Element };
      known.box ??= box;
      return { same: known.box === box, scrolls: box.scrollWidth > box.clientWidth };
    });
  await w.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(` ${"wide ".repeat(60)}`);
  expect(await lines()).toEqual({ same: true, scrolls: true });
  for (const wrap of [true, false]) {
    await w.evaluate((el, wrap) => {
      (el as HTMLElement & { wrap: boolean }).wrap = wrap;
    }, wrap);
    await expect.poll(lines).toEqual({ same: true, scrolls: !wrap });
    await page.keyboard.type(wrap ? "on " : "off");
  }
  await expect(w.locator(".cm-content")).toContainText("wide on off");
  for (let i = 0; i < 9; i++) await page.keyboard.press("ControlOrMeta+z");
  await expect(w.locator(".cm-content")).toHaveText(/^echo "w"$/);
  // `markers` set as a property gives way for good once the attribute changes (D90).
  expect(
    await w.evaluate((el) => {
      const e = el as HTMLElement & { markers: unknown };
      e.markers = "2";
      const own = e.markers;
      el.setAttribute("markers", "1");
      el.removeAttribute("markers");
      return [own, e.markers];
    }),
  ).toEqual(["2", ""]);
});

test("<paidia-control> draws or wraps a control, names its states, and an empty one keeps its box (D118)", {
  tag: "@cross-browser",
}, async ({ page, browserName }) => {
  await openPage(page, `${SITE}/element.html`);
  // Above the page's playgrounds, which change their height as they load.
  await page.evaluate(() => {
    const main = document.querySelector("main") as HTMLElement;
    main.insertAdjacentHTML(
      "afterbegin",
      '<paidia-control id="drawn" for="h" name="run"></paidia-control><paidia-control id="wrapped" for="h" name="run"><button id="mine" type="button">Go</button></paidia-control><paidia-control id="edit" for="h" name="edit"></paidia-control><paidia-playground id="h" language="echo" base="/" chrome="none"><pre><code>echo "h"</code></pre></paidia-playground>',
    );
  });
  const drawn = page.locator("#drawn button");
  await expect(drawn).toBeVisible();
  // The framework's button: the part `run`, its label, the name of the control.
  await expect(page.locator("#drawn")).toHaveAttribute("name", "run");
  expect(
    await page
      .locator("#drawn")
      .evaluate((e) => e.shadowRoot?.querySelector('[part~="run"]') !== null),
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
            (
              e as HTMLElement & { playground: { output(id: string): { status: string } } }
            ).playground.output("run").status,
        ),
    )
    .toBe("ok");
  // Edit is hidden while the code is editable.
  expect(await page.locator("#edit").evaluate((e) => e.matches(":state(unavailable)"))).toBe(true);

  await test.step("a press on the site's own button before the control's chunk loads runs once (D61)", async () => {
    const early = await page.context().newPage();
    // The control's chunk arrives late; the playground's own is not held.
    await early.route("**/chunks/control-*.js", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      await route.continue();
    });
    await openPage(early, `${SITE}/element.html`);
    await early.evaluate(() => {
      const main = document.querySelector("main") as HTMLElement;
      main.insertAdjacentHTML(
        "afterbegin",
        '<paidia-control id="early" for="e" name="run" load="eager"><button id="go" type="button">Go</button></paidia-control><paidia-playground id="e" language="echo" base="/" chrome="none"><pre><code>echo "e"</code></pre></paidia-playground>',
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
                (
                  e as never as { playground?: { output(id: string): { status: string } } }
                ).playground?.output("run").status,
            ),
        { timeout: 15000 },
      )
      .toBe("ok");
    await early.waitForTimeout(1000);
    expect(await early.evaluate(() => (window as unknown as { starts: number }).starts)).toBe(1);
    await early.close();
  });

  // A kept click's age is the page's arithmetic: one browser tells.
  const waits =
    browserName === "chromium"
      ? ([
          ["runs once it is", 0],
          ["does nothing 5 s later, and the next press runs", 5100],
        ] as const)
      : ([["runs once it is", 0]] as const);
  for (const [what, wait] of waits)
    await test.step(`a press on the site's own button before its playground is there ${what} (D61)`, async () => {
      const late = await page.context().newPage();
      await openPage(late, `${SITE}/element.html`);
      await late.evaluate(() => {
        const main = document.querySelector("main") as HTMLElement;
        main.insertAdjacentHTML(
          "afterbegin",
          '<paidia-control id="late" for="l" name="run" load="eager"><button id="go-late" type="button">Go</button></paidia-control>',
        );
      });
      // The control's chunk has run: the control is there, bound to nothing yet.
      const chunk = await late.waitForFunction(() =>
        performance
          .getEntriesByType("resource")
          .map((entry) => entry.name)
          .find((name) => /\/chunks\/control-[^/]*\.js$/.test(name)),
      );
      await late.evaluate(
        (url) => import(url).then(() => new Promise((resolve) => setTimeout(resolve, 0))),
        String(await chunk.jsonValue()),
      );
      await late.locator("#go-late").click();
      await late.waitForTimeout(wait);
      await late.evaluate(() => {
        (document.getElementById("late") as HTMLElement).insertAdjacentHTML(
          "afterend",
          '<paidia-playground id="l" language="echo" base="/" chrome="none"><pre><code>echo "l"</code></pre></paidia-playground>',
        );
        const el = document.getElementById("l") as HTMLElement;
        const w = window as unknown as { starts: number };
        w.starts = 0;
        let was = false;
        el.addEventListener("playground-state", () => {
          const now = el.matches(":state(running)");
          if (now && !was) w.starts++;
          was = now;
        });
      });
      if (wait) {
        // The control is bound, and has not pressed.
        await expect(late.locator("#late")).toHaveAttribute("data-pg-act", "run");
        await late.waitForTimeout(500);
        expect(await late.evaluate(() => (window as unknown as { starts: number }).starts)).toBe(0);
        await late.locator("#go-late").click();
      }
      await expect
        .poll(
          () =>
            late
              .locator("#l")
              .evaluate(
                (e) =>
                  (
                    e as never as { playground?: { output(id: string): { status: string } } }
                  ).playground?.output("run").status,
              ),
          { timeout: 15000 },
        )
        .toBe("ok");
      await late.waitForTimeout(1000);
      expect(await late.evaluate(() => (window as unknown as { starts: number }).starts)).toBe(1);
      await late.close();
    });
});

test.describe("disable", () => {
  test("every word reaches the session: rename off removes its key and its button, the others stay (D69)", async ({
    page,
  }) => {
    await servePage(
      page,
      `${SITE}/disable.html`,
      pageOf(
        "disable",
        '<paidia-playground id="r" language="checker" base="/" scope="r" start="focus" disable="rename folding" toolbar="format rename code-actions"><pre><code>let foo = 1\nfn {\n  foo\n}\nTODO later</code></pre></paidia-playground>',
      ),
    );
    await openPage(page, `${SITE}/disable.html`);
    const r = page.locator("#r");
    await expect(r.locator(".cm-editor")).toBeVisible();
    await r.locator(".cm-content").click();
    for (const name of ["format", "code-actions"])
      await expect(r.locator(`button[part~=${name}]`)).toBeEnabled({ timeout: 15000 });
    await expect(r.locator("button[part~=rename]")).toHaveCount(0);
    // The server's mark comes with its keys: from here on a key it left out is one it does not have.
    await expect(r.locator(".cm-lintRange-warning")).toHaveCount(1);
    await page.keyboard.press("ControlOrMeta+Home");
    await page.keyboard.press("F2");
    await page.waitForTimeout(300);
    await expect(r.locator(".pg-rename-input")).toHaveCount(0);
    // Folding is off: the key folds nothing.
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Home");
    await page.keyboard.press("Control+Shift+{");
    await expect(r.locator(".cm-foldPlaceholder")).toHaveCount(0);
  });

  test("the editor's own parts and the colours go by their words, and nothing of them is fetched (D228)", async ({
    page,
  }) => {
    const scripts: string[] = [];
    page.on("request", (r) => scripts.push(new URL(r.url()).pathname));
    const words = "search closing-brackets active-line line-numbers problems syntax-highlighting";
    await servePage(
      page,
      `${SITE}/disable-parts.html`,
      pageOf(
        "disable",
        `<paidia-playground id="r" language="checker" base="/" scope="r" start="focus" disable="${words}"><pre><code>let foo = 1\nTODO later</code></pre></paidia-playground>`,
      ),
    );
    await openPage(page, `${SITE}/disable-parts.html`);
    const r = page.locator("#r");
    const content = r.locator(".cm-content");
    await content.click();
    // The server runs, and what it says of the code is not drawn.
    await expect(r.locator("button[part~=run]")).toBeEnabled();
    await expect
      .poll(() =>
        r.evaluate(
          (el) =>
            (el as unknown as { playground: { state: { server: string } } }).playground.state
              .server,
        ),
      )
      .toBe("ready");
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.type("(");
    await expect(content).toHaveText(/TODO later\($/);
    await page.waitForTimeout(500);
    await expect(
      r.locator(
        ".cm-gutter, .cm-activeLine, .cm-lintRange, .cm-lintPoint, .cm-content [class*=pg-t-]",
      ),
    ).toHaveCount(0);
    await page.evaluate(() =>
      window.addEventListener("keydown", (e) => {
        document.body.dataset["taken"] = String(e.defaultPrevented);
      }),
    );
    // The browser's own search, and no word of either key to a screen reader.
    await page.keyboard.press("ControlOrMeta+f");
    await expect(page.locator("body")).toHaveAttribute("data-taken", "false");
    const description = r.locator("[id^=pg-keys-]");
    await expect(description).toContainText("Tab");
    await expect(description).not.toContainText(/F8|search/i);
    const never = requestsOf(
      process.env["E2E_DIR"] ?? ".cache/e2e",
      "highlighter",
      "editor-search",
    );
    expect(scripts.filter((path) => never.includes(path))).toEqual([]);
    // Colours alone, on again: the live attribute brings them with the parts.
    await r.evaluate((el) => el.removeAttribute("disable"));
    await expect(r.locator(".cm-content [class*=pg-t-]").first()).toBeVisible();
    await expect(r.locator(".cm-lineNumbers")).toHaveCount(1);
    await expect(r.locator(".cm-lintRange-warning")).toHaveCount(1);
  });
});
