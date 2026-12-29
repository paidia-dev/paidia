/**
 * The React, Preact, Vue, Svelte, Solid and Angular wrappers (docs/plan.md D87, D89, D127) on a
 * page a server rendered and the browser hydrates: tests/consumers/vite and
 * tests/consumers/angular, built against the npm package from the store
 * (modules/dev/consumer.nix), each under its own strict policy and in its framework's
 * development build, which says so on the console when the server's HTML and the first render
 * differ. One test per framework, with a step for each idiom: the server's HTML, hydration with
 * no warning, a component that reads one slice, the code bound both ways, a typed event, a named
 * slot, and what the page changes of a playground that is there; Angular adds a signal form's field, and React's page is slow to take the reader's
 * text back.
 *
 * Needs E2E_FRAMEWORKS (the built site), which the `e2e-sites` check and the `e2e` command set.
 */
import { expect, type Page, test } from "@playwright/test";
import { FRAMEWORKS, openPage, isIconNotice, PRELOAD_NOTICE } from "./sites.ts";

test.skip(!process.env["E2E_FRAMEWORKS"], "no wrapper site (E2E_FRAMEWORKS)");

/** Console messages that are errors, warnings or policy reports: hydration reports through them. */
const problems = (page: Page) => {
  const found: string[] = [];
  // WebKit reports "ResizeObserver loop completed with undelivered notifications" when a layout
  // settles under load (a page's handler changed the page while an observer was delivering).
  // The browser's own notice about timing, no script error and no hydration problem: Angular's
  // error handler prints it to the console, the other frameworks leave it to `pageerror`.
  // Firefox says "Layout was forced before the page was fully loaded" of a renderer frame (the
  // echo package's `rich` output draws `text/html` in one) that is still loading its sheet.
  // Its "scroll-linked positioning effect" is CodeMirror, which draws only the lines in view and
  // moves its parts while a scroll's event is handled.
  const benign =
    /ResizeObserver loop|Layout was forced before the page was fully loaded|scroll-linked positioning effect/;
  page.on("console", (m) => {
    const text = m.text();
    if (benign.test(text) || PRELOAD_NOTICE.test(text) || isIconNotice(m)) return;
    if (m.type() === "error" || m.type() === "warning" || /Content.Security.Policy/i.test(text))
      if (!/Ignoring .x-frame-options./i.test(text)) found.push(`${m.type()}: ${text}`);
  });
  page.on("pageerror", (e) => {
    if (!benign.test(e.message)) found.push(`pageerror: ${e.message}`);
  });
  return found;
};

/** How many times the page's reader of one slice has rendered (the page counts, in `__renders`). */
const renders = (page: Page) =>
  page.evaluate(
    () => (globalThis as { __renders?: Record<string, number> }).__renders?.["engine"] ?? 0,
  );

