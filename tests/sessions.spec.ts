/**
 * Sessions kept between runs (docs/plan.md D98): playgrounds with one `session` name run in one
 * environment of the worker, the toolbar's chip says so, Reset session forgets it, and a run that
 * passes its limit ends it with the reason said. A share link's code runs in an environment of its
 * own (`nb:foreign`), and a foreign chain goes whole with the reader's press. The echo fixture's
 * `session` output names the session it ran in, counts its runs and the words its runs defined
 * (`def w`, `use w`); a document that starts with "hang" never answers. The chip, its controls and the feature are downloaded only by a playground with
 * `session`.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { FULL } from "./sites.ts";

type Pg = HTMLElement & {
  run(output: string, options?: { by?: Event }): Promise<object>;
  value: string;
};
/** Runs the session output (a demand output, so nothing runs it by itself) and gives its result as text. */
const run = (p: Locator) => p.evaluate(async (e) => JSON.stringify(await (e as Pg).run("session")));
const chip = (p: Locator) => p.locator(".pg-session");

/** A share link's fragment: deflate-raw, then base64url (core/storage.ts). */
async function payload(page: Page, text: string): Promise<string> {
  return page.evaluate(async (code) => {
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
}

/** The code box's top, in the host's box, sampled once per frame for `ms`. */
async function codeTops(page: Page, ms: number): Promise<number[]> {
  return page.evaluate(
    (span) =>
      new Promise<number[]>((resolve) => {
        const host = document.getElementById("a") as HTMLElement;
        const tops: number[] = [];
        const end = performance.now() + span;
        const tick = () => {
          const code = host.shadowRoot?.querySelector(".pg-editor, .pg-code");
          if (code) tops.push(code.getBoundingClientRect().top - host.getBoundingClientRect().top);
          if (performance.now() < end) requestAnimationFrame(tick);
          else resolve(tops);
        };
        tick();
      }),
    ms,
  );
}

test("playgrounds of one session share an environment; Reset session forgets it", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await page.goto(`${FULL}/sessions.html`);
  const a = page.locator("#a");
  const b = page.locator("#b");
  const c = page.locator("#c");
  await expect(a.locator(".cm-content, .pg-code").first()).toBeAttached();

  await test.step("the chip is in the playgrounds of a session only", async () => {
    await expect(chip(a)).toContainText("Session nb · 0 runs");
    await expect(chip(b)).toContainText("Session nb · 0 runs");
    await expect(c.locator(".pg-session")).toHaveCount(0);
  });

  await test.step("a run in one is the session's next run in the other", async () => {
    expect(await run(a)).toContain("session nb: run 1");
    await expect(chip(a)).toContainText("Session nb · 1 run");
    await expect(chip(a)).toContainText("Run 1");
    const second = await run(b);
    expect(second).toContain("session nb: run 2");
    expect(second).toContain("w: defined");
    await expect(chip(b)).toContainText("Run 2");
    await expect(chip(a)).toContainText("Session nb · 2 runs");
  });

  await test.step("a playground without a session runs in an environment of its own", async () => {
    const own = await run(c);
    expect(own).toContain("session none: run 1");
    expect(own).toContain("w: undefined");
  });

  await test.step("an edit since the run is said", async () => {
    await a.evaluate((e) => {
      (e as Pg).value = "def w\ndef x";
    });
    await expect(chip(a)).toContainText("edited since run");
    await expect(chip(b)).not.toContainText("edited since run");
  });

  await test.step("no accessibility violation (WCAG 2.2 A and AA)", async () => {
    const { violations } = await new AxeBuilder({ page })
      .include("#a")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(
      violations.map(
        (v) =>
          `${v.id}: ${v.nodes.map((n) => `${n.target} ${n.any.map((c) => c.message).join(" ")}`).join(" ")}`,
      ),
    ).toEqual([]);
  });

  await test.step("Reset session forgets the words, the runs and the results", async () => {
    await chip(b).getByRole("button", { name: "Reset session" }).click();
    await expect(chip(a)).toContainText("Session nb · 0 runs");
    const again = await run(b);
    expect(again).toContain("session nb: run 1");
    expect(again).toContain("w: undefined");
  });
});

test("a share link's code runs in an environment of its own: it sees none of the page's, and changes none of it", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await page.goto(`${FULL}/sessions.html`);
  const link = await payload(page, "def w");
  await page.goto("about:blank");
  await page.goto(`${FULL}/sessions.html#pg.f=${link}`);
  const f = page.locator("#f");
  await expect(f.locator(".cm-content")).toContainText("def w");
  await expect(chip(f)).toContainText("Session nb");
  // Foreign code runs only on the reader's press (D115).
  await page.evaluate(() => {
    document.getElementById("press")?.addEventListener(
      "click",
      (event) => {
        const pg = document.getElementById("f") as Pg;
        (window as unknown as { ran: Promise<string> }).ran = pg
          .run("session", { by: event })
          .then((r) => JSON.stringify(r));
      },
      { once: true },
    );
  });
  await page.locator("#press").click();
  const theirs = await page.evaluate(() => (window as unknown as { ran: Promise<string> }).ran);
  expect(theirs).toContain("session nb:foreign: run 1");
  const ours = await run(page.locator("#b"));
  expect(ours).toContain("session nb: run 1");
  expect(ours).toContain("w: undefined");
});

