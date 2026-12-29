/**
 * The reader's action in real browsers (docs/plan.md D115, D109 row 6): a document that came
 * from a link runs only on a trusted press of a control that names the act. Every forgery below
 * is a page's script trying to pass for the reader; none may start an engine (no frame). The
 * positives are real presses made by the browser (Playwright's input is trusted).
 */
import type * as Controls from "../packages/core/controls/index.ts";
import { FULL, openPage, shareLink } from "./sites.ts";
import { expect, type Page, test } from "@playwright/test";

const SITE = FULL;

async function open(page: Page): Promise<void> {
  await openPage(
    page,
    `${SITE}/reader.html#${shareLink("a", "echo from a")}&${shareLink("b", "echo from b")}`,
  );
  await expect(page.locator("#a .cm-content")).toContainText("echo from a");
  await expect(page.locator("#b .cm-content")).toContainText("echo from b");
}

/** The model an element gives (`ready`). */
type Pg = Parameters<typeof Controls.acknowledgement>[0];

type El = HTMLElement & { run(output?: string, options?: unknown): Promise<unknown> };

/** Calls `run` on #a with `by` made in the page; resolves to "ran" or the error's code. */
async function runWith(page: Page, make: string): Promise<string> {
  return page.evaluate(async (source) => {
    const el = document.getElementById("a") as El;
    const by = new Function("document", "window", `return (${source})`)(document, window);
    try {
      await el.run("run", { by });
      return "ran";
    } catch (e) {
      return (e as { code?: string }).code ?? (e as Error).name;
    }
  }, make);
}

const forgeries: Record<string, string> = {
  "an object made from Event.prototype": "Object.create(Event.prototype)",
  "a Proxy of a real event": "new Proxy(new Event('click'), {})",
  "a forged nativeEvent":
    "({ nativeEvent: { isTrusted: true, type: 'click', timeStamp: performance.now() } })",
  "a plain object that looks like a click":
    "({ isTrusted: true, type: 'click', timeStamp: performance.now() })",
  "a synthetic click event": "new MouseEvent('click', { bubbles: true })",
  "a string": "'reader'",
  "a repeating Enter": "new KeyboardEvent('keydown', { key: 'Enter', repeat: true })",
  "an Enter during composition":
    "new KeyboardEvent('keydown', { key: 'Enter', isComposing: true })",
};

