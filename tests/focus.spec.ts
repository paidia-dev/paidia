/**
 * Where the reader's focus goes when a view hides, removes or disables what has it (docs/plan.md D185,
 * `packages/view/focus.ts`): on, inside the same playground, and the page does not scroll. One table for the
 * toolbar, the regions and a control placed alone; WCAG 2.4.3 (docs/accessibility.md).
 */
import { expect, type Page, test } from "@playwright/test";
import { FULL, NONE, openPage, servePage } from "./sites.ts";

/** What has the focus, through the shadow roots: the id of its element on the page, and what it is there. */
const focus = (page: Page): Promise<string> =>
  page.evaluate(() => {
    const id = document.activeElement?.id ?? "";
    let at = document.activeElement;
    while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement;
    if (!at || at === document.body) return "nothing";
    const name = /pg-(?!button)[a-z-]+/.exec(at.getAttribute("class") ?? "")?.[0];
    const what = at.classList.contains("cm-content") ? "editor" : (name ?? at.localName);
    return id === at.id && id ? id : `${id} ${what}`;
  });

/** The reader reads a question that took the focus: a key in the first half second is not an answer (D158). */
const reads = (page: Page) => page.waitForTimeout(600);

/** Takes the focus away, as the reader's Tab does: one that a drawing gave is not pressed. */
const away = (page: Page) =>
  page.evaluate(() => {
    let at = document.activeElement;
    while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement;
    (at as HTMLElement | null)?.blur();
  });

/** Puts another person's text into the playground `id`, as a shared link does. */
const foreign = (page: Page, id: string, text: string) =>
  page.evaluate(
    ([id, text]) => {
      type El = HTMLElement & {
        playground: { loadText(text: string, options: { provenance: "foreign" }): void };
      };
      (document.getElementById(id) as El).playground.loadText(text, { provenance: "foreign" });
    },
    [id, text] as const,
  );

const open = async (page: Page, body: string): Promise<void> => {
  const url = `${FULL}/focus.html`;
  await servePage(
    page,
    url,
    [
      '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Focus</title>',
      '<link rel="stylesheet" href="/focus.css"><script type="module" src="/element/define.js"></script></head>',
      `<body><main><button id="before" type="button">before</button><p></p>${body}`,
      '<p></p><button id="after" type="button">after</button></main></body></html>',
    ].join("\n"),
  );
  // Room above and below: a focus that scrolls is seen.
  await page.route("**/focus.css", (route) =>
    route.fulfill({ contentType: "text/css", body: "p { height: 1200px }" }),
  );
  await openPage(page, url);
};

/** The Run of the playground `p`, drawn by a control placed alone. */
const DRAWN = '<p></p><paidia-control id="c" for="p" name="run"></paidia-control>';

/** The `degrade` package asks for a line where the browser has JSPI: each says so here. */
const asks = (page: Page) =>
  page.addInitScript(() => {
    if (!("Suspending" in WebAssembly))
      Object.defineProperty(WebAssembly, "Suspending", { value: () => {}, configurable: true });
  });

const STEPS = "intro n.\nintro m.\nintro k.";

/** A control pressed by its key, and what has the focus after it. `alone`: the same with the control placed alone. */
const ROWS: {
  what: string;
  playground: string;
  code: string;
  press: string;
  after: string;
  alone?: string;
}[] = [
  {
    what: "Edit goes to the editor",
    playground: 'language="echo" readonly toolbar="edit run reset"',
    code: "one",
    press: "edit",
    after: "p editor",
  },
  {
    what: "Edit goes to the editor that it brings",
    playground: 'language="echo" editor="none" toolbar="edit run"',
    code: "one",
    press: "edit",
    after: "p editor",
  },
  {
    what: "Activate of a package that only checks goes to the editor",
    playground: 'language="checker"',
    code: "let foo = 1",
    press: "run",
    after: "p editor",
  },
  ...["step-back", "step", "step-to"].map((name) => ({
    what: `${name} keeps it`,
    playground: 'language="steps" toolbar="step-back step step-to run"',
    code: STEPS,
    press: name,
    after: `p pg-${name}`,
    alone: `c pg-${name}`,
  })),
];