for (const framework of ["react", "preact", "vue", "svelte", "solid", "angular"] as const) {
  test(`${framework}: the wrapper's idioms, rendered on a server and hydrated`, {
    tag: "@cross-browser",
  }, async ({ page, request }) => {
    const url = `${FRAMEWORKS}/${framework}/`;
    const found = problems(page);
    const element = page.locator("paidia-playground#lesson");
    const events = page.locator("#events li");

    await test.step("the server's HTML has the element, the code and the slot", async () => {
      const html = await (await request.get(url)).text();
      expect(html).toContain("<paidia-playground ");
      // Solid adds its hydration keys (`_hk`) to each tag.
      expect(html).toMatch(/<pre[^>]*><code[^>]*class="language-echo"[^>]*>echo (&quot;|")/);
      expect(html).toContain(framework);
      // The code ends with the one line feed a generator writes, which the element does not read.
      if (framework !== "angular") expect(html).toMatch(/<code[^>]*>[^<]*\n<\/code><\/pre>/);
      expect(html).toMatch(/<span[^>]* slot="run-icon"/);
      expect(html).toMatch(/<paidia-output [^>]*\bcontrols\b/);
      // The setup and the examples are properties the wrapper sets, never markup of its own.
      expect(html).not.toContain("<template");
    });

    // The page's second language is the package whose first variant needs JSPI: this browser is given
    // the probe it needs, as tests/input.spec.ts does (the protocol is what is tested).
    await page.addInitScript(() => {
      if (typeof (WebAssembly as unknown as { Suspending?: unknown }).Suspending !== "function")
        Object.defineProperty(WebAssembly, "Suspending", { value: () => {}, configurable: true });
    });
    await openPage(page, url);

    await test.step("hydration logs no warning, and the wrapper takes over", async () => {
      await expect(element.locator(".pg-run")).toBeVisible();
      await expect(page.locator("html")).toHaveAttribute("data-hydrated", "");
      // A property that is not text, set after hydration: the button reads the message.
      await expect(element.locator(".pg-run")).toContainText("[");
      await expect(page.locator("#engine")).not.toContainText("none");
      expect(found, found.join("\n")).toEqual([]);
    });

    await test.step("a component that reads one slice renders when it changes, not for the code", async () => {
      await expect(element.locator(".cm-content")).toContainText('echo "');
      // The page settles: the model, the engine's state, the editor.
      let before = await renders(page);
      await expect
        .poll(async () => {
          const now = await renders(page);
          const same = now === before;
          before = now;
          return same;
        })
        .toBe(true);
      const settled = await renders(page);
      expect(settled).toBeGreaterThan(0);
      await element.locator(".cm-line").click();
      await page.keyboard.press("End");
      await page.keyboard.type(" # a");
      await expect(page.locator("#mirror")).toHaveText(/ # a$/);
      expect(await renders(page)).toBe(settled);
      await page.locator("#run").click();
      await expect(
        page.locator('paidia-output[for="lesson"] .pg-output[data-output="run"]'),
      ).toContainText(framework);
      expect(await renders(page)).toBeGreaterThan(settled);
    });

    await test.step("the code is bound both ways, and the reader's text stays", async () => {
      // The page writes: the editor shows it.
      await page.locator("#set").click();
      await expect(element.locator(".cm-content")).toContainText('echo "set by the page"');
      expect(await element.evaluate((el) => (el as unknown as { value: string }).value)).toBe(
        'echo "set by the page"',
      );
      await expect(page.locator("#mirror")).toHaveText('echo "set by the page"');
      // The reader writes fast, and React's page is slow to take each text back: the texts that
      // come back are echoes of what the reader has typed over, and the editor keeps its own.
      await element.locator(".cm-line").click();
      await page.keyboard.press("End");
      await page.keyboard.type(" # typed", { delay: 10 });
      await expect(page.locator("#mirror")).toHaveText('echo "set by the page" # typed');
      await expect(element.locator(".cm-content")).toContainText("# typed");
      expect(await element.evaluate((el) => (el as unknown as { value: string }).value)).toBe(
        'echo "set by the page" # typed',
      );
    });

    const told = async (name: string) =>
      (await events.allTextContents()).filter((text) => text === name).length;
    const value = () => element.evaluate((el) => (el as unknown as { value: string }).value);

    await test.step("each edit is told, and the committed code once, when the reader leaves", async () => {
      const [edits, commits] = [await told("code:reader"), await told("commit")];
      await element.locator(".cm-line").click();
      await page.keyboard.press("End");
      await page.keyboard.type("ab");
      await page.locator("#mirror").click();
      await expect.poll(() => told("code:reader")).toBe(edits + 2);
      // React has one handler, `onChange`, as for its own fields.
      await expect.poll(() => told("commit")).toBe(framework === "react" ? 0 : commits + 1);
      // A handler of HTML's own reaches the element.
      expect(await told("click")).toBeGreaterThan(0);
    });

    await test.step("the page may write a text that it was told before, at once", async () => {
      await page.locator("#set").click();
      await expect.poll(value).toBe('echo "set by the page"');
      // The reader passes through the page's text and goes on; the page has each text back.
      await element.locator(".cm-line").click();
      await page.keyboard.press("End");
      await page.keyboard.type("a");
      await page.keyboard.press("Backspace");
      await page.keyboard.type("b");
      await expect(page.locator("#mirror")).toHaveText('echo "set by the page"b');
      await page.locator("#set").click();
      await expect.poll(value).toBe('echo "set by the page"');
      await expect(element.locator(".cm-line")).toHaveText('echo "set by the page"');
      await expect(page.locator("#mirror")).toHaveText('echo "set by the page"');
    });

    await test.step("a typed event reaches its handler, and the output element follows", async () => {
      await expect(events.filter({ hasText: /^items$/ }).first()).toBeAttached();
      await expect(events.filter({ hasText: /^state$/ }).first()).toBeAttached();
      // The change event carries the detail's `by`: the reader's edits. The page's own write is not told.
      await expect(events.filter({ hasText: /^code:reader$/ }).first()).toBeAttached();
      await expect(events.filter({ hasText: /^code:site$/ })).toHaveCount(0);
      await page.locator("#mark").click();
      await expect(events.filter({ hasText: /^link$/ }).first()).toBeAttached();
    });

    await test.step("a named slot reaches its place", async () => {
      const slotted = element.locator('[slot="run-icon"]');
      await expect(slotted).toHaveText("R");
      // It sits in the Run button and adds no box of its own.
      expect(
        await slotted.evaluate((el) => ({
          button: el.assignedSlot?.closest("button")?.className ?? "",
          display: getComputedStyle(el).display,
        })),
      ).toEqual({ button: expect.stringContaining("pg-run"), display: "contents" });
    });

    await test.step("a prop taken away has its default back", async () => {
      const tests = () => element.evaluate((el) => (el as unknown as { tests?: string }).tests);
      await page.locator("#tests").click();
      await expect.poll(tests).toBe("the tests");
      await page.locator("#tests").click();
      await expect.poll(tests).toBeUndefined();
    });

    await test.step("another language, another part and another element reach the page's readers", async () => {
      const part = page.locator("#part");
      const engine = page.locator("#engine");
      const code = await page.locator("#mirror").textContent();
      await expect(part).toHaveText("echo");
      await expect(engine).toHaveText("ready");
      // Another language makes another model.
      await page.locator("#language").click();
      await expect(part).toHaveText("degrade");
      await expect(engine).not.toHaveText("ready");
      await page.locator("#run").click();
      await expect(engine).toHaveText("ready");
      // What the page reads of the model changes, and the model does not.
      await page.locator("#read-code").click();
      await expect(part).toHaveText(code ?? "");
      // Then the model changes, to what the part was before: the part follows.
      await element.evaluate((el) => {
        (el as unknown as { value: string }).value = "degrade";
      });
      await expect(part).toHaveText("degrade");
      await element.evaluate((el, text) => {
        (el as unknown as { value: string }).value = text;
      }, code ?? "");
      await expect(page.locator("#mirror")).toHaveText(code ?? "");
      // The playground leaves the page, and another comes.
      await page.locator("#toggle").click();
      await expect(element).toHaveCount(0);
      await expect(part).toHaveText("none");
      await page.locator("#toggle").click();
      await expect(part).toHaveText(code ?? "");
      await expect(engine).not.toHaveText("none");
      expect(await value()).toBe(code);
    });

    await test.step("a flag follows its prop, on an element that is there and on a new one", async () => {
      // The page's `false` is in the server's HTML, where it stands against a language that wraps (D259).
      await expect(element).toHaveJSProperty("wrap", false);
      await page.locator("#wrap").click();
      await expect(element).toHaveJSProperty("wrap", true);
      await page.locator("#toggle").click();
      await expect(element).toHaveCount(0);
      await page.locator("#toggle").click();
      await expect(element).toHaveJSProperty("wrap", true);
      await page.locator("#wrap").click();
      await expect(element).toHaveJSProperty("wrap", false);
    });

    if (framework === "preact")
      await test.step("what the page makes of a foreign text stays foreign", async () => {
        type Model = { provenance: string; loadText(text: string, options: object): void };
        // A stranger's program, as a link brings it: the page takes the tab out of it.
        await element.evaluate((el, text) => {
          const { playground } = el as unknown as { playground: Model };
          playground.loadText(text, { provenance: "foreign" });
        }, 'echo\t"from a link"');
        await expect(page.locator("#mirror")).toHaveText('echo "from a link"');
        await expect.poll(value).toBe('echo "from a link"');
        expect(
          await element.evaluate(
            (el) => (el as unknown as { playground: Model }).playground.provenance,
          ),
        ).toBe("foreign");
      });

    if (framework === "angular")
      await test.step("[formField] binds a signal form's field to the component", async () => {
        const field = page.locator("paidia-playground#field");
        // It loads near the viewport (D110), and its editor's chunk may come late under load: the
        // step waits for the editor, as long as a test may, not the default 5 s.
        await field.scrollIntoViewIfNeeded();
        await expect(field.locator(".cm-content")).toContainText('echo "field"', {
          timeout: 30000,
        });
        await field.locator(".cm-content").click();
        await page.keyboard.press("End");
        await page.keyboard.type(" # form");
        await expect(page.locator("#form-value")).toHaveText('echo "field" # form');
        await page.locator("#set-field").click();
        await expect(field.locator(".cm-content")).toContainText('echo "set by the form"');
      });

    if (framework === "angular")
      await test.step("(ask) gives the event: the page cancels it and answers through input-live", async () => {
        const asker = page.locator("paidia-playground#asker");
        await expect(asker.locator(".pg-run")).toBeVisible();
        await page.locator("#run-asker").click();
        // The output's text holds the page's answer, and the end of input it gave next.
        const output = page.locator('paidia-output[for="asker"] .pg-output');
        await expect(output).toContainText("heard: from angular");
        await expect(output).toContainText("end of input");
        // The handler got the event itself: its prompt, and that it was cancelable.
        await expect(page.locator("#asked")).toHaveText("Name?|true");
        // Cancelled: the playground drew no line of its own.
        await expect(asker.locator(".pg-ask")).toHaveCount(0);
      });

    expect(found, found.join("\n")).toEqual([]);
  });
}

// React's server component: `<StaticCode>` of `@paidia/react/server` is the static view, and the
// client hydrates it with no warning (a page that is never a client module of its own).
test("react: StaticCode draws the code as spans in the server's HTML, and the element reads it", async ({
  page,
  request,
}) => {
  const found = problems(page);
  const url = `${FRAMEWORKS}/react/`;
  const html = await (await request.get(url)).text();
  expect(html).toMatch(
    /<code class="language-echo"><span class="pg-t-keyword">echo<\/span> &quot;static&quot;(<!-- -->)?\n?<\/code>/,
  );
  await openPage(page, url);
  await expect(page.locator("html")).toHaveAttribute("data-hydrated", "");
  const element = page.locator("paidia-playground#static");
  await expect(element.locator(".cm-content")).toContainText('echo "static"');
  expect(await element.evaluate((el) => (el as unknown as { value: string }).value)).toBe(
    'echo "static"',
  );
  expect(found, found.join("\n")).toEqual([]);
});

// A site's control and item view written in the framework (docs/plan.md D124), each drawn through the
// wrapper's portal in the site's context: each wrapper has a twin of its page, `/<name>-views/`, so
// that the size configuration measures the page that registers none.
for (const framework of ["react", "preact", "vue", "svelte", "solid", "angular"] as const) {
  test(`${framework}: a control's view and an item's, written in the framework, are drawn through the wrapper's portal`, {
    tag: "@cross-browser",
  }, async ({ page }) => {
    const found = problems(page);
    const element = page.locator("paidia-playground#lesson");
    await openPage(page, `${FRAMEWORKS}/${framework}-views/`);
    await expect(page.locator("html")).toHaveAttribute("data-hydrated", "");
    // From here on nothing above the buttons moves while the package loads (D106), so a press finds
    // them. Vue's and Svelte's pages have files and a note, which the editor draws above and in the code.
    for (const output of await page.locator("paidia-output").all())
      await expect(output.locator(".pg-output")).toBeVisible();
    if (framework === "vue" || framework === "svelte")
      await expect(element.locator(".pg-note-completion")).toBeVisible();
    const button = page.locator('paidia-control[name="site.rich"] button.site-rich');
    // The site's own context reaches the component, and it reads the control's state.
    await expect(button).toHaveText("ocean:Rich");
    // The host is in the control's light DOM.
    expect(
      await button.evaluate((el) => el.closest("[data-pg-control], paidia-control")?.localName),
    ).toBe("paidia-control");
    const shout = page.locator("#shout");
    await expect(shout).toHaveCount(0);
    // Its press runs the output, whose item the component draws with its language and output.
    await button.click();
    await expect(shout).toHaveText("ocean|echo|rich|# setup <b>");
    // The host is in the light DOM, a child of the output element.
    expect(
      await shout.evaluate((el) => el.closest("[data-pg-item]")?.parentElement?.localName),
    ).toBe("paidia-output");
    // The next run replaces the item: the old component is unmounted, none is left behind.
    await element.evaluate((el) => {
      (el as unknown as { setup: string }).setup = "# again";
    });
    await page.locator("#rich").click();
    await expect(shout).toHaveText("ocean|echo|rich|# again");
    await expect(shout).toHaveCount(1);
    expect(found, found.join("\n")).toEqual([]);
  });
}

// The form of docs/frameworks.md that keeps its place (D106): with `editor="plain"` a note takes no
// height, and the row of a file in the server's HTML (Svelte's page) is held from the first paint.
for (const framework of ["vue", "svelte"] as const) {
  test(`${framework}: a playground with notes on plain is as tall in the server's HTML as with its editor`, {
    tag: "@cross-browser",
  }, async ({ browser, page }) => {
    const url = `${FRAMEWORKS}/${framework}-views/`;
    // Its scripts do not come: with scripts off nothing is held (D230).
    const still = await browser.newPage();
    await still.route("**/*", (route) =>
      route.request().resourceType() === "script" ? route.abort() : route.continue(),
    );
    await openPage(still, url);
    const before = (await still.locator("#held").boundingBox())?.height ?? 0;
    await still.close();
    // Every height it has from its first frame on.
    await page.addInitScript(() => {
      const heights = new Set<number>();
      Object.assign(window, { heights });
      const read = () => {
        const held = document.getElementById("held");
        if (held) heights.add(held.getBoundingClientRect().height);
        requestAnimationFrame(read);
      };
      read();
    });
    await openPage(page, url);
    const held = page.locator("#held");
    await held.scrollIntoViewIfNeeded();
    await expect(held.locator(".pg-noted")).toHaveAttribute("data-pg-note", `from-${framework}`);
    if (framework === "svelte")
      await expect(held.getByRole("button", { name: "lib.echo" })).toBeVisible();
    const heights = await page.evaluate(() => [
      ...(window as unknown as { heights: Set<number> }).heights,
    ]);
    expect(before).toBeGreaterThan(100);
    for (const height of heights)
      expect(Math.abs(height - before), `${before}, then ${heights}`).toBeLessThanOrEqual(1);
  });
}

// The rest of each package's exports on its views page (docs/plan.md D154, D196): `PlaygroundTabs`
// shows one of the playgrounds inside it, `PlaygroundOutput`
// draws the items the page gives it, and another shows an output of the playground, which the page's
// `stdin` prop reaches (Vue's and Svelte's pages also pass `files` and `noteList` from the
// framework's state), the fields follow the `inputs` prop as the page changes it, and
// `defineElements()` resolves once the elements are defined. React's page also reads a bare model of `createModel()` with the hook, and Preact's the
// engine's state through `@paidia/preact/signals`.
for (const framework of ["react", "preact", "vue", "svelte", "solid", "angular"] as const) {
  test(`${framework}: PlaygroundOutput with items of the page's, and defineElements, as a page uses them`, async ({
    page,
    request,
  }) => {
    const found = problems(page);
    const url = `${FRAMEWORKS}/${framework}-views/`;
    await openPage(page, url);
    await expect(page.locator("html")).toHaveAttribute("data-hydrated", "");
    await expect(page.locator("html")).toHaveAttribute("data-defined", "true");
    const lesson = page.locator("paidia-playground#lesson");
    await test.step("a list of words is in the server's HTML; marks and a store of the page's reach the element", async () => {
      const html = await (await request.get(url)).text();
      expect(html).toContain('disable="rename references"');
      expect(html).toContain('toolbar="run examples"');
      expect(html).not.toContain("[object");
      await expect(lesson.locator(".pg-line-mark")).toHaveCount(1);
      await expect
        .poll(() => page.evaluate(() => (globalThis as { __loads?: number }).__loads))
        .toBe(1);
    });
    await test.step("an example the reader picks and a script's reset() reach the bound value", async () => {
      const value = () => lesson.evaluate((el) => (el as unknown as { value: string }).value);
      const before = await value();
      await lesson.locator(".pg-examples").click();
      await lesson.getByRole("menuitem", { name: "One", exact: true }).click();
      await expect(page.locator("#mirror")).toHaveText('echo "one"');
      expect(await value()).toBe('echo "one"');
      await lesson.evaluate((el) => (el as unknown as { reset(): Promise<void> }).reset());
      await expect(page.locator("#mirror")).toHaveText(before);
      expect(await value()).toBe(before);
      const events = page.locator("#events li");
      await expect(events.filter({ hasText: /^code:site$/ })).toHaveCount(1);
      await expect(events.filter({ hasText: /^code:reader$/ })).toHaveCount(1);
    });
    await expect(page.locator("#given")).toHaveText("given by the page");
    // Written after the items, which take it back (D225).
    await expect(page.locator("#given")).toHaveJSProperty("provenance", "site");
    await page.locator("#run").click();
    const run = page.locator('paidia-output[output="run"]');
    await expect(run).toContainText(framework);
    // The page's `stdin` prop reaches the run: echo prints it after the code.
    await expect(run).toContainText("|piped");
    await test.step("PlaygroundTabs shows one of the playgrounds inside it, and the reader's choice", async () => {
      const group = page.locator("paidia-tabs#versions");
      await group.scrollIntoViewIfNeeded();
      await expect(group.locator("paidia-playground:visible .cm-content")).toHaveText('echo "one"');
      await group.getByRole("tab", { name: "Two" }).click();
      await expect(group.locator("paidia-playground:visible .cm-content")).toHaveText('echo "two"');
      await expect(group.locator("paidia-playground:visible")).toHaveCount(1);
    });
    if (framework === "vue" || framework === "svelte")
      await test.step("lists from the framework's state, set before the element is defined, reach it", async () => {
        await expect(run).toContainText("[file lib.echo: 1]");
        await expect(page.locator("paidia-playground#lesson .pg-note-completion")).toHaveText(
          `from-${framework}`,
        );
      });
    // Solid's wrapper gives the element its attributes once, so its page has no such state.
    if (framework !== "solid")
      await test.step("`inputs`, a flag with words, follows its prop: every field, some, none (D220)", async () => {
        const lesson = page.locator("paidia-playground#lesson");
        const all = ["stdin", "argv", "option"];
        // A framework gives a prop that went away to the element in its own way: Preact as `""`.
        for (const [value, fields] of [
          [true, all],
          [false, []],
          ["stdin", ["stdin"]],
          [undefined, []],
          ["stdin argv", ["stdin", "argv"]],
          [true, all],
          [undefined, []],
        ] as const) {
          await page.evaluate(
            (value) => (window as unknown as { __inputs(value: unknown): void }).__inputs(value),
            value,
          );
          const shown = () =>
            lesson
              .locator(".pg-input :is([part=stdin], [part=argv], [part=option])")
              .evaluateAll((parts) => parts.map((part) => part.getAttribute("part")));
          await expect.poll(shown, `inputs=${value}`).toEqual(fields);
          expect(await lesson.evaluate((el) => el.hasAttribute("inputs"))).toBe(fields.length > 0);
        }
      });
    if (framework === "react")
      await test.step("a function set as a property before the element is defined reaches it", async () => {
        const own = page.getByRole("textbox", { name: "Own editor" });
        await own.scrollIntoViewIfNeeded();
        await expect(own).toHaveValue('echo "own"');
      });
    if (framework === "react")
      await test.step("the hook reads a bare model, and renders when its slice changes", async () => {
        await expect(page.locator("#bare")).toHaveText('echo "bare"');
        await page.locator("#bare-set").click();
        await expect(page.locator("#bare")).toHaveText('echo "bare, set"');
      });
    if (framework === "preact")
      await test.step("@paidia/preact/signals gives the same slice as the hook", async () => {
        const engine = page.locator("#engine");
        await expect(engine).not.toHaveText("none");
        await expect
          .poll(async () => page.locator("#signal-engine").textContent())
          .toBe(await engine.textContent());
      });
    expect(found, found.join("\n")).toEqual([]);
  });
}

// React and Preact run a component's effects after they have hydrated it, and a control's view may be
// drawn in between: it gets the page's context all the same. React 19 and Preact 11 call the cleanup a
// callback ref returns when the element goes, in place of the ref with `null`: the wrapper's own ref
// hands the page's cleanup on.
for (const framework of ["react", "preact"] as const) {
  test(`${framework}: a view drawn before the page's effects ran has its context; a callback ref gets the element, and its cleanup runs when the element goes`, async ({
    page,
  }) => {
    // What a framework runs its effects from waits: Preact's frame and timer, and every message of
    // React's scheduler (they carry null) after the first, which hydrates.
    await page.addInitScript(() => {
      const { postMessage } = MessagePort.prototype;
      const { requestAnimationFrame, setTimeout } = window;
      const held: (() => void)[] = [];
      let over = false;
      let messages = 0;
      const wait = (go: () => void) => {
        if (over) go();
        else held.push(go);
        return 0;
      };
      MessagePort.prototype.postMessage = function (...args: [unknown]) {
        const go = () => postMessage.apply(this, args);
        if (args[0] === null && messages++ > 0) wait(go);
        else go();
      };
      Object.assign(window, {
        requestAnimationFrame: (f: FrameRequestCallback) => wait(() => requestAnimationFrame(f)),
        setTimeout: (f: () => void, ms?: number) => wait(() => setTimeout(f, ms)),
        runEffects: () => {
          over = true;
          for (const go of held.splice(0)) go();
        },
      });
    });
    const refs = () => page.evaluate(() => (globalThis as { __refs?: string[] }).__refs ?? []);
    await openPage(page, `${FRAMEWORKS}/${framework}-views/`);
    const rich = page.locator('paidia-control[name="site.rich"] [data-pg-view]');
    await expect(rich).toBeAttached();
    await page.evaluate(() => (window as unknown as { runEffects(): void }).runEffects());
    await expect(rich).toHaveText("ocean:Rich");
    await expect.poll(refs).toEqual(["ref paidia-output"]);
    await page.locator("#drop").click();
    await expect(page.locator('paidia-output[output="lines"]')).toHaveCount(0);
    expect(await refs()).toEqual(["ref paidia-output", "cleanup"]);
  });
}
