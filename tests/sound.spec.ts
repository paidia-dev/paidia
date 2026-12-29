/**
 * A sound (docs/plan.md D258): nothing sounds before the reader's press; what is heard is marked in its words and
 * in the code; the slider, a press on the words and one in the code go there; one sound plays on a page; Stop,
 * an edit and another item end it. A part of the output shows its wave (D269), a second view of the one player. The `links` test package makes one of a document that begins with `play`.
 *
 * A machine without a sound device has none to give Firefox and WebKit: their clock never starts, and the player
 * goes on in silence after three seconds. There the tests hold what is shown; in Chromium, which makes a device up,
 * also that samples come out.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { FULL, openPage, servePage } from "./sites.ts";

test.use({ actionTimeout: 15_000 });

const html = (body: string) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>sound</title><script type="module" src="/element/define.js"></script></head><body><main>${body}</main></body></html>`;

/**
 * What the page heard: the contexts it opened, those that are open, the loudest sample that came out, and as what
 * the page tells Safari that it sounds.
 */
interface Heard {
  opened: number;
  open: number;
  peak: number;
  session: string;
}
const heard = (page: Page) =>
  page.evaluate(() => (window as unknown as { heard(): Heard }).heard());

/** Listens to every context of the page, without a change to what it plays. */
const listen = (page: Page) =>
  page.addInitScript(() => {
    // Not in the frame that holds the worker: there every global is as the sandbox left it.
    if (window !== window.top) return;
    const analysers: AnalyserNode[] = [];
    let peak = 0;
    const own = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (this: AudioBufferSourceNode, ...args) {
      const analyser = new AnalyserNode(this.context, { fftSize: 2048 });
      this.connect(analyser);
      analysers.push(analyser);
      own.apply(this, args as []);
    };
    const session = { type: "auto" };
    Object.defineProperty(navigator, "audioSession", { value: session });
    const contexts: AudioContext[] = [];
    const Own = window.AudioContext;
    window.AudioContext = class extends Own {
      constructor(options?: AudioContextOptions) {
        super(options);
        contexts.push(this);
      }
    };
    const samples = new Float32Array(2048);
    const look = () => {
      for (const analyser of analysers) {
        analyser.getFloatTimeDomainData(samples);
        peak = Math.max(peak, ...samples);
      }
    };
    setInterval(look, 50);
    Object.assign(window, {
      heard: () => ({
        opened: contexts.length,
        open: contexts.filter((context) => context.state !== "closed").length,
        peak,
        session: session.type,
      }),
      suspend: () => contexts.at(-1)?.suspend(),
    });
  });

const slider = (at: Locator) => at.getByRole("slider", { name: "Position" });
const button = (at: Locator, name: "Play" | "Pause") =>
  at.getByRole("button", { name, exact: true });
const place = async (at: Locator) => Number(await slider(at).inputValue());
/** The words said to be heard now. */
const now = (at: Locator) => at.locator(".pg-sound-cue[aria-current=true]");

/**
 * What is marked in `at` from now on, frame by frame, each change once: the words heard, and the code beside them.
 * A test that looked now and then would miss the short ones.
 */
async function follow(at: Locator): Promise<() => Promise<string[]>> {
  const seen = await at.evaluateHandle((host) => {
    const list: string[] = [];
    /** The editor has a shadow root of its own. */
    const deep = (root: ParentNode, selector: string): Element[] => [
      ...root.querySelectorAll(selector),
      ...Array.from(root.querySelectorAll("*"), (e) =>
        e.shadowRoot ? deep(e.shadowRoot, selector) : [],
      ).flat(),
    ];
    const look = () => {
      const texts = (selector: string) =>
        deep(host.shadowRoot ?? host, selector)
          .map((e) => e.textContent)
          .join("");
      const said = `${texts(".pg-sound-cue[aria-current=true]")} | ${texts(".cm-content .pg-linked")}`;
      if (said !== list.at(-1)) list.push(said);
      requestAnimationFrame(look);
    };
    look();
    return list;
  });
  return () => seen.jsonValue();
}