for (const { what, playground, code, press, after, alone = after } of ROWS)
  test(`the focus after a press: ${what} (D185)`, { tag: "@cross-browser" }, async ({ page }) => {
    await open(
      page,
      `<paidia-playground id="p" ${playground} base="/"><pre><code>${code}</code></pre></paidia-playground><paidia-control id="c" for="p" name="${press}"></paidia-control>`,
    );
    for (const [host, expected] of [
      ["#p", after],
      ["#c", alone],
    ] as const) {
      await test.step(host === "#p" ? "in the toolbar" : "placed alone", async () => {
        const button = page.locator(host).locator(`.pg-${press}`);
        await expect(button).toBeEnabled();
        await button.focus();
        // WebKit scrolls to what has the focus a moment after `focus()`.
        await expect(button).toBeInViewport();
        const at = await page.evaluate(() => scrollY);
        await page.keyboard.press("Enter");
        if (press === "edit" || press === "run") await expect(button).toBeHidden();
        // The button cannot be pressed while the engine starts, and can again.
        else
          await page.waitForFunction(() => {
            const el = document.querySelector("#p") as HTMLElement & {
              playground: { state: { engine: string } };
            };
            return el.playground.state.engine === "ready";
          });
        await expect.poll(() => focus(page)).toBe(expected);
        expect(await page.evaluate(() => scrollY)).toBe(at);
      });
      if (host === "#p") {
        // The page starts at its top again: only the focus scrolls it.
        await page.evaluate(() => {
          history.scrollRestoration = "manual";
        });
        await page.reload();
      }
    }
  });

/** The button that has the focus, by its words. */
const pressed = (page: Page): Promise<string> =>
  page.evaluate(() => {
    let at = document.activeElement;
    while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement;
    return at?.matches("button") ? (at.textContent ?? "") : "no button";
  });

test("the focus of an item's button goes to what stands in its place after the press, and a key held down is one press (D185)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await open(
    page,
    '<paidia-playground id="p" language="parts" base="/"><pre><code>play</code></pre></paidia-playground>',
  );
  const output = page.locator('#p .pg-output[data-output="run"]');
  const action = (words: string) => output.getByRole("button", { name: words, exact: true });
  await page.locator("#p .pg-run").click();
  await action("Go right in 1").focus();
  await expect(action("Go right in 1")).toBeInViewport();
  const at = await page.evaluate(() => scrollY);
  await test.step("the first of the actions with the same id, which the key held down does not press", async () => {
    for (let i = 0; i < 12; i++) {
      await page.keyboard.down("Enter");
      await page.waitForTimeout(50);
    }
    await page.keyboard.up("Enter");
    await page.keyboard.press("Space");
    await expect(output).toContainText("seen: 2");
    expect(await pressed(page)).toBe("Go left in 2");
  });
  await test.step("the first action there is, where none has its id", async () => {
    await reads(page);
    await page.keyboard.press("Enter");
    await expect(output).toContainText("seen: 3");
    expect(await pressed(page)).toBe("Back");
  });
  await test.step("the same button, which the next key presses, while its item offers it, else another of that item", async () => {
    await reads(page);
    await page.keyboard.press("Enter");
    await expect(output).toContainText("seen: 2");
    expect(await pressed(page)).toBe("Back");
    await page.keyboard.press("Enter");
    await expect(output).toContainText("seen: 1");
    expect(await pressed(page)).toBe("Stay");
  });
  await test.step("a button that cannot be pressed for a while says so, and is `disabled` once the reader has gone on", async () => {
    await page.evaluate(() => {
      (document.querySelector("#p") as HTMLElement & { value: string }).value = "play on";
    });
    await expect(action("Stay")).toHaveAttribute("aria-disabled", "true");
    expect(await pressed(page)).toBe("Stay");
    await page.locator("#before").evaluate((el) => el.focus({ preventScroll: true }));
    await expect(action("Stay")).not.toHaveAttribute("aria-disabled");
    await expect(action("Stay")).toBeDisabled();
  });
  expect(await page.evaluate(() => scrollY)).toBe(at);
});

