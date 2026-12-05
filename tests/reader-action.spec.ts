/**
 * The reader's action in real browsers (docs/plan.md D115, D109 row 6): a document that came
 * from a link runs only on a trusted press of a control that names the act. Every forgery below
 * is a page's script trying to pass for the reader; none may start an engine (no frame). The
 * positives are real presses made by the browser (Playwright's input is trusted).
 */
import { expect, type Page, test } from "@playwright/test";

const SITE = `http://localhost:${process.env["E2E_PORT"] ?? "4640"}`;

async function link(page: Page, id: string, text: string): Promise<string> {
  const fragment = await page.evaluate(async (code) => {
    const bytes = new TextEncoder().encode(
      JSON.stringify({ language: "echo", files: [{ name: "main", text: code }] }),
    );
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"));
    const out = new Uint8Array(await new Response(stream).arrayBuffer());
    return btoa(String.fromCharCode(...out))
      .replaceAll("+", "-")
      .replaceAll("/", "_")
      .replace(/=+$/, "");
  }, text);
  return `pg.${id}=${fragment}`;
}

async function open(page: Page): Promise<void> {
  await page.goto(`${SITE}/reader.html`);
  const a = await link(page, "a", "echo from a");
  const b = await link(page, "b", "echo from b");
  await page.goto("about:blank");
  await page.goto(`${SITE}/reader.html#${a}&${b}`);
  await expect(page.locator("#a .cm-content")).toContainText("echo from a");
  await expect(page.locator("#b .cm-content")).toContainText("echo from b");
}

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
    test(`is not run for ${name}`, async ({ page }) => {
      await open(page);
      expect(await runWith(page, make)).not.toBe("ran");
      expect(await page.locator("iframe").count()).toBe(0);
    });
  }

  test("is not run by a synthetic click() on Run, nor on a neutral button", async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      document.getElementById("a")?.shadowRoot?.querySelector<HTMLElement>(".pg-run")?.click();
      (document.getElementById("neutral") as HTMLElement).click();
      document.getElementById("site-run")?.click();
    });
    await page.waitForTimeout(500);
    expect(await page.locator("iframe").count()).toBe(0);
  });

  test("is not run by a synthetic command event", async ({ page }) => {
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

  test("is not run by a real press that names no act", async ({ page }) => {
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

  test("is not run for an event older than 5 s", async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      document.getElementById("neutral")?.addEventListener("click", (event) => {
        (window as unknown as { held: Event }).held = event;
      });
    });
    await page.locator("#neutral").click();
    await page.waitForTimeout(5200);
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

  test("is not run for an event of a same-origin frame's realm", async ({ page }) => {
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

  test("is admitted by a real press of Run, and only that document", async ({ page }) => {
    await open(page);
    await page.locator("#a .pg-run").click();
    await expect(page.locator("#a .pg-output")).toContainText("from a");
    // The other playground's document stays unadmitted.
    await expect(page.locator("#b .pg-output")).not.toContainText("from b");
  });

  test("is admitted by Mod+Enter in the editor", async ({ page }) => {
    await open(page);
    await page.locator("#a .cm-content").click();
    await page.keyboard.press("ControlOrMeta+Enter");
    await expect(page.locator("#a .pg-output")).toContainText("from a");
  });

  test("a press is used once: its event admits no second playground", async ({ page }) => {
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

  test("a site's own button with command=--run admits through a real press", async ({ page }) => {
    await open(page);
    const supports = await page.evaluate(() => "CommandEvent" in window);
    test.skip(!supports, "the browser has no Invoker Commands");
    await page.locator("#site-run").click();
    await expect(page.locator("#a .pg-output")).toContainText("from a");
  });
});