test("a foreign chain runs whole on the reader's press, and not at all without it", {
  tag: "@cross-browser",
}, async ({ page }) => {
  // Tall enough for every playground of the page to be seen, so each asks for its editor.
  await page.setViewportSize({ width: 1280, height: 2400 });
  await page.goto(`${FULL}/sessions.html`);
  const [g, h] = [await payload(page, "def v"), await payload(page, "use v")];
  await page.goto("about:blank");
  await page.goto(`${FULL}/sessions.html#pg.g=${g}&pg.h=${h}`);
  await expect(page.locator("#h .cm-content")).toContainText("use v");
  // The site's calls run none of it: each refusal names foreign code.
  for (const id of ["#g", "#h"]) {
    const refused = await page.locator(id).evaluate((e) =>
      (e as Pg).run("session").then(
        () => "ran",
        (error: Error) => error.message,
      ),
    );
    expect(refused).toContain("share link");
  }
  // `g` joins the environment its code names, where nothing ran: a reset of the session does.
  await chip(page.locator("#g")).getByRole("button", { name: "Reset session" }).click();
  await page.evaluate(() => {
    document.getElementById("press")?.addEventListener(
      "click",
      (event) => {
        const pg = document.getElementById("h") as Pg;
        (window as unknown as { ran: Promise<string> }).ran = pg
          .run("session", { by: event })
          .then((r) => JSON.stringify(r));
      },
      { once: true },
    );
  });
  await page.locator("#press").click();
  // The press runs `h` with the text of `g`, which never ran by itself.
  const ran = await page.evaluate(() => (window as unknown as { ran: Promise<string> }).ran);
  expect(ran).toContain("session nb:foreign: run 1");
  expect(ran).toContain("v: defined");
  await expect(chip(page.locator("#g"))).not.toContainText("Run 1");
});

test("a run past its limit ends the session, says why, and Run all again starts a new one", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await page.goto(`${FULL}/sessions.html`);
  const a = page.locator("#a");
  const b = page.locator("#b");
  await expect(chip(a)).toContainText("Session nb · 0 runs");
  expect(await run(a)).toContain("session nb: run 1");
  await expect(chip(a)).toContainText("Session nb · 1 run");

  await b.evaluate((e) => {
    (e as Pg).value = "hang";
  });
  void run(b).catch(() => {});
  const lost = chip(b).locator('[part="session-lost"]');
  await expect(lost).toContainText("The session was reset", { timeout: 15_000 });
  await expect(chip(a).locator('[part="session-lost"]')).toContainText("The session was reset");
  await expect(chip(b).getByRole("status")).toContainText("The session was reset");

  await chip(a).getByRole("button", { name: "Run all again" }).click();
  await expect(chip(a)).toContainText("Session nb · 1 run", { timeout: 15_000 });
});

