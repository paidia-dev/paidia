/**
 * The recipes of the documents, as they stand there, on the server that sends every header: a block is cut
 * from its page, and only what the echo fixture needs is changed (the language, the directory, one line that
 * names a file). `docs/course.md` has a check of its own, `checks.consumer-course`.
 *
 * Of `docs/examples.md` every example has a test here, or a line in `ELSEWHERE` that says why not and which
 * test holds what it does. A test package stands in for the real language: its words replace the program's
 * where a result depends on them, and a word that is no longer in the page fails the test.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { playgroundsPlugin } from "../packages/markdown/markdown-it.ts";
import { wavFile } from "../packages/worker/index.ts";
import markdownIt from "markdown-it";
import { type Block, bundled, EXAMPLES, wholePage } from "./examples.ts";
import { FULL, hasPackage, NONE, openPage, serveFile, servePage, shareLink } from "./sites.ts";

/** The blocks in `language` of the part of `docs/<page>` under `heading`, up to the next heading. */
function blocks(page: string, heading: string, language: string): string[] {
  const text = readFileSync(join(import.meta.dirname, "..", "docs", page), "utf8");
  const [, under = ""] = text.split(`\n${heading}\n`);
  const [part = ""] = under.split(/\n#{2,4} (?=[^\n]*\n\n)/);
  return [...part.matchAll(new RegExp(`^\`\`\`${language}\n(.*?)^\`\`\`$`, "gms"))].map((m) =>
    (m[1] as string)
      .replace(/language="python"/g, 'language="echo" base="/"')
      .replaceAll("/paidia/element/", "/element/"),
  );
}

test("the recipes run as they stand in the documents", async ({ page }) => {
  const [slider, sliderScript] = ["html", "js"].map(
    (language) => blocks("playgrounds.md", "### A slider beside the program", language)[0] ?? "",
  );
  const files = blocks("playgrounds.md", "## Files beside the code", "html")[0] ?? "";
  const [own, ownScript] = ["html", "js"].map(
    (language) => blocks("playgrounds.md", "### A file of the reader's", language)[0] ?? "",
  );
  const [runs = "", edit = ""] = blocks("playgrounds.md", "### Only a Run button", "html");
  const alone = (part: string) => blocks("playgrounds.md", `### Only an ${part}`, "html")[0] ?? "";
  const look = blocks("styling.md", "## Adding a stylesheet", "js")[1] ?? "";
  await serveFile(page, `${FULL}/slider.js`, "text/javascript", sliderScript as string);
  await serveFile(page, `${FULL}/pick.js`, "text/javascript", ownScript as string);
  await serveFile(page, `${FULL}/look.js`, "text/javascript", look);
  await servePage(
    page,
    `${FULL}/recipes.html`,
    [
      '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>recipes</title>',
      '<link rel="stylesheet" href="/element/static.css">',
      '<script type="module" src="/element/define.js"></script>',
      '<script type="module" src="/look.js"></script></head><body><main>',
      slider,
      // The one line in the example's language that uses the file, in echo's words.
      files.replace("from shapes import area", "include shapes.py"),
      own?.replace('text = open("data.txt").read()', "include data.txt"),
      edit,
      `<div id="runs">${runs}</div><div id="edits">${alone("editor")}</div><div id="shows">${alone("output")}</div>`,
      "</main></body></html>",
    ].join("\n"),
  );
  await openPage(page, `${FULL}/recipes.html`);

  await test.step("a slider beside the program", async () => {
    await page.locator("#n").fill("7");
    await expect(page.locator("#sum")).toContainText("n = 7");
    // Two steps at once: the first run is ended, and the last one's text stands.
    await page.evaluate(() => {
      const slider = document.querySelector("#n") as HTMLInputElement;
      for (const value of ["8", "9"]) {
        slider.value = value;
        slider.dispatchEvent(new Event("input", { bubbles: true }));
      }
    });
    await expect(page.locator("#sum")).toContainText("n = 9");
  });

  await test.step("a file beside the code", async () => {
    const shapes = page.locator("#shapes");
    await expect(shapes.getByRole("group").getByText("shapes.py")).toBeVisible();
    await shapes.getByRole("button", { name: "Run" }).click();
    await expect(shapes.locator(".pg-output")).toContainText("[file shapes.py:");
    await expect(shapes.locator(".pg-output")).not.toContainText("no file");
  });

  await test.step("a file that the reader picks", async () => {
    const words = page.locator("#words");
    await words.getByRole("button", { name: "Run" }).click();
    await expect(words.locator(".pg-output")).toContainText("[file data.txt: 13]");
    const text = "from the reader's disk";
    await page
      .getByLabel("Your text")
      .setInputFiles({ name: "mine.csv", mimeType: "text/csv", buffer: Buffer.from(text) });
    // Above the code, folded, once it is the playground's.
    await words.getByRole("group").getByText("data.txt").click();
    await expect(words.getByText(text)).toBeVisible();
    await words.getByRole("button", { name: "Run" }).click();
    await expect(words.locator(".pg-output")).toContainText(`[file data.txt: ${text.length}]`);
  });

  await test.step("a button that brings the editor", async () => {
    await expect(page.locator("#example .cm-content")).toHaveCount(0);
    await page.locator("paidia-control").getByRole("button", { name: "Edit" }).click();
    await expect(page.locator("#example .cm-content")).toHaveAttribute("contenteditable", "true");
  });

  await test.step("only a Run button, only an editor, only an output (D228)", async () => {
    const [run, editor, output] = ["#runs", "#edits", "#shows"].map((id) => page.locator(id)) as [
      Locator,
      Locator,
      Locator,
    ];
    await expect(run.getByRole("button")).toHaveText([/^Run/]);
    await run.getByRole("button").click();
    await expect(run.locator(".pg-output")).toContainText("print(6 * 7)");
    await expect(run.locator(".cm-editor")).toHaveCount(0);

    await expect(editor.locator(".cm-content")).toContainText("print(6 * 7)");
    await expect(editor.locator(".cm-content")).toHaveAttribute("contenteditable", "true");
    await expect(editor.locator("button, .pg-toolbar, .pg-output")).toHaveCount(0);

    await output.getByRole("button", { name: "Run" }).click();
    await expect(output.locator("paidia-output")).toContainText("print(6 * 7)");
    await expect(output.locator("paidia-playground")).toBeHidden();
  });

  await test.step("a stylesheet for the inside", async () => {
    await expect(page.locator('#shapes .pg-tab[aria-selected="true"]')).toHaveCSS(
      "color",
      "rgb(255, 99, 71)",
    );
  });
});

/** The examples that no test here runs, each with the reason and the test of what it does. */
const ELSEWHERE: Readonly<Record<string, string>> = {
  "A program that asks its reader":
    "no test package waits for a line in this directory: tests/input.spec.ts",
  "On somebody else's page":
    "its address is a second site with the framed embed: tests/embed-frame.spec.ts",
  "From a CDN, with no build": "its hashes are a release's: tests/embed.spec.ts",
  "One file for a disk":
    "`paidia pack` writes it, and it opens from a disk: tests/embed-pack.spec.ts",
};

/** The examples that run in three browsers, each with what a browser decides in it and no other test holds. */
const BY_BROWSER: Readonly<Record<string, string>> = {
  "Slides for a lecture": "whether Page Down stops at the next slide",
  "An editor inside an app":
    "whether what a framework copies from a template becomes an element (WebKit alone leaves it out)",
  "Programs kept on your server":
    "what a reload puts back (Firefox restores a form), and the requests to a site's own store",
};

/** What each generator of the example's table writes for a fence of `echo`. */
const GENERATED: Readonly<Record<string, string>> = {
  MkDocs: '<pre><code class="language-echo">plain</code></pre>',
  "Material for MkDocs":
    '<div class="language-echo highlight"><pre><span></span><code>plain</code></pre></div>',
  mdBook: '<pre><code class="language-echo hljs">plain</code></pre>',
  Hugo: '<div class="highlight"><pre><code class="language-echo" data-lang="echo">plain</code></pre></div>',
  Jekyll:
    '<div class="language-echo highlighter-rouge"><div class="highlight"><pre class="highlight"><code>plain</code></pre></div></div>',
  Sphinx:
    '<div class="highlight-echo notranslate"><div class="highlight"><pre><span></span>plain</pre></div></div>',
};

const TYPES: Readonly<Record<string, string>> = {
  js: "text/javascript",
  css: "text/css",
  py: "text/plain",
};

const blockOf = (name: string, file: string): Block => {
  const block = EXAMPLES.get(name)?.find((b) => b.file === file);
  if (!block) throw new Error(`docs/examples.md: ${name}: no ${file}`);
  return block;
};

interface Stand {
  /** The test package in place of a language, `echo` where none is named. */
  as?: Readonly<Record<string, string>>;
  /** Words of the example and what stands for them; each must be there. */
  words?: readonly (readonly [string, string])[];
  /** Scripts for a bundler, already bundled. */
  scripts?: Readonly<Record<string, string>>;
}

/** Serves the tests' directory, which is at the top of `origin`, at `at` too, where the document has it. */
async function mount(page: Page, origin: string, at = "/paidia/") {
  await page.route(`${origin}${at}**`, async (route) => {
    const url = route.request().url().replace(at, "/");
    await route.fulfill({ response: await route.fetch({ url }) });
  });
}

/** Opens the page that a reader of the document would have, with test packages for the languages. */
async function openExample(page: Page, name: string, { as = {}, words = [], scripts }: Stand = {}) {
  const found = new Set<string>();
  const stand = (text: string) => {
    let out = text.replace(
      /language="([\w-]+)"/g,
      (_, id: string) => `language="${as[id] ?? "echo"}"`,
    );
    for (const [from, to] of words) {
      if (out.includes(from)) found.add(from);
      out = out.replaceAll(from, () => to);
    }
    return out;
  };
  const blocks = EXAMPLES.get(name) ?? [];
  for (const { file, code } of blocks) {
    const type = TYPES[file?.split(".")[1] ?? ""];
    if (file && type)
      await serveFile(page, `${FULL}/${file}`, type, scripts?.[file] ?? stand(code));
  }
  const html = blocks.filter((b) => b.language === "html").map((b) => b.code);
  let whole = stand(wholePage(html.join("\n")));
  // The bundle brings the elements, as the example says.
  if (scripts) whole = whole.replace(/^.*element\/define\.js.*\n/m, "");
  expect(
    words.map(([from]) => from).filter((from) => !found.has(from)),
    "words that the example no longer has",
  ).toEqual([]);
  await mount(page, FULL);
  await servePage(page, `${FULL}/example.html`, whole);
  await openPage(page, `${FULL}/example.html`);
}

const run = (part: Page | Locator) => part.getByRole("button", { name: /^Run/ }).click();
const output = (part: Page | Locator) => part.locator(".pg-output");

/**
 * Puts `text` in place of all the code, with a reader's keys. Playwright's `fill` leaves the code as it is in WebKit, whose
 * selection takes no range in a shadow root.
 */
async function rewrite(part: Page | Locator, text: string) {
  const code = part.locator(".cm-content");
  await code.press("ControlOrMeta+a");
  await code.page().keyboard.insertText(text);
}

/** The web page that an output draws, in the frame of the frame. */
const drawnPage = (part: Page | Locator) =>
  part.locator("iframe.pg-render-frame").contentFrame().locator("iframe").contentFrame();

/** Runs the one playground of the page and waits for `text` in its output. */
async function runs(part: Page | Locator, text: string | RegExp) {
  await run(part);
  await expect(output(part)).toContainText(text);
}

/** What the page's own script gets when it starts the playground: the error's code, or `ran`. */
const startedByPage = (page: Page) =>
  page.evaluate(() => {
    const element = document.querySelector("paidia-playground") as HTMLElement & {
      run(output: string): Promise<unknown>;
    };
    return element.run("run").then(
      () => "ran",
      (error: { code?: string }) => error.code,
    );
  });

/** The examples of `docs/examples.md`, by their headings. */
const HERE: Readonly<Record<string, (page: Page, name: string) => Promise<void>>> = {
  "A program in an article": async (page, name) => {
    await openExample(page, name);
    await runs(page, "caffeine = 95");
  },

  "Only the result, with a slider": async (page, name) => {
    await openExample(page, name);
    await expect(page.locator("paidia-playground")).toBeHidden();
    const result = page.locator("paidia-output");
    await page.getByLabel("Years").fill("20");
    await expect(result).toContainText("years = 20");
    await page.getByLabel("Years").fill("21");
    await expect(result).toContainText("years = 21");
  },

  "Before and after": async (page, name) => {
    await openExample(page, name);
    const [before, after, patch] = [0, 1, 2].map((n) =>
      page.locator("paidia-playground").nth(n),
    ) as [Locator, Locator, Locator];
    await expect(before.locator(".pg-line-del")).toHaveCount(2);
    await expect(after.locator(".pg-line-ins")).toHaveCount(2);
    const [left, right] = [await before.boundingBox(), await after.boundingBox()];
    expect(left?.y).toBe(right?.y);
    expect(right?.x).toBeGreaterThan(left?.x ?? Number.POSITIVE_INFINITY);
    await runs(before, "range(len(words))");
    await runs(patch, "enumerate(words, start=1)");
    await expect(output(patch)).not.toContainText("range(len(words))");
  },

  "A program that draws a chart": async (page, name) => {
    await openExample(page, name, { words: [["hist(", "image waiting\nhist("]] });
    await run(page);
    await expect(output(page).getByRole("img", { name: "waiting" })).toBeVisible();
  },

  "A picture that moves": async (page, name) => {
    await openExample(page, name, { as: { html: "page" } });
    const planet = drawnPage(page).locator(".planet");
    const moves = () => planet.evaluate((el) => el.getAnimations().length);
    // Drawn with no press.
    await expect(planet).toBeVisible();
    expect(await moves()).toBe(1);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect.poll(moves).toBe(0);
  },

  "Code that somebody else wrote": async (page, name) => {
    // In front, a block of a language that the site lacks, and more than one word after the marks.
    const marks = "\\`".repeat(3);
    const before = `${marks}c++\nint n;\n${marks}\n\nThe same in Python.\n\n`;
    await openExample(page, name, {
      words: [
        ["const answer = `", `const answer = \`${before}`],
        ["python\ntext", 'python title="a"\ntext'],
        ["python", "echo"],
      ],
    });
    await expect(page.locator("#answer > *")).toHaveCount(5);
    await expect(page.locator("#answer > pre")).toHaveText("int n;");
    await expect(page.locator("#answer > paidia-playground")).toHaveCount(1);
    await expect(page.locator("#answer > p").last()).toHaveText(
      "Each word is a key, and its number the value.",
    );
    // The page's own script starts none of it.
    expect(await startedByPage(page)).toBe("foreign-code");
    await runs(page, "for word in text.split():");
  },

  "An exercise that checks itself": async (page, name) => {
    // The test package's tests are lines that the program must hold.
    const [first, second, third] = [
      "assert leap(2024) and not leap(2023)",
      "assert not leap(1900)",
      "assert leap(2000)",
    ] as const;
    await openExample(page, name, {
      words: [
        [`def test_every_fourth_year():\n    ${first}`, "def leap(year):"],
        [`\ndef test_not_a_new_century():\n    ${second}`, "year % 100 != 0"],
        [`\ndef test_but_every_fourth_century():\n    ${third}`, "year % 400 == 0"],
      ],
    });
    const exercise = page.locator("#leap");
    const check = exercise.getByRole("button", { name: /^Check/ });
    await check.click();
    await expect(output(exercise)).toContainText("Tests passed: 1 of 3.");
    await exercise.getByRole("button", { name: /^Hint/ }).click();
    await expect(exercise).toContainText("What does your function say for 1900?");
    await expect(exercise).not.toContainText("join two questions");
    await exercise.getByRole("button", { name: /^Hint/ }).click();
    await expect(exercise).toContainText("join two questions");
    await exercise.getByRole("button", { name: "Solution" }).click();
    await expect(exercise).toContainText("(year % 100 != 0 or year % 400 == 0)");
    await rewrite(exercise, "def leap(year):\n# year % 100 != 0 year % 400 == 0");
    await check.click();
    await expect(output(exercise)).toContainText("3 of 3");
  },

  "A gap in a given program": async (page, name) => {
    await openExample(page, name);
    const code = page.locator(".cm-content");
    await expect(code).toContainText("class Main {");
    await expect(code).toContainText("return result;");
    await code.getByText("Look at each number").click();
    await page.keyboard.press("End");
    await page.keyboard.type(" MINE");
    await code.getByText("class Main {").click();
    await page.keyboard.type("NOT HERE");
    await expect(code).toContainText("MINE");
    await expect(code).not.toContainText("NOT HERE");
    await runs(page, /int result = numbers\[0\];.*MINE.*\[after: \d+\]/s);
  },

  "A notebook": async (page, name) => {
    await openExample(page, name, {
      as: { python: "notebook" },
      words: [
        ["max(week, key=week.get)", "def week"],
        ["mean = sum(week.values()) / len(week)\nmean", "use week\ndef mean"],
        ["[day for day, degrees in week.items() if degrees > mean]", "use week\nuse mean"],
      ],
    });
    // The last cell runs those it needs first, in the same memory.
    await run(page.locator("#warm"));
    await expect(output(page.locator("#warm"))).toContainText(/week: defined\s*mean: defined/);
    await expect(output(page.locator("#week"))).toContainText("session weather: run 1");
  },

  "Slides for a lecture": async (page, name) => {
    await openExample(page, name);
    const slide = page.locator("section").nth(1);
    const top = async () => Math.round((await slide.boundingBox())?.y ?? -1);
    const height = page.viewportSize()?.height ?? 0;
    expect(await top()).toBeGreaterThanOrEqual(height);
    await page.keyboard.press("PageDown");
    await expect.poll(top).toBe(0);
    await expect(slide.locator(".cm-content")).toHaveCSS("font-size", "25.6px");
    await runs(slide, "ways(steps - 1)");
  },

  "A worksheet to print": async (page, name) => {
    await openExample(page, name);
    const first = page.locator("li").first();
    await runs(first, "sorted(numbers)");
    await expect(first.locator(".lines")).toBeHidden();
    await page.emulateMedia({ media: "print" });
    await expect(first.locator(".lines")).toBeVisible();
    await expect(first.getByRole("button")).toHaveCount(0);
    await expect(output(first)).toBeHidden();
    await expect(first.locator("paidia-playground")).toContainText(
      "print(sorted(numbers), numbers)",
    );
    await expect(first.getByRole("tablist")).toHaveCount(0);
  },

  "The steps of a run": async (page, name) => {
    test.skip(!hasPackage("lambda-template"), "the template is not in the e2e directory");
    const [block] = EXAMPLES.get(name) ?? [];
    const code = /<code>(.*)<\/code>/s.exec(block?.code ?? "")?.[1] ?? "";
    await openExample(page, name, {
      as: { riscv: "lambda-template" },
      words: [[code, "two = \\f. \\x. f (f x);\ntwo two"]],
    });
    await run(page);
    await page.getByRole("tab", { name: "Reduction" }).click();
    const place = page.locator(".pg-trace-place");
    await expect(place).toContainText("Step 1 of 7");
    await page.getByRole("button", { name: "Next" }).click();
    await expect(place).toContainText("Step 2 of 7");
    await expect(page.locator(".cm-content .pg-linked")).toHaveText("two two");
    await page.getByRole("button", { name: "Back" }).click();
    await expect(place).toContainText("Step 1 of 7");
  },

  "A recording with its words": async (page, name) => {
    // Three seconds of silence.
    const wav = wavFile(new Float32Array(24_000), 8000);
    await page.route("**/good-morning.wav", (route) =>
      route.fulfill({ contentType: "audio/wav", body: Buffer.from(wav) }),
    );
    await openExample(page, name);
    const greeting = page.getByRole("group", { name: "A woman says good morning in Spanish." });
    const now = greeting.locator("[aria-current=true]");
    await greeting.getByRole("button", { name: "Play" }).click();
    await expect(now).toHaveText("señor.");
    await expect(greeting.getByRole("button", { name: "Play" })).toBeVisible();
    await greeting.getByText("días").click();
    await expect(now).toHaveText("días,");
  },

  "A page that remembers, and one that does not": async (page, name) => {
    await openExample(page, name);
    const code = (id: string) => page.locator(`#${id} .cm-content`);
    for (const id of ["scratch", "project"]) {
      await code(id).click();
      await page.keyboard.type("# mine ");
      await expect(code(id)).toContainText("# mine");
    }
    await expect
      .poll(() => page.evaluate(() => JSON.stringify({ ...localStorage })))
      .toContain("# mine");
    await page.reload();
    await expect(code("project")).toContainText("# mine");
    await expect(code("scratch")).toHaveText("print(17 * 23)");
  },

  "Homework that is handed in": async (page, name) => {
    await openExample(page, name);
    await page.getByLabel("Your name").fill("Ada");
    await rewrite(page, "print(2)");
    await expect
      .poll(() =>
        page.evaluate(() => [...new FormData(document.querySelector("form") as HTMLFormElement)]),
      )
      .toEqual([
        ["student", "Ada"],
        ["program", "print(2)"],
      ]);
  },

  // Astro's configuration is that of docs/course.md, which `checks.consumer-course` builds.
  "The fences of a documentation site": async (page, name) => {
    const blocks = EXAMPLES.get(name) ?? [];
    const tags = blocks.find((b) => b.language === "html")?.code ?? "";
    const fence = blocks.find((b) => b.language === "md")?.code ?? "";
    // The plugin as the example gives it to the parser, with the directory of the tests.
    const { code } = blockOf(name, "site.js");
    const [, options = ""] = /playgroundsPlugin, (\{.*\})\)/.exec(code) ?? [];
    expect(options).toBe('{ dir: "public/paidia", base: "/paidia/" }');
    const md = markdownIt().use(playgroundsPlugin, {
      dir: process.env["E2E_DIR"] ?? ".cache/e2e",
      base: "/paidia/",
    });
    const written = md.render(fence.replace("python", "echo"));
    const body = `<div id="plain"><pre><code class="language-echo">plain</code></pre></div><div id="fence">${written.replace(/<(script|link)[^>]*>(<\/script>)?/g, "")}</div>`;
    const head = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>t</title>${tags}</head>`;
    await mount(page, FULL);
    await servePage(page, `${FULL}/fences.html`, `${head}<body>${body}</body></html>`);
    await openPage(page, `${FULL}/fences.html`);
    await runs(page.locator("#plain"), "plain");
    const made = page.locator("#fence");
    await expect(made).toContainText("Area");
    await expect(made.locator(".cm-line.pg-line-mark")).toContainText("print(3.14159 * r ** 2)");
    await runs(made, "r = 2");
    // Each row of the table, on the block that its generator writes (docs/generators.md, "Docs generators").
    const document = readFileSync(join(import.meta.dirname, "..", "docs", "examples.md"), "utf8");
    const [, table = ""] = document.split("| Generator | Where the two tags go | The selector |\n");
    const rows = [
      ...(table.split("\n\n")[0] as string).matchAll(/^\| (\w[^|]*) \|[^|]*\| (.*) \|$/gm),
    ];
    expect(rows.map(([, generator]) => generator)).toEqual(Object.keys(GENERATED));
    for (const [, generator = "", cell = ""] of rows) {
      const selector = cell === "as above" ? undefined : cell.replaceAll("`", "");
      const own = selector
        ? tags.replace(/data-upgrade="[^"]*"/, `data-upgrade="${selector}"`)
        : tags;
      const url = `${FULL}/generated-${Object.keys(GENERATED).indexOf(generator)}.html`;
      await servePage(
        page,
        url,
        `${head.replace(tags, own)}<body>${GENERATED[generator]}</body></html>`,
      );
      await openPage(page, url);
      await expect(page.locator("paidia-playground"), generator).toHaveCount(1);
      await runs(page, "plain");
    }
  },

  "Your library in every example": async (page, name) => {
    await openExample(page, name, { words: [["from shapes import *", "include shapes.py"]] });
    for (const [n, code] of ["print(area(2, 3))", "print(outline(2, 3))"].entries()) {
      const example = page.locator(".shapes").nth(n);
      await expect(example.getByText("shapes.py", { exact: true })).toBeVisible();
      await runs(example, /\[file shapes\.py: \d{3}\]/);
      await expect(output(example)).toContainText(code);
      await expect(output(example)).not.toContainText("no file");
    }
  },

  "The same in several languages": async (page, name) => {
    await openExample(page, name, {
      as: { javascript: "notebook", ruby: "page" },
    });
    const shown = page.locator("paidia-playground").filter({ visible: true });
    await expect(shown).toHaveCount(1);
    await expect(shown).toContainText("print(len(set(words)))");
    await page.getByRole("tab", { name: "Notebook" }).click();
    await expect(shown).toHaveCount(1);
    await expect(shown).toContainText("console.log(new Set(words).size);");
    await runs(shown, "session none: run 1");
  },

  "A page to try things and share them": async (page, name) => {
    await openExample(page, name);
    await expect(page.getByRole("button", { name: "Share" })).toBeEnabled();
    await page.getByRole("button", { name: "Expand" }).click();
    const height = page.viewportSize()?.height ?? 0;
    await expect
      .poll(async () => (await page.locator("#try .pg-editor").boundingBox())?.height)
      .toBeGreaterThan(height / 2);
    // Somebody else opens the link, and not on the page that is open: their program, not started.
    await openPage(page, "about:blank");
    await openPage(page, `${FULL}/example.html#${shareLink("try", "from a link")}`);
    await expect(page.locator(".cm-content")).toHaveText("from a link");
    await expect(output(page)).not.toContainText("from a link");
    await runs(page, "from a link");
  },

  // What the build writes is held by packages/build/precompute.test.ts and `checks.generators`.
  "Results that are there without a script": async (page, name) => {
    await openExample(page, name);
    await runs(page, "for n in range(1, 6):");
  },

  "A proof, step by step": async (page, name) => {
    await openExample(page, name, {
      as: { rocq: "steps" },
      words: [["intros n.", "intro n."]],
    });
    const step = page.getByRole("button", { name: "Step", exact: true });
    for (let sentence = 0; sentence < 3; sentence++) await step.click();
    await expect(output(page)).toContainText("n : nat");
    await page.getByRole("button", { name: "Step back" }).click();
    await expect(output(page)).not.toContainText("n : nat");
  },

  "What a compiler makes of a program": async (page, name) => {
    await openExample(page, name, { words: [["llvm-ir", "lines"]] });
    const made = page.locator("paidia-output");
    await expect(page.getByRole("button", { name: /^Run/ })).toHaveCount(0);
    await expect(made).not.toContainText("int average");
    await page.locator(".cm-content").click();
    await expect(made).toContainText("int average(int a, int b) {");
    await page.keyboard.type("// typed ");
    await expect(made).toContainText("// typed");
    const [code, side] = [await page.locator("#average").boundingBox(), await made.boundingBox()];
    expect(code?.y).toBe(side?.y);
  },

  "A small language of your own": async (page, name) => {
    test.skip(!hasPackage("lambda-template"), "the template is not in the e2e directory");
    await openExample(page, name, { as: { "lambda-template": "lambda-template" } });
    await runs(page, "λy. y");
  },

  "A demo of a language from a paper": async (page, name) => {
    test.skip(!hasPackage("lambda-template"), "the template is not in the e2e directory");
    await openExample(page, name, { as: { "lambda-template": "lambda-template" } });
    await page.locator(".cm-content").click();
    const core = page.locator("paidia-output");
    await expect(core).toContainText("λ 0");
    await runs(page.locator("paidia-playground"), "λ");
    await page.getByRole("tab", { name: "Reduction" }).click();
    await expect(page.locator(".pg-trace-place")).toContainText("Step 1 of");
    await page.getByRole("button", { name: /^Examples/ }).click();
    await page.getByRole("menuitem", { name: "Two times three" }).click();
    await expect(page.locator(".cm-content")).not.toContainText("two id");
  },

  "Questions to a database": async (page, name) => {
    await openExample(page, name);
    await expect(page.locator(".cm-content")).not.toContainText("CREATE TABLE");
    await runs(page, /CREATE TABLE book.*FROM book/s);
  },

  "A query and the program that reads it": async (page, name) => {
    await openExample(page, name, {
      words: [
        ['with open("books.csv") as file:', "include books.csv"],
        // The output that is a table, and that a `!` ends with an error.
        ['data-output="run"', 'data-output="lines"'],
      ],
    });
    const [books, ages] = [page.locator("#books"), page.locator("#ages")];
    await expect(ages.locator(".pg-uses")).toContainText("Uses: books");
    // One press runs both.
    await run(ages);
    const file = output(ages).getByText(/\[file books\.csv: \d+\]/);
    await expect(file).toBeVisible();
    await books.getByRole("tab", { name: "Lines" }).click();
    await expect(output(books).getByRole("cell", { name: "WHERE year > 1815;" })).toBeVisible();
    const before = await file.textContent();
    await books.locator(".cm-content").getByText("WHERE").click();
    await page.keyboard.press("End");
    await page.keyboard.type(" -- the later ones");
    await expect(output(ages)).toContainText("This output may be out of date.");
    // A query that fails gives no file: the reader is told which program to turn to.
    await page.keyboard.press("Enter");
    await page.keyboard.type("!");
    await run(ages);
    await expect(ages).toContainText(
      "This program needs the result of another one on this page. Run that one first.",
    );
    await books.locator(".cm-content").focus();
    await page.keyboard.press("Backspace");
    await run(ages);
    await expect(file).not.toHaveText(before ?? "");
    await expect(ages).not.toContainText("Run that one first.");
  },

  "The reader's own file": async (page, name) => {
    await openExample(page, name, {
      words: [['with open("data.csv") as file:', "include data.csv"]],
    });
    await runs(page, "[file data.csv: 83]");
    await expect(output(page)).not.toContainText("no file");
    await page.getByLabel("Your own table (CSV)").setInputFiles({
      name: "mine.csv",
      mimeType: "text/csv",
      buffer: Buffer.from("name,age\nAda,36\n"),
    });
    await expect(page.getByText("Lagos")).toHaveCount(0);
    await runs(page, "[file data.csv: 16]");
  },

  "A web page beside its source": async (page, name) => {
    await openExample(page, name, { as: { html: "page" } });
    const drawn = drawnPage(page.locator("paidia-output"));
    await expect(drawn.getByRole("heading", { name: "Kiwi" })).toBeVisible();
    await expect(drawn.locator(".card")).toHaveCSS("border-top-width", "1px");
    await expect(page.locator(".pg-note-file")).toContainText("card.css");
    await page.locator(".cm-content").getByText("bird").click();
    await page.keyboard.press("Home");
    await page.keyboard.type("Typed ");
    // A run draws in a new frame, and Playwright gives up on a locator that looks in one as it goes.
    const last = await page.locator("iframe.pg-render-frame").elementHandle();
    await run(page);
    await page.waitForFunction((frame) => !frame?.isConnected, last);
    await expect(drawn.locator("body")).toContainText("Typed");
    const [code, side] = [
      await page.locator("#card").boundingBox(),
      await page.locator("paidia-output").boundingBox(),
    ];
    expect(code?.y).toBe(side?.y);
  },

  "A page and its stylesheet": async (page, name) => {
    await openExample(page, name, { as: { html: "page" } });
    const card = drawnPage(page.locator("paidia-output")).locator(".card");
    await expect(card).toHaveCSS("border-top-width", "1px");
    await page.locator("#style .cm-content").getByText("border: 1px solid").click();
    await page.keyboard.press("End");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.type(" red; border-width: 5px");
    // A file that the reader opened above the page's code follows the other editor, and stays open.
    const file = page.locator("#page .pg-note-file");
    await file.locator("summary").click();
    await page.locator("#style .cm-content").press("End");
    await page.keyboard.type(" ");
    await expect(file).toHaveAttribute("open");
    await expect(file).toContainText("border-width: 5px");
    const last = await page.locator("iframe.pg-render-frame").elementHandle();
    await run(page.locator("#page"));
    await page.waitForFunction((frame) => !frame?.isConnected, last);
    await expect(card).toHaveCSS("border-top-width", "5px");
  },

  "An editor inside an app": async (page, name) => {
    await mount(page, FULL);
    for (const file of ["App.jsx", "App.vue", "App.svelte"])
      await test.step(file, async () => {
        const { code } = blockOf(name, file);
        expect(code).toContain('language="python"');
        const script = await bundled(file, code.replace('language="python"', 'language="echo"'));
        const kind = file.split(".")[1];
        await serveFile(page, `${FULL}/app-${kind}.js`, "text/javascript", script);
        await servePage(
          page,
          `${FULL}/app-${kind}.html`,
          `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>app</title></head><body><div id="app"></div><script type="module" src="/app-${kind}.js"></script></body></html>`,
        );
        await openPage(page, `${FULL}/app-${kind}.html`);
        await expect(page.getByText("12 characters.")).toBeVisible();
        await run(page);
        await expect(page.locator("#app output")).toContainText("print(6 * 7)");
        await rewrite(page, "typed");
        await expect(page.getByText("5 characters.")).toBeVisible();
        if (kind !== "jsx") return;
        await page.getByRole("button", { name: "Another program" }).click();
        await expect(page.locator(".cm-content")).toHaveText("print('Hello')");
      });
  },

  "A button of your own": async (page, name) => {
    await openExample(page, name);
    await expect(page.locator(".cm-content")).toBeVisible();
    await expect(page.getByRole("button")).toHaveText(["Run the poem", "Start over"]);
    await page.getByRole("button", { name: "Run the poem" }).click();
    await expect(output(page)).toContainText("Roses are red");
    await rewrite(page, "mine");
    await expect(page.locator(".cm-content")).toHaveText("mine");
    await page.getByRole("button", { name: "Start over" }).click();
    await expect(page.locator(".cm-content")).toHaveText('print("Roses are red")');
  },

  "Programs kept on your server": async (page, name) => {
    // A server as the example's table says.
    let kept: { body: string; version: number } | undefined;
    let refusals = 0;
    const server = (one: Page, arrives: (method: string) => Promise<void>) =>
      one.route(`${FULL}/api/programs/lesson-3`, async (route) => {
        const request = route.request();
        await arrives(request.method());
        const etag = () => ({ etag: `"${kept?.version}"` });
        if (request.method() === "PUT") {
          const { "if-match": match, "if-none-match": none } = request.headers();
          if ((none === "*" && kept) || (match && match !== etag().etag)) {
            refusals++;
            return route.fulfill({ status: 412 });
          }
          kept = { body: request.postData() ?? "", version: (kept?.version ?? 0) + 1 };
          const json = { key: "lesson-3", updated: Date.now(), version: String(kept.version) };
          return route.fulfill({ json, headers: etag() });
        }
        if (kept === undefined) return route.fulfill({ status: 404 });
        const program = JSON.parse(kept.body);
        const provenance = program.provenance === "foreign" ? "foreign" : "reader";
        return route.fulfill({ json: { ...program, provenance }, headers: etag() });
      });
    const { code } = blockOf(name, "keep.js");
    const scripts = { "keep.js": await bundled("keep.js", code) };
    const editor = page.locator(".cm-content");
    const computer = await page.context().browser()?.newContext();
    const other = (await computer?.newPage()) as Page;
    // The save of the other computer is on its way until this one's is done.
    let sent = false;
    let done = false;
    await server(page, async () => {});
    await server(other, async (method) => {
      if (method !== "PUT") return;
      sent = true;
      await expect.poll(() => done).toBe(true);
    });
    for (const one of [page, other]) {
      await openExample(one, name, { scripts });
      await expect(one.locator(".cm-content")).toHaveText('print("Lesson 3")');
    }
    await rewrite(other, "later");
    await expect.poll(() => sent).toBe(true);
    await rewrite(page, "mine");
    await expect.poll(() => kept?.body).toContain("mine");
    // The other page had found no program: its first save does not write over this one.
    done = true;
    await expect.poll(() => refusals).toBe(1);
    await expect(other.getByRole("button", { name: "Keep this one" })).toBeVisible();
    expect(kept?.body).toContain("mine");
    await computer?.close();

    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await expect(editor).toHaveText("mine");

    // A stranger's program stays one, also once the reader has changed it.
    const files = [{ name: "main", text: "a stranger's" }];
    const body = JSON.stringify({ language: "echo", files, provenance: "foreign" });
    kept = { body, version: 100 };
    await page.reload();
    await expect(editor).toHaveText("a stranger's");
    await rewrite(page, "a stranger's, changed");
    await expect.poll(() => kept?.body).toContain("changed");
    await page.reload();
    await expect(editor).toHaveText("a stranger's, changed");
    expect(await startedByPage(page)).toBe("foreign-code");
  },

  "Two people in one program": async (page, name) => {
    // In place of the server, the browser's channel between two pages.
    const provider = `import * as Y from "yjs";
      export class WebsocketProvider {
        synced = false;
        constructor(url, room, doc) {
          const channel = new BroadcastChannel(room);
          doc.on("update", (update, origin) => origin === channel || channel.postMessage(update));
          channel.onmessage = ({ data }) =>
            data === "hello" ? channel.postMessage(Y.encodeStateAsUpdate(doc)) : Y.applyUpdate(doc, data, channel);
          channel.postMessage("hello");
        }
        once(name, then) { setTimeout(() => { this.synced = true; then(true); }, 200); }
      }`;
    const { code } = blockOf(name, "pair.js");
    const scripts = { "pair.js": await bundled("pair.js", code, { "y-websocket": provider }) };
    const other = await page.context().newPage();
    const text = 'print("Hello from both of us")';
    for (const one of [page, other]) {
      await openExample(one, name, { scripts });
      await expect(one.locator(".cm-content")).toHaveText(text);
    }
    await other.locator(".cm-content").click();
    await other.keyboard.press("End");
    // Once both are bound, what one types is in both.
    await expect(async () => {
      await other.keyboard.type("!");
      await expect(page.locator(".cm-content")).toContainText("!", { timeout: 500 });
    }).toPass();
    await runs(page, "Hello from both of us");
    await expect(output(other)).toContainText("Hello from both of us");
    await other.close();
  },

  "A look of your own": async (page, name) => {
    for (const [colorScheme, first, then] of [
      ["light", "rgb(11, 110, 79)", "rgb(111, 214, 176)"],
      ["dark", "rgb(111, 214, 176)", "rgb(11, 110, 79)"],
    ] as const) {
      await page.emulateMedia({ colorScheme });
      await openExample(page, name);
      const button = page.getByRole("button", { name: /^Run/ });
      await expect(button).toHaveCSS("background-color", first);
      for (const colour of [then, first]) {
        await page.getByRole("button", { name: "Light or dark" }).click();
        await expect(button).toHaveCSS("background-color", colour);
      }
    }
  },

  "On GitHub Pages": async (page, name) => {
    // A host that sends no header, the site below the top of its domain.
    const site = `${NONE}/project`;
    await mount(page, NONE, "/project/paidia/");
    const code = EXAMPLES.get(name)?.[0]?.code.replace('"python"', '"echo"') ?? "";
    await serveFile(page, `${site}/index.html`, "text/html", code);
    await openPage(page, `${site}/index.html`);
    await runs(page, "Hello from GitHub Pages");
  },

  "A heavy language, only on a press": async (page, name) => {
    const asked: string[] = [];
    page.on("request", (request) => asked.push(new URL(request.url()).pathname));
    const engine = () => asked.filter((path) => /^\/paidia\/(blobs|frame)\//.test(path));
    await openExample(page, name);
    const button = page.getByRole("button", { name: /^Run/ });
    await expect(button).toContainText(/\(\d.*B\)/);
    await rewrite(page, "typed");
    await page.waitForLoadState("networkidle");
    expect(engine()).toEqual([]);
    await runs(page, "typed");
    expect(engine()).not.toEqual([]);
  },

  // The run itself, on a remote: tests/remote.spec.ts.
  "A language on your server": async (page, name) => {
    await openExample(page, name, { as: { lean: "remote-only" } });
    await expect(page.getByRole("button", { name: /^Run/ })).toContainText(
      "Run on run.example.org",
    );
  },

  "A page in Japanese": async (page, name) => {
    await openExample(page, name);
    await page.getByRole("button", { name: /^実行/ }).click();
    await expect(output(page)).toContainText("こんにちは");
  },
};

test.describe("docs/examples.md", () => {
  test("every example is here, or says which test holds it", () => {
    expect([...Object.keys(HERE), ...Object.keys(ELSEWHERE)].sort()).toEqual(
      [...EXAMPLES.keys()].sort(),
    );
  });

  for (const [name, step] of Object.entries(HERE))
    test(name, { tag: name in BY_BROWSER ? "@cross-browser" : [] }, async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(String(error)));
      await step(page, name);
      expect(errors).toEqual([]);
      // A file that the page still loads as the test ends is no failure.
      await page.unrouteAll({ behavior: "ignoreErrors" });
    });
});