test("steady keys press an item's action whose words change at each press, though never in the half second after new words, and the last of a list leaves the focus to the one before (D185)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await open(
    page,
    '<paidia-playground id="p" language="parts" base="/"><pre><code>list</code></pre></paidia-playground>',
  );
  const action = (words: string) => page.locator("#p").getByRole("button", { name: words });
  await page.locator("#p .pg-run").click();
  await action("Add to c (0)").focus();
  // How long the words had stood at each key, and at each press that came of one.
  await page.locator('#p .pg-output[data-output="run"]').evaluate((output) => {
    const log = { keydown: [] as number[], click: [] as number[] };
    const words = () => [...output.querySelectorAll("button")].map((b) => b.textContent).join();
    let [since, last] = [Number.NEGATIVE_INFINITY, words()];
    new MutationObserver(() => {
      if (words() !== last) since = performance.now();
      last = words();
    }).observe(output, { childList: true, subtree: true });
    for (const type of ["keydown", "click"] as const)
      window.addEventListener(type, () => log[type].push(performance.now() - since), true);
    Object.assign(window, { log });
  });
  for (let i = 0; i < 10; i++) await page.keyboard.press("Enter", { delay: 300 });
  const { keydown, click } = await page.evaluate(
    () => (window as unknown as { log: Record<"keydown" | "click", number[]> }).log,
  );
  expect(click.length, `${keydown}`).toBeGreaterThanOrEqual(3);
  expect(Math.min(...click), `${keydown}`).toBeGreaterThan(490);
  expect(Math.min(...keydown), "one came early").toBeLessThan(400);
  expect(await pressed(page)).toBe(`Add to c (${click.length})`);

  await action("Delete c").focus();
  await page.keyboard.press("Enter");
  await expect(action("Delete c")).toHaveCount(0);
  expect(await pressed(page)).toBe("Delete b");
});

test("the focus of Stop goes to Run as the run ends, or to Reset where there is neither Run nor an editor (D185)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await asks(page);
  const code = "<pre><code>Name?</code></pre></paidia-playground>";
  await open(
    page,
    [
      `<paidia-playground id="p" language="degrade" base="/" toolbar="stop reset">${code}`,
      `<paidia-playground id="q" language="degrade" base="/" toolbar="stop reset" editor="none">${code}`,
      '<paidia-control id="run" for="p" name="run"><button id="mine" type="button">Go</button></paidia-control>',
      '<paidia-control id="stop" for="p" name="stop"></paidia-control>',
    ].join(""),
  );
  const press = async (id: string, host: string) => {
    await page.locator(id).evaluate((el) => {
      void (el as HTMLElement & { run(): Promise<unknown> }).run().catch(() => {});
    });
    // The program waits for a line, which a run of the page's gives no focus.
    await expect(page.locator(id).locator(".pg-ask-line")).toBeVisible();
    const stop = page.locator(host).locator(".pg-stop");
    await stop.focus();
    await page.keyboard.press("Enter");
    await expect(stop).toBeHidden();
  };
  // The Run may be the site's own button, elsewhere on the page, and Stop too. Its control comes by itself: before that
  // the focus goes to the editor.
  await page.waitForFunction(() => document.querySelector("#run")?.shadowRoot?.firstElementChild);
  await press("#p", "#p");
  await expect.poll(() => focus(page)).toBe("mine");
  await press("#p", "#stop");
  await expect.poll(() => focus(page)).toBe("mine");
  await press("#q", "#q");
  await expect.poll(() => focus(page)).toBe("q pg-reset");
});

test("a site's own Run keeps the focus during its run, and no press of it is heard (D185)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await open(
    page,
    [
      '<paidia-playground id="p" language="echo" base="/"><pre><code>one</code></pre></paidia-playground>',
      '<paidia-control for="p" name="run"><button id="mine" type="button">Go</button></paidia-control>',
    ].join(""),
  );
  const mine = page.locator("#mine");
  await expect(page.locator("#p .pg-run")).toBeEnabled();
  await mine.evaluate((button) => {
    button.addEventListener("click", () => {
      button.dataset["heard"] = `${Number(button.dataset["heard"] ?? 0) + 1}`;
    });
  });
  // Its engine never comes.
  await page.route("**/blobs/**", () => {});
  await mine.focus();
  await page.keyboard.press("Enter");
  await expect(mine).toHaveAttribute("aria-disabled", "true");
  await page.keyboard.press("Enter");
  expect(await focus(page)).toBe("mine");
  await expect(mine).toHaveAttribute("data-heard", "1");
  // Once the reader has gone on it is `disabled`, as any button is.
  await page.locator("#before").evaluate((el) => el.focus({ preventScroll: true }));
  await expect(mine).toBeDisabled();
  await expect(mine).not.toHaveAttribute("aria-disabled");
});