async function run(page: Page, code: string, beside = ""): Promise<Locator> {
  await listen(page);
  const url = `${FULL}/sound.html`;
  await servePage(
    page,
    url,
    html(
      `<paidia-playground id="p" language="links" base="/"><pre><code>${code}</code></pre></paidia-playground>${beside}`,
    ),
  );
  await openPage(page, url);
  const el = page.locator("#p");
  await el.getByRole("button", { name: /^Run/ }).click();
  await expect(button(el, "Play")).toBeVisible();
  return el;
}

/** What the slider of `at` says at each frame from now on. */
async function values(at: Locator): Promise<() => Promise<number[]>> {
  const seen = await slider(at).evaluateHandle((input: HTMLInputElement) => {
    const list: number[] = [];
    const look = () => {
      list.push(input.valueAsNumber);
      requestAnimationFrame(look);
    };
    look();
    return list;
  });
  return () => seen.jsonValue();
}

test("a press plays it, and what is heard is marked in its words and in the code", {
  tag: "@cross-browser",
}, async ({ page, browserName }) => {
  const el = await run(page, "play\nalpha\nbeta\ngamma");
  const linked = el.locator(".cm-content .pg-linked");
  const group = el.getByRole("group", { name: "A tone for each line" });

  await test.step("nothing sounds or is marked before a press, nor for a page's own click", async () => {
    await button(el, "Play").evaluate((b: HTMLElement) => b.click());
    await expect(button(el, "Play")).toBeVisible();
    await expect(now(el)).toHaveCount(0);
    expect(await heard(page)).toEqual({ opened: 0, open: 0, peak: 0, session: "auto" });
    await expect(group.locator(".pg-sound-text")).toHaveText("play alpha beta gamma ");
    await expect(group.locator(".pg-sound-time")).toHaveText("0:00.0 / 0:02.0");
  });

  await test.step("each line is marked in its turn, two at once where two are heard, and at the end none is", async () => {
    const marked = await follow(el);
    await button(el, "Play").click();
    await expect(button(el, "Pause")).toBeFocused();
    // Two seconds, and three before a browser without a sound device goes on in silence.
    await expect(button(el, "Play")).toBeFocused({ timeout: 10_000 });
    await expect(now(el)).toHaveCount(0);
    await expect(linked).toHaveCount(0);
    // The code is marked a moment after the words.
    const both = [" | ", "play | play", "playalpha | playalpha", "beta | beta", "gamma | gamma"];
    expect((await marked()).filter((said) => both.includes(said))).toEqual([...both, " | "]);
    await expect(slider(el)).toHaveAttribute("aria-valuetext", "2 s of 2 s");
    expect((await heard(page)).session).toBe("auto");
    await expect.poll(async () => (await heard(page)).open).toBe(0);
    const { opened, peak } = await heard(page);
    expect(opened).toBe(1);
    if (browserName === "chromium") expect(peak).toBeGreaterThan(0.5);
  });

  await test.step("the slider's keys, the words and the code go to a place, and nothing sounds for it", async () => {
    await slider(el).focus();
    await page.keyboard.press("Home");
    await expect(now(el)).toHaveText("play");
    await page.keyboard.press("PageUp");
    expect(await place(el)).toBeGreaterThan(100);
    // The slider stands at each millisecond, and a key moves it by a step that is heard.
    await page.keyboard.press("End");
    await expect(slider(el)).toHaveAttribute("aria-valuetext", "2 s of 2 s");
    for (const at of [1990, 1980]) {
      await page.keyboard.press("ArrowLeft");
      expect(await place(el)).toBe(at);
    }
    await el.locator(".pg-sound-cue", { hasText: "gamma" }).click();
    expect(await place(el)).toBe(1500);
    await expect(slider(el)).toHaveAttribute("aria-valuetext", "1.5 s of 2 s");
    await expect(linked).toHaveText("gamma");
    // In the code a press goes there, and a selection does not.
    const alpha = el.locator(".cm-line", { hasText: "alpha" });
    const { x, y } = (await alpha.boundingBox()) as { x: number; y: number };
    await page.mouse.move(x + 8, y + 8);
    await page.mouse.down();
    await page.mouse.move(x + 40, y + 8, { steps: 3 });
    await page.mouse.up();
    expect(await place(el)).toBe(1500);
    await alpha.click({ position: { x: 12, y: 8 } });
    await expect(now(el)).toHaveText(["play", "alpha"]);
    expect((await heard(page)).opened).toBe(1);
  });

  await test.step("it goes on from there, and stands where it is paused", async () => {
    await button(el, "Play").click();
    await expect(now(el)).toHaveText(["beta"], { timeout: 10_000 });
    await button(el, "Pause").click();
    const at = await place(el);
    expect(at).toBeGreaterThanOrEqual(1000);
    await page.waitForTimeout(300);
    expect(await place(el)).toBe(at);
    await expect.poll(async () => (await heard(page)).open).toBe(0);
  });

  await test.step("a key held on Play presses it once, and the slider's keys let the sound go on", async () => {
    const { opened } = await heard(page);
    await slider(el).press("Home");
    await button(el, "Play").focus();
    for (let i = 0; i < 4; i++) await page.keyboard.down("Enter");
    await page.keyboard.up("Enter");
    await expect(button(el, "Pause")).toBeFocused();
    expect(await heard(page)).toMatchObject({ opened: opened + 1, session: "playback" });
    await slider(el).focus();
    // Twice to the value of the last change, which Firefox does not call a change.
    for (let i = 0; i < 2; i++) {
      await page.keyboard.press("Home");
      await expect.poll(() => place(el), { timeout: 10_000 }).toBeGreaterThan(100);
    }
    await button(el, "Pause").click();
  });

  await test.step("a press on a word leaves the page where it is", async () => {
    await page.setViewportSize({ width: 600, height: 160 });
    const word = el.locator(".pg-sound-cue", { hasText: "beta" });
    await word.hover();
    const top = await page.evaluate(() => scrollY);
    expect(top).toBeGreaterThan(0);
    await word.click();
    await expect(now(el)).toHaveText("beta");
    expect(await page.evaluate(() => scrollY)).toBe(top);
  });

  await test.step("it has no violations", async () => {
    expect((await new AxeBuilder({ page }).include("#p").analyze()).violations).toEqual([]);
  });

  await test.step("an edit of the code takes the mark away there, and leaves the words theirs", async () => {
    await expect(linked).toHaveCount(1);
    await el.locator(".cm-content").click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type("!");
    await expect(linked).toHaveCount(0);
    await expect(now(el)).toHaveCount(1);
  });
});