test("the chip arriving moves nothing: the code box stays where it is", async ({ page }) => {
  await page.goto(`${FULL}/sessions.html`);
  const tops = await codeTops(page, 1500);
  expect(tops.length).toBeGreaterThan(1);
  const settled = tops.at(-1) as number;
  // The box is in place from the first frame it exists, to the sub-pixel the browsers round to.
  for (const top of tops) expect(Math.abs(top - settled)).toBeLessThan(0.75);
});

test("a page without a session downloads none of the feature, the chip or its controls", async ({
  page,
}) => {
  const files: string[] = [];
  page.on("request", (request) => files.push(new URL(request.url()).pathname));
  await page.goto(`${FULL}/element.html`);
  await expect(page.locator("#first .cm-content")).toBeAttached();
  expect(files.filter((f) => /\/session-[^/]*\.js$/.test(f))).toEqual([]);
});

/** The toolbar's controls' boxes, by their class, but the chip's region. */
const boxes = (p: Locator) =>
  p.evaluate((e) => {
    const bar = e.shadowRoot?.querySelector(".pg-toolbar");
    return [...(bar?.children ?? [])]
      .filter((c) => !c.hasAttribute("data-region"))
      .map((c) => {
        const r = c.getBoundingClientRect();
        return [c.className, Math.round(r.left * 4) / 4, Math.round(r.top * 4) / 4];
      });
  });

test("the chip's place is held from the first paint: no control moves when it arrives", {
  tag: "@cross-browser",
}, async ({ page }) => {
  // The chip's chunk waits until the test lets it through.
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(/session-chip/, async (route) => {
    await gate;
    await route.continue();
  });
  await page.goto(`${FULL}/sessions.html`);
  const a = page.locator("#a");
  await expect(a.locator(".pg-run")).toBeVisible();
  // The package's entry in the catalogue names the language and Run's download, which widen the
  // controls before them: the controls are measured once those are drawn, with only the chip to come.
  await expect(a.locator(".pg-language")).toHaveText("Echo");
  await expect(a.locator(".pg-run .pg-size")).not.toBeEmpty();
  await expect(a.locator(".pg-session")).toHaveCount(0);
  const before = await boxes(a);
  expect(before.length).toBeGreaterThan(1);
  release();
  await expect(a.locator(".pg-session")).toContainText("Session nb");
  expect(await boxes(a)).toEqual(before);
});

test("a narrow toolbar holds the rows it had without a session", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await page.goto(`${FULL}/sessions.html`);
  // Both toolbars drawn in full: the language, Run's download and, in #a, the chip.
  await expect(page.locator("#a .pg-session")).toContainText("Session nb");
  for (const id of ["#a", "#c"]) {
    await expect(page.locator(`${id} .pg-language`)).toHaveText("Echo");
    await expect(page.locator(`${id} .pg-run .pg-size`)).not.toBeEmpty();
  }
  // 240 px wide, through CSSOM (the page's policy has no inline styles); measured after two frames.
  // Its height says how many rows the toolbar has: counting children's tops does not, since a
  // `display: contents` child has no box and a centred item's top is not its row's.
  const heights = await page.evaluate(async () => {
    for (const id of ["a", "c"]) (document.getElementById(id) as HTMLElement).style.width = "240px";
    for (let i = 0; i < 2; i++) await new Promise((done) => requestAnimationFrame(done));
    return ["a", "c"].map((id) => {
      const bar = document.getElementById(id)?.shadowRoot?.querySelector(".pg-toolbar");
      return Math.round(bar?.getBoundingClientRect().height ?? 0);
    });
  });
  expect(heights[0]).toBeGreaterThan(0);
  expect(heights[0]).toBe(heights[1]);
  const overflow = await page.evaluate(() => {
    const bar = document
      .getElementById("a")
      ?.shadowRoot?.querySelector(".pg-toolbar") as HTMLElement;
    return bar.scrollWidth - bar.clientWidth;
  });
  expect(overflow).toBeLessThanOrEqual(0);
});