test("the focus of the session's buttons goes to the one that stands there next (D185)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await open(
    page,
    '<paidia-playground id="p" language="echo" base="/" session="nb" tabs="session"><pre><code>def w</code></pre></paidia-playground>',
  );
  const p = page.locator("#p");
  await p.locator(".pg-run").click();
  await expect(p.locator(".pg-session-cell")).toBeVisible();
  await p.locator(".pg-session-reset").focus();
  await page.keyboard.press("Enter");
  await expect(p.locator(".pg-session-cell")).toBeHidden();
  expect(await focus(page)).toBe("p pg-session-reset");
  await page.evaluate(() => {
    const el = document.querySelector("#p") as HTMLElement & {
      value: string;
      run(o: string): Promise<unknown>;
    };
    el.value = "hang";
    void el.run("session").catch(() => {});
  });
  const again = p.locator(".pg-session-rerun");
  await expect(again).toBeVisible({ timeout: 20_000 });
  await away(page);
  await again.focus();
  await page.keyboard.press("Enter");
  await expect(again).toBeHidden();
  await expect.poll(() => focus(page)).toMatch(/^p pg-(session-reset|run)$/);
});

test("the focus of a program's line goes back to what had it, and stays where the reader went (D185)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await asks(page);
  await open(
    page,
    `<paidia-playground id="p" language="degrade" base="/"><pre><code>Name?</code></pre></paidia-playground>${DRAWN}`,
  );
  const line = page.locator("#p .pg-ask-line");
  const ask = async (host: string) => {
    await away(page);
    await page.locator(`${host} .pg-run`).focus();
    await page.keyboard.press("Enter");
    await expect.poll(() => focus(page)).toBe("p pg-field-text");
  };
  for (const host of ["#p", "#c"]) {
    await ask(host);
    await page.keyboard.press("Control+d");
    await expect(line).toBeHidden();
    await expect.poll(() => focus(page)).toBe(`${host.slice(1)} pg-run`);
  }
  await ask("#p");
  await page.evaluate(() => {
    document.getElementById("before")?.focus({ preventScroll: true });
    (document.querySelector("#p") as HTMLElement & { stop(): void }).stop();
  });
  await expect(line).toBeHidden();
  expect(await focus(page)).toBe("before");
});

test("what the reader still types for a program that has ended presses nothing, and admits no foreign text; a key after that runs again (D185)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await asks(page);
  await open(
    page,
    `<paidia-playground id="p" language="degrade" base="/"><pre><code>Name?</code></pre></paidia-playground>${DRAWN}`,
  );
  const line = page.locator("#p .pg-ask-line");
  await page.evaluate(() => {
    const runs: string[] = [];
    Object.assign(window, { runs });
    document.querySelector("#p")?.addEventListener("playground-ask", () => runs.push("ask"));
  });
  const runs = () => page.evaluate(() => (window as unknown as { runs: string[] }).runs.length);
  let count = 0;
  for (const host of ["#c", "#p"])
    for (const foreign of [false, true]) {
      await test.step(`${host}, ${foreign ? "a foreign text comes" : "the run ends"}`, async () => {
        await page.evaluate(() => {
          (document.querySelector("#p") as HTMLElement & { value: string }).value = "Name?";
        });
        await away(page);
        const run = page.locator(`${host} .pg-run`);
        await run.focus();
        await page.keyboard.press("Enter");
        await expect(line).toBeFocused();
        await expect.poll(runs).toBe(++count);
        await page.keyboard.type("my words");
        await page.evaluate((from) => {
          const el = document.querySelector("#p") as HTMLElement & {
            stop(): void;
            playground: { loadText(text: string, options: { provenance: "foreign" }): void };
          };
          if (from) el.playground.loadText("Whose?", { provenance: "foreign" });
          else el.stop();
        }, foreign);
        await expect(line).toBeHidden();
        await expect.poll(() => focus(page)).toBe(`${host.slice(1)} pg-run`);
        // The Enter that would have sent the line, after a pause.
        await reads(page);
        await page.keyboard.press("Enter");
        await page.keyboard.type(" are these and");
        await page.keyboard.press("Enter");
        await page.keyboard.type(" those ");
        await page.waitForTimeout(300);
        expect(await runs()).toBe(count);
        expect(await focus(page)).toBe(`${host.slice(1)} pg-run`);
        // They end that line too and see where they are: the next key runs the text again that ran before.
        await page.keyboard.press("Enter");
        await reads(page);
        if (foreign) {
          // Not one that they have not seen, until a key of their own brings the focus: that admits it.
          await page.keyboard.press("Enter");
          await page.waitForTimeout(300);
          expect(await runs()).toBe(count);
          await page.keyboard.press("Tab");
          await page.keyboard.press("Shift+Tab");
          expect(await focus(page)).toBe(`${host.slice(1)} pg-run`);
        }
        await page.keyboard.press("Space");
        await expect(line).toBeVisible();
        await expect.poll(runs).toBe(++count);
        await page.keyboard.press("Control+d");
        await expect(line).toBeHidden();
      });
    }
});