test("its wave is a part of the output, and a second view of the one player", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const el = await run(
    page,
    "play\nalpha\nbeta\ngamma",
    '<paidia-output id="w" for="p" output="run.wave"></paidia-output>',
  );
  const w = page.locator("#w");
  const svg = w.locator(".pg-wave");
  const wave = svg.locator(".pg-wave-ahead path");
  await expect(button(w, "Play")).toBeVisible();
  /** Where the line is, in shares of the wave, and how far the wave is coloured. */
  const line = () =>
    svg.evaluate((svg: SVGSVGElement) => {
      const { width } = svg.viewBox.baseVal;
      const at = /^M([\d.]+) 0V2$/.exec(
        svg.querySelector(".pg-wave-playhead")?.getAttribute("d") ?? "",
      )?.[1];
      const coloured = svg.querySelector(".pg-wave-heard")?.getAttribute("width");
      return [Number(at) / width, (Number(coloured) - 1) / width];
    });

  await test.step("it has Play, the wave and the time, by the name of the sound", async () => {
    const group = w.getByRole("group", { name: "A tone for each line" });
    await expect(group).toHaveText("PlayPause0:00.0 / 0:02.0");
    // A tone that is as loud all along fills it.
    const high = await wave.evaluate((p: SVGPathElement) => p.getBBox().height);
    expect(high).toBe(2);
  });

  await test.step("a press on the wave goes there in both, from right to left too", async () => {
    for (const [dir, share] of [
      ["rtl", 0.2],
      ["ltr", 0.8],
    ] as const) {
      await page.evaluate((dir) => document.documentElement.setAttribute("dir", dir), dir);
      await slider(w).press("Home");
      expect(await place(el)).toBe(0);
      const box = await svg.evaluate((svg) => svg.getBoundingClientRect().toJSON() as DOMRect);
      const x = box.x + share * box.width;
      await page.mouse.click(x, box.y + 3);
      expect(Math.abs((await place(w)) - 1600)).toBeLessThanOrEqual(10);
      expect(await place(el)).toBe(await place(w));
      await expect(now(el)).toHaveText("gamma");
      const drawn = await svg
        .locator(".pg-wave-playhead")
        .evaluate((p) => p.getBoundingClientRect().x);
      expect(Math.abs(drawn - x)).toBeLessThan(3);
      const [at, coloured] = await line();
      expect(at).toBeCloseTo((await place(w)) / 2000);
      expect(coloured).toBeCloseTo(at as number);
    }
  });

  await test.step("Play in one plays both, at every place between two steps, and each goes on without the other", async () => {
    await slider(w).press("Home");
    const seen = await values(el);
    await button(w, "Play").click();
    await expect(button(el, "Pause")).toBeVisible();
    await expect.poll(() => place(w), { timeout: 10_000 }).toBeGreaterThan(300);
    expect((await seen()).filter((at) => at % 10 !== 0).length).toBeGreaterThan(5);
    await el.evaluate((p) => p.toggleAttribute("hidden", true));
    const at = await place(w);
    await expect.poll(() => place(w)).toBeGreaterThan(at);
    await expect(button(w, "Pause")).toBeVisible();
    expect(await heard(page)).toMatchObject({ opened: 1, session: "playback" });
    await w.evaluate((w) => w.toggleAttribute("hidden", true));
    await expect.poll(async () => (await heard(page)).open).toBe(0);
    for (const one of [el, w]) await one.evaluate((e) => e.toggleAttribute("hidden", false));
    await expect(button(el, "Play")).toBeVisible();
    expect(await place(el)).toBe(await place(w));
  });

  await test.step("`view` shows it of what the page gives, and of an output without such a part", async () => {
    await page.evaluate(() => {
      const own = document.createElement("paidia-output");
      own.id = "own";
      own.setAttribute("view", "wave");
      document.body.append(own);
      own.items = (document.querySelector("#w") as typeof own).items;
      const run = document.createElement("paidia-output");
      Object.assign(run, { id: "whole", htmlFor: "p", output: "run", view: "wave" });
      document.body.append(run);
    });
    for (const id of ["#own", "#whole"]) {
      const one = page.locator(id);
      await expect(one.locator(".pg-wave")).toBeVisible();
      await slider(w).press("Home");
      await expect.poll(() => place(one)).toBe(0);
      await slider(one).press("End");
      await expect.poll(() => place(w)).toBe(2000);
      await one.evaluate((one) => one.removeAttribute("view"));
      await expect(one.locator(".pg-wave")).toHaveCount(0);
      await expect(one.getByText("gamma")).toBeVisible();
      await one.evaluate((one) => one.remove());
    }
  });

  await test.step("the page says how it looks", async () => {
    const shape = () => wave.getAttribute("d");
    const smooth = await shape();
    await w.evaluate((w: HTMLElement) => {
      const look = { shape: "bars", "bar-width": "0.5rem", "bar-gap": "2px", axis: "block" };
      for (const [name, value] of Object.entries(look))
        w.style.setProperty(`--pg-wave-${name}`, value);
    });
    await expect.poll(shape).not.toBe(smooth);
    const { width } = (await svg.boundingBox()) as { width: number };
    expect((await shape())?.split("z").length).toBe(Math.round(width / 10) + 1);
    await expect(w.locator(".pg-wave-axis text").first()).toHaveText("0:00.0");
    expect((await new AxeBuilder({ page }).include("#w").analyze()).violations).toEqual([]);
  });
});