test.describe("a document from a link", () => {
  for (const [name, make] of Object.entries(forgeries)) {
    test(`is not run for ${name}`, { tag: "@cross-browser" }, async ({ page }) => {
      await open(page);
      expect(await runWith(page, make)).not.toBe("ran");
      expect(await page.locator("iframe").count()).toBe(0);
    });
  }

  test("is not run by a synthetic click() on Run, nor on a neutral button", {
    tag: "@cross-browser",
  }, async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      document.getElementById("a")?.shadowRoot?.querySelector<HTMLElement>(".pg-run")?.click();
      (document.getElementById("neutral") as HTMLElement).click();
      document.getElementById("site-run")?.click();
    });
    await page.waitForTimeout(500);
    expect(await page.locator("iframe").count()).toBe(0);
  });

  test("is not run by a synthetic command event", { tag: "@cross-browser" }, async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      const button = document.getElementById("site-run") as HTMLElement;
      const CommandCtor = (
        globalThis as unknown as { CommandEvent?: new (t: string, i: unknown) => Event }
      ).CommandEvent;
      if (CommandCtor)
        document
          .getElementById("a")
          ?.dispatchEvent(new CommandCtor("command", { command: "--run", source: button }));
    });
    await page.waitForTimeout(500);
    expect(await page.locator("iframe").count()).toBe(0);
  });

  test("is not run by a real press that names no act", { tag: "@cross-browser" }, async ({
    page,
  }) => {
    await open(page);
    await page.locator("#neutral").click();
    await page.evaluate(() => {
      document
        .getElementById("neutral")
        ?.addEventListener(
          "click",
          (event) =>
            void (document.getElementById("a") as El).run("run", { by: event }).catch(() => {}),
          { once: true },
        );
    });
    await page.locator("#neutral").click();
    await page.waitForTimeout(500);
    expect(await page.locator("iframe").count()).toBe(0);
  });

  /** Opens the page with a link's document in playground `id`. */
  async function openWith(page: Page, id: string): Promise<void> {
    await openPage(page, `${SITE}/reader.html#${shareLink(id, `echo from ${id}`)}`);
    // It loads near the viewport (D110).
    await page.locator(`#${id}`).scrollIntoViewIfNeeded();
    await expect(page.locator(`#${id} .cm-content`)).toContainText(`echo from ${id}`);
  }

  /** Each click and Enter on `wrapper` asks `id` to run with it; the outcomes are kept. */
  async function runOnPress(page: Page, wrapper: string, id: string): Promise<void> {
    await page.evaluate(
      ([wrapper, id]) => {
        const w = window as unknown as { outcomes: string[] };
        w.outcomes ??= [];
        const run = (event: Event) =>
          void (document.getElementById(id as string) as El).run("run", { by: event }).then(
            () => w.outcomes.push("ran"),
            (e: { code?: string }) => w.outcomes.push(e.code ?? "error"),
          );
        const at = document.getElementById(wrapper as string) as HTMLElement;
        at.addEventListener("click", run);
        at.addEventListener("keydown", (event) => {
          if ((event as KeyboardEvent).key === "Enter") run(event);
        });
      },
      [wrapper, id],
    );
  }

  const outcomes = (page: Page) =>
    page.evaluate(() => (window as unknown as { outcomes: string[] }).outcomes);

  for (const [wrapper, id, what] of [
    ["wrap", "w", "a <div data-pg-act>"],
    ["bwrap", "x", "a <button data-pg-act>"],
    ["lwrap", "y", "a <label>"],
  ] as const)
    test(`is not run by a click or a key inside content that wraps it in ${what}`, {
      tag: "@cross-browser",
    }, async ({ page }) => {
      await openWith(page, id);
      await runOnPress(page, wrapper, id);
      // The press is in the playground's editor, no control of it.
      await page.locator(`#${id} .cm-content`).click();
      await page.keyboard.press("Enter");
      // The click and the key; a label also gives its playground the click (Firefox).
      await expect.poll(async () => (await outcomes(page)).length).toBeGreaterThanOrEqual(2);
      expect(new Set(await outcomes(page))).toEqual(new Set(["foreign-code"]));
      expect(await page.locator("iframe").count()).toBe(0);
    });

  test("is not run by a click on content's <label> for the site's own Run button", {
    tag: "@cross-browser",
  }, async ({ page }) => {
    await open(page);
    // The site's button names the act; content's label forwards its click there.
    await runOnPress(page, "site-act", "a");
    await page.locator("#for-act").click();
    await expect.poll(() => outcomes(page)).toEqual(["foreign-code"]);
    // A site's button in a <paidia-control>, and one with a command: the label's click is seen,
    // and nothing runs.
    const clicks = await page.evaluate(() => {
      const w = window as unknown as { clicks: string[] };
      w.clicks = [];
      for (const id of ["site-ctl-button", "site-run"])
        document.getElementById(id)?.addEventListener("click", (e) => {
          if (e.isTrusted) w.clicks.push(id);
        });
      return "CommandEvent" in window;
    });
    await expect(page.locator("#site-ctl")).toHaveAttribute("data-pg-act", "run");
    await page.locator("#for-ctl").click();
    if (clicks) await page.locator("#for-run").click();
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { clicks: string[] }).clicks))
      .toEqual(clicks ? ["site-ctl-button", "site-run"] : ["site-ctl-button"]);
    // The control's run was refused, and no engine started.
    await expect(page.locator("#a .pg-output")).toHaveAttribute("data-status", "failed");
    expect(await page.locator("iframe").count()).toBe(0);
    // The site's button itself, pressed, runs it.
    await page.locator("#site-ctl-button").click();
    await expect(page.locator("#a .pg-output")).toHaveAttribute("data-status", "ok");
    await expect(page.locator("#a .pg-output")).toContainText("from a");
  });

  /**
   * Presses an access key, with the chords of Linux and Windows. Chromium presses one only for a
   * system key from its protocol; Playwright's WebKit presses none, so its rows are the others.
   */
  async function accessKey(page: Page, browserName: string, key: string): Promise<void> {
    if (browserName !== "chromium") return page.keyboard.press(`Alt+Shift+${key}`);
    const cdp = await page.context().newCDPSession(page);
    const system = (type: string, name: string, code: number, modifiers = 1) =>
      cdp.send("Input.dispatchKeyEvent", {
        type: type as "rawKeyDown",
        modifiers,
        key: name,
        windowsVirtualKeyCode: code,
        nativeVirtualKeyCode: code,
        isSystemKey: modifiers === 1,
        ...(type === "char" ? { text: name, unmodifiedText: name } : {}),
      });
    const code = key.toUpperCase().charCodeAt(0);
    await system("rawKeyDown", "Alt", 18);
    for (const type of ["rawKeyDown", "char", "keyUp"]) await system(type, key, code);
    await system("keyUp", "Alt", 18, 0);
    await cdp.detach();
  }

  test("is not run by a click the browser gives the site's Run button for a press elsewhere", {
    tag: "@cross-browser",
  }, async ({ page, browserName }) => {
    await open(page);
    await page.evaluate(() => {
      // The page's policy refuses the submission itself; the site handles it.
      document.getElementById("site-form")?.addEventListener("submit", (e) => e.preventDefault());
    });
    const expected: string[] = [];

    // Enter in content's field of the site's form: the browser clicks the form's button.
    await runOnPress(page, "site-submit", "b");
    await page.locator("#for-form").focus();
    await page.keyboard.press("Enter");
    expected.push("foreign-code");
    await expect.poll(() => outcomes(page)).toEqual(expected);

    await runOnPress(page, "site-act", "a");
    if (browserName !== "webkit") {
      // The access key of content's label for the site's button.
      await accessKey(page, browserName, "j");
      expected.push("foreign-code");
      await expect.poll(() => outcomes(page)).toEqual(expected);
    }
    expect(await page.locator("iframe").count()).toBe(0);

    // A press of the button right after a click on its label is the reader's, also when the
    // page handles both without a task between them: Chromium takes the input queued.
    const centre = async (selector: string): Promise<{ x: number; y: number }> => {
      const box = await page.locator(selector).boundingBox();
      if (!box) throw new Error(`${selector} is not drawn`);
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    };
    await page.locator("#site-act").scrollIntoViewIfNeeded();
    if (browserName === "chromium") {
      const cdp = await page.context().newCDPSession(page);
      const sent: Promise<unknown>[] = [];
      for (const point of [await centre("#for-act"), await centre("#site-act")])
        for (const type of ["mouseMoved", "mousePressed", "mouseReleased"] as const)
          sent.push(
            cdp.send("Input.dispatchMouseEvent", { type, ...point, button: "left", clickCount: 1 }),
          );
      await Promise.all(sent);
    } else {
      await page.locator("#for-act").click();
      await page.locator("#site-act").click();
    }
    expected.push("foreign-code", "ran");
    await expect.poll(() => outcomes(page)).toEqual(expected);

    // The submit button's own access key is the site's, and comes with no pointer and no key on
    // the button, as an assistive tool's press does: the reader's press of it, once the last key
    // was not in a field of its form.
    if (browserName !== "webkit") {
      await page.locator("#neutral").click();
      await accessKey(page, browserName, "q");
      expected.push("ran");
      await expect.poll(() => outcomes(page)).toEqual(expected);
    }
  });

  /** Holds the page's script until `release()`. */
  async function holdScript(page: Page): Promise<{ release(): void }> {
    let release = (): void => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(`${SITE}/element/define.js`, async (route) => {
      await held;
      await route.continue();
    });
    return { release: () => release() };
  }

  test("is not run by Enter or Space on a Run button whose focus a press elsewhere gave it", {
    tag: "@cross-browser",
  }, async ({ page, browserName }) => {
    await open(page);
    await runOnPress(page, "site-act", "a");
    const expected: string[] = [];
    const refused = async (count: number): Promise<void> => {
      for (let n = 0; n < count; n++) expected.push("foreign-code");
      await expect.poll(() => outcomes(page)).toEqual(expected);
    };
    // A click on content's label is refused, and leaves the focus on the site's button.
    await page.locator("#for-act").click();
    await refused(1);
    await expect(page.locator("#site-act")).toBeFocused();
    // Space clicks the button; Enter is a press by itself and clicks it too.
    await page.keyboard.press("Space");
    await refused(1);
    await page.keyboard.press("Enter");
    await refused(2);
    // Content's link to the button's id gives it the focus too.
    await page.locator("#neutral").click();
    await page.locator("#to-act").click();
    await expect(page.locator("#site-act")).toBeFocused();
    await page.keyboard.press("Space");
    await refused(1);
    if (browserName !== "webkit") {
      // And so does the label's access key.
      await page.locator("#neutral").click();
      await accessKey(page, browserName, "j");
      await refused(1);
      await expect(page.locator("#site-act")).toBeFocused();
      await page.keyboard.press("Space");
      await refused(1);
    }
    expect(await page.locator("iframe").count()).toBe(0);
    // A pointer on the button is the reader's press of it.
    await page.locator("#site-act").click();
    expected.push("ran");
    await expect.poll(() => outcomes(page)).toEqual(expected);

    // A click on the label before the page's script has loaded lends the focus too.
    const fragment = shareLink("a", "echo from a again");
    await page.goto("about:blank");
    const script = await holdScript(page);
    await openPage(page, `${SITE}/reader.html#${fragment}`, "commit");
    await page.locator("#for-act").click();
    await expect(page.locator("#site-act")).toBeFocused();
    script.release();
    await expect(page.locator("#a .cm-content")).toContainText("echo from a again");
    await runOnPress(page, "site-act", "a");
    await page.keyboard.press("Space");
    await expect.poll(() => outcomes(page)).toEqual(["foreign-code"]);
  });

  test("is not run by Space on a Run button that the page's address gave the focus", {
    tag: "@cross-browser",
  }, async ({ page }) => {
    // The focus comes before the kernel's listeners or after them, as the browser has it.
    await openPage(page, `${SITE}/reader.html#site-act`);
    await expect(page.locator("#site-act")).toBeFocused();
    // It loads near the viewport (D110); a text that is not the page's, as a stored one is.
    await page.locator("#a").scrollIntoViewIfNeeded();
    await expect(page.locator("#a .cm-content")).toBeVisible();
    await page.evaluate(() =>
      (
        document.getElementById("a") as El & {
          playground?: { loadText(text: string, options: object): void };
        }
      ).playground?.loadText("echo stored", { provenance: "foreign" }),
    );
    await expect(page.locator("#a .cm-content")).toContainText("echo stored");
    await runOnPress(page, "site-act", "a");
    await page.keyboard.press("Space");
    await expect.poll(() => outcomes(page)).toEqual(["foreign-code"]);
    // Tab away and back: the focus is the reader's, and Space presses.
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    await expect(page.locator("#site-act")).toBeFocused();
    await page.keyboard.press("Space");
    await expect.poll(() => outcomes(page)).toEqual(["foreign-code", "ran"]);
  });

  test("is not run for an event older than 5 s", { tag: "@cross-browser" }, async ({ page }) => {
    await open(page);
    const commands = await page.evaluate(() => "CommandEvent" in window);
    await page.evaluate(() => {
      const w = window as unknown as { held: Event; command?: Event };
      document.getElementById("neutral")?.addEventListener("click", (event) => {
        w.held = event;
      });
      // A `commandfor` button whose command the kernel judged as it was dispatched (D153).
      const hold = document.createElement("button");
      hold.id = "hold";
      hold.type = "button";
      hold.textContent = "Hold";
      hold.setAttribute("commandfor", "neutral");
      hold.setAttribute("command", "--acme-hold");
      document.querySelector("main")?.append(hold);
      // A command does not bubble: it is heard in the capture phase, as the kernel hears it.
      document.addEventListener(
        "command",
        (event) => {
          w.command = event;
        },
        { capture: true },
      );
    });
    await page.locator("#neutral").click();
    if (commands) await page.locator("#hold").click();
    // The same verdict for a control that acts on the page (D153): a press now, none at 5 s, for
    // the click and for the command, asked in a later task than its click's.
    const press = () =>
      page.evaluate(async () => {
        const { isReaderPress } = (await import(
          "/element/controls.js" as string
        )) as typeof Controls;
        const w = window as unknown as { held: Event; command?: Event };
        return [isReaderPress(w.held), w.command === undefined ? "none" : isReaderPress(w.command)];
      });
    expect(await press()).toEqual([true, commands ? true : "none"]);
    await page.waitForTimeout(5200);
    expect(await press()).toEqual([false, commands ? false : "none"]);
    const outcome = await page.evaluate(async () => {
      try {
        await (document.getElementById("a") as El).run("run", {
          by: (window as unknown as { held: Event }).held,
        });
        return "ran";
      } catch (e) {
        return (e as { code?: string }).code ?? (e as Error).name;
      }
    });
    expect(outcome).not.toBe("ran");
    expect(await page.locator("iframe").count()).toBe(0);
  });

  test("is not run for an event of a same-origin frame's realm", { tag: "@cross-browser" }, async ({
    page,
  }) => {
    await open(page);
    const outcome = await page.evaluate(async () => {
      const frame = document.createElement("iframe");
      frame.id = "probe";
      document.body.append(frame);
      const foreign = new (
        frame.contentWindow as unknown as { MouseEvent: typeof MouseEvent }
      ).MouseEvent("click");
      try {
        await (document.getElementById("a") as El).run("run", { by: foreign });
        return "ran";
      } catch (e) {
        return (e as { code?: string }).code ?? (e as Error).name;
      }
    });
    expect(outcome).not.toBe("ran");
    expect(await page.locator("iframe:not(#probe)").count()).toBe(0);
  });

  test("is admitted by a real press of Run, and only that document", {
    tag: "@cross-browser",
  }, async ({ page }) => {
    await open(page);
    await page.locator("#a .pg-run").click();
    await expect(page.locator("#a .pg-output")).toContainText("from a");
    // The other playground's document stays unadmitted.
    await expect(page.locator("#b .pg-output")).not.toContainText("from b");
  });

  test("that came after the press is refused, and the output says so", {
    tag: "@cross-browser",
  }, async ({ page }) => {
    const said: string[] = [];
    page.on("console", (m) => said.push(m.text()));
    // The directory's index is held: the press waits for the package while the link's text arrives.
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(`${SITE}/index.json`, async (route) => {
      await held;
      await route.continue();
    });
    await openPage(page, `${SITE}/reader.html`);
    await page.locator("#a .pg-run").click();
    await page.evaluate(() =>
      (
        document.getElementById("a") as El & {
          playground?: { loadText(text: string, options: object): void };
        }
      ).playground?.loadText('echo "late"', { provenance: "foreign" }),
    );
    release();
    await expect(page.locator("#a .pg-output")).toContainText("Could not run.");
    await expect(page.locator('#a span.pg-sr[role="status"]')).toHaveText("Could not run.");
    // The refusal itself, which the console has: any other failure reads the same on the page.
    expect(said.filter((text) => text.startsWith("run() was refused"))).toHaveLength(1);
    expect(await page.locator("iframe").count()).toBe(0);
  });

  test("that came during a press of Run is refused, another key pressed or not; the next press runs it", {
    tag: "@cross-browser",
  }, async ({ page }) => {
    const said: string[] = [];
    page.on("console", (m) => said.push(m.text()));
    const refusals = () => said.filter((text) => text.startsWith("run() was refused"));
    await open(page);
    const run = page.locator("#a .pg-run");
    const output = page.locator("#a .pg-output");
    for (const [round, by] of ["the mouse", "Space"].entries()) {
      if (by === "Space") await run.focus();
      else await run.hover();
      await (by === "Space" ? page.keyboard.down(by) : page.mouse.down());
      await page.evaluate(
        (by) =>
          (
            document.getElementById("a") as El & {
              playground?: { loadText(text: string, options: object): void };
            }
          ).playground?.loadText(`echo "late for ${by}"`, { provenance: "foreign" }),
        by,
      );
      await page.keyboard.press("Shift");
      await (by === "Space" ? page.keyboard.up(by) : page.mouse.up());
      await expect(output).toContainText("Could not run.");
      // The refusal itself, on the console: one for this press.
      expect(refusals()).toHaveLength(round + 1);
      await run.click();
      await expect(output).toContainText(`echo "late for ${by}"`);
    }
  });

  test("that the address gets while the page is open runs nothing by itself, and needs a press that came after it (D270)", {
    tag: "@cross-browser",
  }, async ({ page }) => {
    const said: string[] = [];
    page.on("console", (m) => said.push(m.text()));
    await openPage(page, `${SITE}/reader.html`);
    const a = page.locator("#a");
    const code = a.locator(".cm-content");
    const output = a.locator(".pg-output");
    /** Puts a link to `text` in the page, as its author or somebody who wrote a comment did. */
    const link = (text: string) =>
      page.evaluate(
        (hash) => {
          const at = document.createElement("a");
          at.href = `#${hash}`;
          at.textContent = "Try it";
          document.querySelector("main")?.prepend(at);
        },
        shareLink("a", text),
      );
    // The page's own program runs, and its output follows the code.
    await a.evaluate((el) => el.setAttribute("live", "run"));
    await a.locator(".pg-run").click();
    await expect(output).toContainText('echo "a"');
    await link("echo from the link");
    // The pointer is down on Run as the text comes.
    await a.locator(".pg-run").hover();
    await page.mouse.down();
    await page.evaluate(() => document.querySelector("a")?.click());
    await expect(code).toContainText("echo from the link");
    await page.mouse.up();
    await expect(output).toContainText("Could not run.");
    expect(said.filter((text) => text.startsWith("run() was refused"))).toHaveLength(1);
    expect(await runWith(page, "'site'")).toBe("foreign-code");
    // Longer than an output waits that follows the code.
    await page.waitForTimeout(1500);
    await expect(output).not.toContainText("from the link");
    expect(await page.locator("iframe").count()).toBe(1);
    await a.locator(".pg-run").click();
    await expect(output).toContainText("from the link");

    // What the reader wrote stays, and the line under it says so.
    await code.click();
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.type(", mine");
    await link("echo another");
    await page.getByRole("link", { name: "Try it" }).first().click();
    await expect(a.getByRole("alert")).toHaveText(
      "This link has another program. The code here stays until you reload the page.",
    );
    await expect(code).toContainText("echo from the link, mine");
    await page.reload();
    await expect(code).toContainText("echo another");
  });

  test("is admitted by Space held on Run and released there: one press (D158)", {
    tag: "@cross-browser",
  }, async ({ page }) => {
    await open(page);
    await page.locator("#a .pg-run").focus();
    // Past the repeat delay: the second and later keydowns repeat; Space clicks at its keyup.
    for (let i = 0; i < 3; i++) await page.keyboard.down(" ");
    await page.keyboard.up(" ");
    await expect(page.locator("#a .pg-output")).toContainText("from a");
  });

  test("is admitted by Mod+Enter in the editor", { tag: "@cross-browser" }, async ({ page }) => {
    await open(page);
    await page.locator("#a .cm-content").click();
    await page.keyboard.press("ControlOrMeta+Enter");
    await expect(page.locator("#a .pg-output")).toContainText("from a");
  });

  test("a press is used once: its event admits no second playground", {
    tag: "@cross-browser",
  }, async ({ page }) => {
    await open(page);
    // A page's listener on the document runs after the playground's own: the press is used by #a.
    await page.evaluate(() => {
      document.addEventListener(
        "click",
        (event) => {
          void (document.getElementById("b") as El).run("run", { by: event }).catch(() => {});
        },
        { once: true },
      );
    });
    await page.locator("#a .pg-run").click();
    await expect(page.locator("#a .pg-output")).toContainText("from a");
    await page.waitForTimeout(500);
    await expect(page.locator("#b .pg-output")).not.toContainText("from b");
  });

  test("a site's own button with command=--run admits through a real press", {
    tag: "@cross-browser",
  }, async ({ page }) => {
    await open(page);
    const supports = await page.evaluate(() => "CommandEvent" in window);
    test.skip(!supports, "the browser has no Invoker Commands");
    await page.locator("#site-run").click();
    await expect(page.locator("#a .pg-output")).toContainText("from a");
  });
});