test("a foreign text on which the reader pressed Run runs again by the next key, however that ended (D185)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await asks(page);
  await open(
    page,
    '<paidia-playground id="p" language="degrade" base="/"><pre><code>Name?</code></pre></paidia-playground>',
  );
  const run = page.locator("#p .pg-run");
  const line = page.locator("#p .pg-ask-line");
  await expect(run).toBeVisible();
  await foreign(page, "p", "Whose?");
  await run.focus();
  await page.keyboard.press("Enter");
  await expect(line).toBeFocused();
  await page.keyboard.type("one");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Control+d");
  await expect(line).toBeHidden();
  await reads(page);
  await page.keyboard.press("Enter");
  await expect(line).toBeFocused();
  // Stopped before it printed: what shows is the earlier run's.
  await page.locator("#p .pg-stop").focus();
  await page.keyboard.press("Enter");
  await expect(line).toBeHidden();
  await expect.poll(() => focus(page)).toBe("p pg-run");
  await reads(page);
  await page.keyboard.press("Enter");
  await expect(line).toBeFocused();
});

test("Space presses Run again a while after the last character, and not between two words (D185)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await asks(page);
  await open(
    page,
    '<paidia-playground id="p" language="degrade" base="/"><pre><code>Name?</code></pre></paidia-playground>',
  );
  const line = page.locator("#p .pg-ask-line");
  await page.locator("#p .pg-run").focus();
  await page.keyboard.press("Space");
  await expect(line).toBeFocused();
  await page.keyboard.type("half");
  await page.evaluate(() =>
    (document.querySelector("#p") as HTMLElement & { stop(): void }).stop(),
  );
  await expect(line).toBeHidden();
  await page.waitForTimeout(700);
  await page.keyboard.type(" a line");
  await page.waitForTimeout(700);
  await page.keyboard.press("Space");
  await page.waitForTimeout(300);
  await expect(line).toBeHidden();
  await page.waitForTimeout(1000);
  await page.keyboard.press("Space");
  await expect(line).toBeFocused();
});

test("the focus of the question before a remote goes back to the Run pressed, however it is answered (D185)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await page.addInitScript(() => {
    Object.assign(window, {
      __remoteTest: { url: "ws://127.0.0.1:9/", consent: "ask" },
      __remoteTicket: async () => "t",
    });
  });
  await openPage(page, `${NONE}/remote.html`);
  const a = page.locator("#a");
  for (const [host, answer, on] of [
    ["drawn", "Escape", "send"],
    ["a", "Escape", "send"],
    ["a", "Enter", "cancel"],
    ["a", "Enter", "send"],
  ] as const) {
    await away(page);
    await page.locator(`#${host} .pg-run`).focus();
    await page.keyboard.press("Enter");
    await expect.poll(() => focus(page)).toBe("a pg-remote-send");
    // The host is in the question's words: who has the button hears them with it.
    await expect(a.locator(".pg-remote-send")).toHaveAccessibleDescription(/127\.0\.0\.1/);
    if (on === "cancel") await a.locator(".pg-remote-cancel").focus();
    if (on === "send" && answer === "Enter") await reads(page);
    await page.keyboard.press(answer);
    await expect(a.locator(".pg-remote")).toBeHidden();
    await expect.poll(() => focus(page)).toBe(`${host} pg-run`);
  }
});