test("its tracks have a wave each, in rows or as layers, under one line and one slider", {
  tag: "@cross-browser",
}, async ({ page, browserName }) => {
  await run(
    page,
    "play\ntracks",
    '<paidia-output id="w" for="p" output="run.wave"></paidia-output>',
  );
  const w = page.locator("#w");
  const names = w.getByRole("listitem");
  // The second has no name: a row to see, and none to read out.
  await expect(names).toHaveText(["Voice"]);
  await expect(slider(w)).toHaveCount(1);
  // As large as the words of its button.
  await expect(names.first()).toHaveCSS("font-size", "14px");
  await expect(w.locator(".pg-sound-time")).toHaveCSS("font-size", "14px");
  const look = (value: string) =>
    w.evaluate((w: HTMLElement, value) => w.style.setProperty("--pg-wave-tracks", value), value);
  /** The top and the bottom of each wave, the louder first, and of each name's row: tenths of the whole drawing. */
  const drawn = () =>
    w.locator(".pg-wave").evaluate((svg) => {
      const whole = svg.getBoundingClientRect();
      const spans = (list: Iterable<Element>) =>
        Array.from(list, (node) => {
          const { top, bottom } = node.getBoundingClientRect();
          return [top, bottom].map((y) =>
            Math.abs(Math.round((10 * (y - whole.top)) / whole.height)),
          );
        });
      return {
        waves: spans(svg.querySelectorAll(".pg-wave-ahead path")),
        rows: spans((svg.getRootNode() as ShadowRoot).querySelectorAll("li")),
      };
    });
  // The second is 0.4 as loud as the voice at its loudest, and louder than that on the whole.
  const rows = {
    waves: [
      [7, 9],
      [0, 5],
    ],
    rows: [
      [0, 5],
      [5, 10],
    ],
  };
  await expect.poll(drawn).toEqual(rows);
  expect((await new AxeBuilder({ page }).include("#w").analyze()).violations).toEqual([]);

  await look("layers");
  const layers = [
    [3, 7],
    [0, 10],
  ];
  await expect.poll(async () => (await drawn()).waves).toEqual(layers);
  await expect(w.locator("li:visible")).toHaveText(["Voice"]);
  // Where the reader's system has few colours, no layer is told from another.
  if (browserName !== "webkit") {
    await page.emulateMedia({ forcedColors: "active" });
    await expect.poll(drawn).toEqual(rows);
    await page.emulateMedia({ forcedColors: null });
  }

  await look("none");
  await expect.poll(async () => (await drawn()).waves).toEqual([[0, 10]]);
  await expect(names).toHaveCount(0);

  // In a narrow place the wave has its whole width, and the thumb goes half beyond it: no part of it is cut.
  await page.setViewportSize({ width: 390, height: 700 });
  const [item, thumb] = [w.locator(".pg-item-wave"), slider(w)];
  await expect
    .poll(async () => (await thumb.boundingBox())?.x)
    .toBe(((await item.boundingBox())?.x ?? 0) - 8);
  const box = (await thumb.boundingBox()) as {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  for (const x of [box.x + 2, box.x + box.width - 2])
    expect(
      await w.evaluate(
        (w, [x, y]) => w.shadowRoot?.elementFromPoint(x as number, y as number)?.matches("input"),
        [x, box.y + box.height / 2],
      ),
    ).toBe(true);
});

test("Stop ends the sound of a run that goes on", async ({ page }) => {
  const el = await run(page, `play\nprint${"\nlonger".repeat(20)}`);
  await button(el, "Play").click();
  await expect(now(el)).toHaveCount(1);
  await el.getByRole("button", { name: /^Stop/ }).click();
  await expect(button(el, "Play")).toBeVisible();
  await expect.poll(async () => (await heard(page)).open).toBe(0);
  // What it gave until then is the reader's to hear.
  await button(el, "Play").click();
  await expect(button(el, "Pause")).toBeVisible();
});

test("a page's own sounds: one plays at a time, a new item and the element's leaving end it, and what cannot be played is told", {
  tag: "@cross-browser",
}, async ({ page, browserName }) => {
  await listen(page);
  const url = `${FULL}/sounds.html`;
  await servePage(
    page,
    url,
    html(["a", "b"].map((id) => `<paidia-output id="${id}"></paidia-output>`).join("")),
  );
  await openPage(page, url);
  /** Ten seconds of silence, at a rate the page plays or not. */
  const show = (id: string, alt: string, rate = 8000) =>
    page.locator(`#${id}`).evaluate(
      (out, { alt, rate }) => {
        const bytes = new Uint8Array(44 + 80_000).fill(128);
        const view = new DataView(bytes.buffer);
        const name = (at: number, text: string) => bytes.set(new TextEncoder().encode(text), at);
        name(0, "RIFF");
        view.setUint32(4, 36 + 80_000, true);
        name(8, "WAVEfmt ");
        for (const [at, n] of [
          [16, 16],
          [24, rate],
          [28, rate],
          [40, 80_000],
        ] as const)
          view.setUint32(at, n, true);
        for (const [at, n] of [
          [20, 1],
          [22, 1],
          [32, 1],
          [34, 8],
        ] as const)
          view.setUint16(at, n, true);
        name(36, "data");
        const base64 = btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(""));
        const cues = [{ startMs: 0, text: `${alt}, said` }];
        (out as HTMLElement & { items: object[] }).items = [
          { kind: "audio/wav", id: "s", data: { base64, alt, cues } },
        ];
      },
      { alt, rate },
    );
  await show("a", "The first");
  await show("b", "The second");
  const [a, b] = [page.locator("#a"), page.locator("#b")];
  await button(a, "Play").click();
  await expect(button(a, "Pause")).toBeVisible();
  await button(b, "Play").click();
  await expect(button(b, "Pause")).toBeVisible();
  await expect(button(a, "Play")).toBeVisible();
  await expect.poll(async () => (await heard(page)).open).toBe(1);

  await show("b", "The third");
  await expect(button(b, "Play")).toBeVisible();
  await expect(now(b)).toHaveCount(0);
  // Firefox takes its time to close one.
  await expect.poll(async () => (await heard(page)).open).toBe(0);

  // A browser with no room for the samples plays nothing, and may have some at the next press.
  await page.evaluate(() => {
    const Own = window.AudioBuffer;
    Object.assign(window, {
      AudioBuffer: class {
        constructor() {
          window.AudioBuffer = Own;
          throw new RangeError("no room");
        }
      },
    });
  });
  await button(b, "Play").click();
  await expect(button(b, "Play")).toBeVisible();
  expect(await heard(page)).toMatchObject({ open: 0, session: "auto" });

  const stood = await place(a);
  await button(a, "Play").click();
  await expect(button(a, "Pause")).toBeVisible();
  // The other browsers' contexts run only where there is a sound device.
  if (browserName === "chromium") {
    await expect.poll(() => place(a)).toBeGreaterThan(stood);
    await page.evaluate(() => (window as unknown as { suspend(): Promise<void> }).suspend());
    await expect(button(a, "Play")).toBeVisible();
    await button(a, "Play").click();
    await expect(button(a, "Pause")).toBeVisible();
  }
  await a.evaluate((out) => out.toggleAttribute("hidden", true));
  await expect.poll(async () => (await heard(page)).open).toBe(0);
  await a.evaluate((out) => out.toggleAttribute("hidden", false));

  await button(a, "Play").click();
  await expect(button(a, "Pause")).toBeVisible();
  await a.evaluate((out) => out.remove());
  await expect.poll(async () => (await heard(page)).open).toBe(0);

  await show("b", "Too slow", 4000);
  await expect(b.locator(".pg-item-sound")).toHaveText("Too slowToo slow, said");
  await expect(b.getByRole("button")).toHaveCount(0);
});