test.describe("a document from a link, at every rung of the editor (D105, D114)", () => {
  // A read-only block always shows the site's text, so a link never reaches the `none` rung (D117):
  // its foreign document is a cell it builds on, which comes from a link, and the most foreign part decides.
  const rungs = [
    ["a", "full", "echo from a", "from a"],
    ["c", "basic", "echo from c", "from c"],
    ["d", "none", 'echo "d"', "from a"],
  ] as const;
  for (const [id, rung, shown, printed] of rungs)
    test(`${rung}: no worker before the reader's press, none for a script, then the press runs it`, {
      tag: "@cross-browser",
    }, async ({ page }) => {
      const fetched: string[] = [];
      page.on("request", (request) => {
        const path = new URL(request.url()).pathname;
        if (/^\/(blobs|frame)\//.test(path)) fetched.push(path);
      });
      const hash = ["a", "c"].map((i) => shareLink(i, `echo from ${i}`)).join("&");
      await openPage(page, `${SITE}/reader.html#${hash}`);
      await expect(page.locator(`#${id}`)).toContainText(shown);
      // The link has reached its cell, which the `none` block builds on.
      await expect(page.locator("#a")).toContainText("echo from a");
      await page.waitForTimeout(1500);
      expect(fetched).toEqual([]);
      // A script's own start of the engine (no reader's event): refused at every rung.
      const outcomes = await page.evaluate(async (target) => {
        const el = document.getElementById(target) as El & {
          activate(options?: unknown): Promise<unknown>;
        };
        const code = async (f: () => Promise<unknown>) => {
          try {
            await f();
            return "ran";
          } catch (e) {
            return (e as { code?: string }).code ?? (e as Error).name;
          }
        };
        return [
          await code(() => el.run("run", { by: "site" })),
          await code(() => el.activate({ by: "site" })),
        ];
      }, id);
      expect(outcomes).not.toContain("ran");
      // A site's own call that is refused says nothing in the output: the caller has the rejection.
      await expect(page.locator(`#${id} .pg-output`)).toHaveAttribute("data-status", "idle");
      // The reader's typing before a press lifts nothing.
      if (rung !== "none") {
        await page.locator(`#${id} .cm-content`).click();
        await page.keyboard.type(" ");
      }
      await page.waitForTimeout(500);
      expect(fetched).toEqual([]);
      expect(await page.locator("iframe").count()).toBe(0);
      // The reader's press runs it.
      await page.locator(`#${id} .pg-run`).click();
      await expect(page.locator(`#${id} .pg-output`)).toContainText(printed);
    });
});

test.describe("a control that acts on the page (D153)", () => {
  test("Copy copies on the reader's press only: never from a script's click() or a forged event", {
    tag: "@cross-browser",
  }, async ({ page, context, browserName }) => {
    // The clipboard permission is Chromium's to grant, and only there does the test read it.
    const chromium = browserName === "chromium";
    if (chromium) await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await openPage(page, `${SITE}/reader.html`);
    await expect(page.locator("#a .cm-content")).toContainText('echo "a"');
    const said = () =>
      page.evaluate(async () => {
        const { acknowledgement } = (await import(
          "/element/controls.js" as string
        )) as typeof Controls;
        const pg = await (document.getElementById("a") as HTMLElement & { ready: Promise<Pg> })
          .ready;
        return acknowledgement(pg)?.said ?? "nothing";
      });
    if (chromium) await page.evaluate(() => navigator.clipboard.writeText("old"));
    await page.evaluate(async () => {
      const { pressControl } = (await import("/element/controls.js" as string)) as typeof Controls;
      const pg = await (document.getElementById("a") as HTMLElement & { ready: Promise<Pg> }).ready;
      // A site's button that presses Copy with the event it is given, and a `commandfor` button.
      const own = document.createElement("button");
      own.id = "site-copy";
      own.type = "button";
      own.textContent = "Site copy";
      own.addEventListener("click", (event) => void pressControl(pg, "copy", event));
      const command = document.createElement("button");
      command.type = "button";
      command.setAttribute("commandfor", "a");
      command.setAttribute("command", "--copy");
      document.querySelector("main")?.append(own, command);
      // The script's forgeries: a plain object, a synthetic click, and its own click()s.
      const forged = { isTrusted: true, type: "click", timeStamp: performance.now() };
      await pressControl(pg, "copy", forged as unknown as Event);
      await pressControl(pg, "copy", new MouseEvent("click"));
      own.click();
      command.click();
    });
    await page.waitForTimeout(500);
    expect(await said()).toBe("nothing");
    if (chromium) expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("old");
    // The reader's press of the site's own button copies.
    await page.locator("#site-copy").click();
    await expect.poll(said).toBe("copied");
    if (chromium)
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('echo "a"');
  });

  test("Share copies a link that opens the reader's code, which then runs nothing by itself (D191)", {
    tag: "@cross-browser",
  }, async ({ page, context, browserName }) => {
    if (browserName === "chromium")
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await openPage(page, `${SITE}/reader.html`);
    const a = page.locator("#a");
    await a.evaluate((el) => {
      el.setAttribute("toolbar", "run share");
      document.querySelector("main")?.append(document.createElement("textarea"));
    });
    await a.locator(".cm-content").click();
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.type(" shared");
    const share = a.locator('[part~="share"]');
    await expect(share).toHaveAccessibleName("Share");
    const width = (await share.boundingBox())?.width;
    // A script's press gives nothing.
    await share.evaluate((el) => (el as HTMLElement).click());
    await page.waitForTimeout(300);
    await expect(share).toHaveAccessibleName("Share");
    await share.click();
    await expect(share).toHaveAccessibleName("Link copied");
    expect((await share.boundingBox())?.width).toBe(width);
    await page.locator("textarea").focus();
    await page.keyboard.press("ControlOrMeta+v");
    const link = await page.locator("textarea").inputValue();
    expect(link).toMatch(/\/reader\.html#pg\.a=[A-Za-z0-9_-]+$/);

    const other = await context.newPage();
    await openPage(other, link);
    await expect(other.locator("#a .cm-content")).toContainText('echo "a" shared');
    await expect(other.locator("#b .cm-content")).toContainText('echo "b"');
    const provenance = other
      .locator("#a")
      .evaluate(
        (el) => (el as unknown as { playground: { provenance: string } }).playground.provenance,
      );
    expect(await provenance).toBe("foreign");
    expect(await other.locator("iframe").count()).toBe(0);

    // No link, no button.
    await a.evaluate((el) => el.removeAttribute("share"));
    await expect(share).toHaveCount(0);
  });
});