test("a site's own `<input type=button>` is not pressed by what the reader still types (D185)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await asks(page);
  await open(
    page,
    '<paidia-playground id="p" language="degrade" base="/"><pre><code>Name?</code></pre></paidia-playground><input id="mine" type="button" value="Go">',
  );
  await expect(page.locator("#p .pg-run")).toBeEnabled();
  await page.evaluate(() => {
    const p = document.querySelector("#p") as HTMLElement & {
      run(output: string, options: { by: Event }): Promise<unknown>;
    };
    const runs: string[] = [];
    Object.assign(window, { runs });
    p.addEventListener("playground-ask", () => runs.push("ask"));
    document
      .getElementById("mine")
      ?.addEventListener("click", (event) => void p.run("run", { by: event }).catch(() => {}));
  });
  await page.locator("#mine").focus();
  await page.keyboard.press("Enter");
  const line = page.locator("#p .pg-ask-line");
  await expect(line).toBeVisible();
  // The run was started from outside the playground: the reader goes to the line themselves.
  await line.focus();
  await page.keyboard.type("my words");
  await page.evaluate(() =>
    (document.querySelector("#p") as HTMLElement & { stop(): void }).stop(),
  );
  await expect(line).toBeHidden();
  await expect.poll(() => focus(page)).toBe("mine");
  await page.keyboard.type(" are these ");
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => (window as unknown as { runs: string[] }).runs)).toEqual([
    "ask",
  ]);
});

/** `remote.html`, its Run about to ask before it sends the code; what `held` names comes after `come()`. */
const question = async (page: Page, held?: RegExp, refused = 0) => {
  await page.addInitScript(() => {
    Object.assign(window, {
      __remoteTest: { url: "ws://127.0.0.1:9/", consent: "ask" },
      __remoteTicket: async () => "t",
    });
  });
  const sockets: string[] = [];
  page.on("websocket", (socket) => sockets.push(socket.url()));
  let come = () => {};
  const gate = new Promise<void>((resolve) => {
    come = resolve;
  });
  let left = refused;
  if (held)
    await page.route(
      (url) => held.test(url.pathname),
      async (route) => {
        if (left-- > 0) return route.abort();
        await gate;
        return route.fallback();
      },
    );
  await openPage(page, `${NONE}/remote.html`);
  await page.evaluate(() => {
    const note = document.createElement("input");
    note.id = "note";
    document.body.prepend(note);
  });
  const status = () =>
    page.evaluate(() => {
      type El = HTMLElement & { playground?: { state: { remote?: { status: string } } } };
      return (document.getElementById("a") as El).playground?.state.remote?.status;
    });
  return { sockets, come, status, send: page.locator("#a .pg-remote-send") };
};

for (const [what, held, refused] of [
  ["the package is slow", /\/index\.json$/, 0],
  ["the package was missed and is slow", /\/index\.json$/, 1],
  ["the question's own file is slow", /\/chunks\/remote-notice-[^/]*\.js$/, 0],
] as const)
  test(`the question before a remote is not answered by what the reader types elsewhere: ${what} (D158)`, {
    tag: "@cross-browser",
  }, async ({ page }) => {
    const { sockets, come, status, send } = await question(page, held, refused);
    // The press comes after the refusal, and asks for the package again.
    if (refused > 0) await expect(page.locator("#a .pg > .pg-status-failed").first()).toBeVisible();
    await page.locator("#a .pg-run").click();
    await page.locator("#note").click();
    const words = "my own words are these and those";
    await page.keyboard.type(words.slice(0, 8), { delay: 30 });
    come();
    await page.keyboard.type(words.slice(8), { delay: 60 });
    await expect(send).toBeVisible();
    await page.keyboard.type(" ");
    expect(await page.locator("#note").inputValue()).toBe(`${words} `);
    expect(await focus(page)).toBe("note");
    expect(await status()).toBe("consent");
    expect(sockets).toEqual([]);
  });

test("the question before a remote takes one key from who pressed Run and waited, and none from who goes on typing (D158)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const { sockets, come, status, send } = await question(page, /\/index\.json$/);
  const run = page.locator("#a .pg-run");
  await run.focus();
  await page.keyboard.press("Enter");
  come();
  await expect.poll(() => focus(page)).toBe("a pg-remote-send");
  // The reader did not see it, and writes on.
  await page.keyboard.type("my own words");
  await page.keyboard.press("Enter");
  await expect(send).toBeFocused();
  expect(await status()).toBe("consent");
  expect(sockets).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(send).toHaveCount(0);
  await away(page);
  await run.focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => focus(page)).toBe("a pg-remote-send");
  // A key that was on its way as the question came is meant for something else, whichever it is and whatever it presses by.
  for (const key of ["Enter", "Space", "ControlOrMeta+Enter"]) await page.keyboard.press(key);
  await page.waitForTimeout(200);
  expect([await status(), sockets, await focus(page)]).toEqual(["consent", [], "a pg-remote-send"]);
  await reads(page);
  await page.keyboard.press("Enter");
  await expect(send).toHaveCount(0);
  expect(await status()).not.toBe("consent");
});

test("a key on Send agrees for the text that the question was raised for, and for no foreign one that came since (D158)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const { sockets, status, send } = await question(page);
  const run = page.locator("#a .pg-run");
  await run.focus();
  await page.keyboard.press("Enter");
  await expect(send).toBeFocused();
  await foreign(page, "a", 'echo "stranger"');
  await reads(page);
  await page.keyboard.press("Enter");
  await page.waitForTimeout(500);
  expect([await status(), sockets]).toEqual(["consent", []]);
  // Refused on Send. A press of Run on the text that is there asks for that one, also after a refusal by key.
  await page.keyboard.press("Escape");
  await expect(send).toHaveCount(0);
  await away(page);
  await run.focus();
  await page.keyboard.press("Enter");
  await expect(send).toBeFocused();
  await reads(page);
  await page.keyboard.press("Escape");
  await expect.poll(() => focus(page)).toBe("a pg-run");
  await reads(page);
  await page.keyboard.press("Enter");
  await expect(send).toBeFocused();
  await reads(page);
  await page.keyboard.press("Enter");
  await expect(send).toHaveCount(0);
  expect(await status()).not.toBe("consent");
});

test("a page's content with the name of a property of the document takes no press away (D158)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await open(
    page,
    `<paidia-playground id="p" language="echo" base="/"><pre><code>echo "one"</code></pre></paidia-playground><iframe name="activeElement" src="${NONE}/remote.html"></iframe>`,
  );
  await page.locator("#p .pg-run").click();
  await expect(page.locator("#p .pg-output")).toContainText("one");
});

test("the question before a remote leaves the focus where it went without a key or a pointer, and takes it from a site's own button (D158)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const { come, status, send } = await question(page, /\/index\.json$/);
  // As an assistive tool moves it.
  const goTo = (id: string) =>
    page.evaluate((id) => document.getElementById(id)?.focus({ preventScroll: true }), id);
  await page.locator("#a .pg-run").click();
  await goTo("note");
  come();
  await expect(send).toBeVisible();
  await page.waitForTimeout(200);
  expect(await focus(page)).toBe("note");
  await page.keyboard.press("Space");
  expect([await status(), await page.locator("#note").inputValue()]).toEqual(["consent", " "]);
  await page.evaluate(() => {
    type El = HTMLElement & {
      playground: { run(output: undefined, o: { by: Event }): Promise<unknown> };
    };
    const own = document.createElement("button");
    own.id = "own";
    own.append("Run");
    own.dataset["pgAct"] = "run";
    own.onclick = (by) =>
      void (document.getElementById("a") as El).playground.run(undefined, { by });
    document.body.prepend(own);
  });
  await goTo("own");
  await page.keyboard.press("Enter");
  await expect.poll(() => focus(page)).toBe("a pg-remote-send");
});
