/**
 * Input up front, copy and download (docs/plan.md D91): the fields an output asks for sit
 * below the code and their values reach the run of `echo-input`, the echo fixture with its input declared; Copy and Download act on the
 * reader's press (the browser's own input) and Download is not there for a package from
 * outside the site's sources. Copy of an output copies its text, and a press that copied says
 * "Copied" for 2 s, in the button and once in the live region, moving nothing; a site's control
 * says its own the same way (D143). One page, one scenario, with a step for each behaviour. A
 * program that asks for a line while it runs gets it below the output (D97); in a package with
 * more than one output, the line names the output that asks (D147). A `<template data-stdin>` is
 * the input field's text until the reader types there, and without `inputs` the stdin each run
 * sends, live (D152). A `<template data-args>` says what an option begins with (D264).
 */
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { type Download, expect, type Locator, type Page, test } from "@playwright/test";
import { assemble } from "../packages/build/assemble.ts";
import { assembleSite } from "../packages/build/site.ts";
import { buildFrames } from "../packages/frame/build.ts";
import { startTestServer, type TestServer } from "../packages/testing/serve.ts";
import { FULL, openPage, serveFile, servePage } from "./sites.ts";

const PAGE = [
  "<!doctype html>",
  '<html lang="en"><head><meta charset="utf-8"><title>input</title>',
  '<link rel="stylesheet" href="/element/static.css">',
  '<script type="module" src="/input-site.js"></script>',
  '<script type="module" src="/element/define.js"></script></head>',
  "<body><main>",
  '<paidia-playground id="p" language="echo" base="/" title="My demo" argv="--page" inputs toolbar="run copy download"><pre><code>hello</code></pre></paidia-playground>',
  '<button id="cmd" type="button" commandfor="p" command="--copy">Copy by command</button>',
  '<button id="dl" type="button" commandfor="p" command="--download">Download by command</button>',
  '<paidia-control id="co" for="p" name="copy" output="run"></paidia-control>',
  '<paidia-control id="sv" for="p" name="acme.copied"></paidia-control>',
  '<div lang="en-XA"><paidia-playground id="xa" language="echo" base="/" toolbar="run copy"><pre><code>xa</code></pre></paidia-playground></div>',
  '<paidia-playground id="beside" language="echo" base="/" notes toolbar="download"><pre><code>uses more</code></pre><template data-file="lib//more.echo">more</template><template data-file="README.txt">the page\'s</template></paidia-playground>',
  '<paidia-playground id="alien" language="echo" base="/chat/paidia/" toolbar="run copy download"><pre><code>alien</code></pre></paidia-playground>',
  '<paidia-playground id="only" language="echo" base="/" inputs="stdin"><pre><code>only</code></pre><template data-stdin>from the page</template></paidia-playground>',
  '<paidia-playground id="piped" language="echo" base="/"><pre><code>piped</code></pre><template data-stdin>|one</template></paidia-playground>',
  "</main></body></html>",
].join("\n");

/**
 * A site's control with a view of its own (D124) whose trusted press says "Copied" (D143), defined
 * before the elements are.
 */
const SITE = `import { defineControl } from "/element/controls.js";
defineControl({
  name: "acme.copied",
  says: ["copied"],
  state: (s, t) => ({ label: t(s.acknowledged ?? "copy") }),
  press: (pg, event) => (event?.isTrusted ? { said: "copied" } : undefined),
  view(host, control, context) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "acme-copied";
    button.addEventListener("click", (event) => void control.press(event));
    host.append(button);
    const draw = () => { button.textContent = control.state(context.translator()).label; };
    draw();
    return { update: draw, destroy: () => button.remove() };
  },
});
`;

/** The same language without `inputs`, over a program in the store that carries input. */
const OFF = [
  "<!doctype html>",
  '<html lang="en"><head><meta charset="utf-8"><title>input off</title>',
  '<link rel="stylesheet" href="/element/static.css">',
  '<script type="module" src="/element/define.js"></script></head>',
  "<body><main>",
  '<paidia-playground id="off" language="echo" base="/" argv="--page" storage="local" storage-key="input-off" toolbar="run"><pre><code>hello</code></pre></paidia-playground>',
  "</main></body></html>",
].join("\n");

/** The files of a store-only ZIP, by the names its directory lists. */
async function unzipped(download: Download): Promise<Record<string, string>> {
  const bytes = await readFile(await download.path());
  const files: Record<string, string> = {};
  for (let at = bytes.readUInt32LE(bytes.length - 6); bytes.readUInt32LE(at) === 0x02014b50; ) {
    const length = bytes.readUInt16LE(at + 28);
    const name = bytes.toString("utf8", at + 46, at + 46 + length);
    const start = bytes.readUInt32LE(at + 42) + 30 + length;
    files[name] = bytes.toString("latin1", start, start + bytes.readUInt32LE(at + 24));
    at += 46 + length;
  }
  return files;
}

test("stdin, argv and options reach the run; copy and download act on a press, and a foreign package has no download", {
  tag: "@cross-browser",
}, async ({ page, context, browserName }) => {
  await servePage(page, `${FULL}/input-test.html`, PAGE);
  await servePage(page, `${FULL}/input-off.html`, OFF);
  await serveFile(page, `${FULL}/input-site.js`, "text/javascript", SITE);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  if (browserName === "chromium")
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await test.step("without `inputs` no field is drawn, no chunk of them or of input during a run loads (D97), and a run sends no stored input", async () => {
    const requested: string[] = [];
    page.on("request", (request) => requested.push(request.url()));
    await page.addInitScript(() => {
      if (location.pathname !== "/input-off.html") return;
      localStorage.setItem(
        "paidia:input-off",
        JSON.stringify({
          language: "echo",
          files: [{ name: "main", text: "stored" }],
          input: { run: { stdin: "|SECRET", options: { mode: "upper" } } },
        }),
      );
    });
    await openPage(page, `${FULL}/input-off.html`);
    const off = page.locator("#off");
    // The stored program is foreign: a press admits it only once it is there to see (D115).
    await expect(off.locator(".cm-content")).toContainText("stored");
    await off.locator(".pg-run").click();
    await expect(off.locator(".pg-output")).toContainText("stored--page");
    await expect(off.locator(".pg-output")).not.toContainText(/SECRET|STORED/);
    await expect(off.locator(".pg-input, [part=stdin], [part=argv]")).toHaveCount(0);
    expect(
      requested.filter((url) => /\/chunks\/input(-fields|-live|-line)?-[\w-]+\.js/.test(url)),
    ).toEqual([]);
  });

  // The code's box, every frame from when it is there to when the fields are: it never moves (D106).
  await page.addInitScript(() => {
    const seen: string[] = [];
    (window as unknown as { codeBoxes: string[] }).codeBoxes = seen;
    const frame = () => {
      const root = document.querySelector("#p")?.shadowRoot;
      const code = root?.querySelector(".pg-editor, .pg-static");
      // Until the fields and the editor are both there: the fields may be in the first render.
      const settled = !!root?.querySelector(".pg-input") && !!root.querySelector(".pg-editor");
      if (code) {
        const { top, left, width, height } = code.getBoundingClientRect();
        const box = [top, left, width, height].join();
        if (seen[seen.length - 1] !== box) seen.push(box);
      }
      if (!settled) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
  await openPage(page, `${FULL}/input-test.html`);
  const own = page.locator("#p");
  await expect(own.locator(".pg-toolbar")).toBeVisible();
  // Copy of an output that has no text yet cannot be pressed (D143).
  await expect(page.locator("#co button")).toBeDisabled();

  await test.step("the fields are below the code, argv starts as the page's text", async () => {
    const fields = own.locator(".pg-input");
    await expect(fields).toBeVisible();
    await expect(own.getByRole("group", { name: "Input", exact: true })).toHaveCount(1);
    await expect(fields.getByLabel("Arguments")).toHaveValue("--page");
    const boxes = await page.evaluate(
      () => (window as unknown as { codeBoxes: string[] }).codeBoxes,
    );
    expect(boxes.length).toBeGreaterThan(0);
    expect(new Set(boxes.map((b) => b.split(",").slice(0, 2).join())).size).toBe(1);
    const code = await own.locator(".pg-editor").boundingBox();
    const below = await fields.boundingBox();
    expect((below?.y ?? 0) >= (code?.y ?? 0) + (code?.height ?? 0) - 1).toBe(true);
  });

  await test.step("no accessibility violation in the fields and the controls (WCAG 2.2 A and AA)", async () => {
    const { violations } = await new AxeBuilder({ page })
      .include("#p")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(" ")}`)).toEqual([]);
  });

  await test.step("stdin, argv and the chosen option reach the worker", async () => {
    const fields = own.locator(".pg-input");
    await fields.getByLabel("Input").fill("|IN");
    await fields.getByLabel("Arguments").fill("'two words' three");
    await fields.getByLabel("Upper case").check();
    await own.locator(".pg-run").click();
    await expect(own.locator(".pg-output")).toContainText("HELLO|INtwo words three");
  });

  // The clipboard permission is Chromium's to grant, and only there does the test read it.
  const clipboard = () => page.evaluate(() => navigator.clipboard.readText());
  const live = own.locator('.pg-sr[role="status"]');
  /** The label a button shows: the first of the texts its label stacks (D143). */
  const shown = (button: Locator) => button.locator(".pg-says > span").first();
  const boxesOf = (nodes: Locator) => () =>
    nodes.evaluateAll((all) => all.map((n) => n.getBoundingClientRect().toJSON()));
  await test.step("Copy puts the code on the clipboard, says Copied for 2 s and moves nothing", async () => {
    const copy = own.locator("[part~=copy]");
    const boxes = boxesOf(own.locator("[part~=run], [part~=copy], [part~=download], .pg-language"));
    const before = await boxes();
    if (browserName === "chromium") {
      await page.evaluate(() => navigator.clipboard.writeText("old"));
      // A script's click is no press: nothing is copied and nothing said.
      await copy.dispatchEvent("click");
      await expect(shown(copy)).toHaveText("Copy");
      expect(await clipboard()).toBe("old");
    }
    await copy.click();
    await expect(shown(copy)).toHaveText("Copied");
    await expect(live).toHaveText("Copied");
    expect(await boxes()).toEqual(before);
    if (browserName === "chromium") expect(await clipboard()).toBe("hello");
    await expect(shown(copy)).toHaveText("Copy", { timeout: 4000 });
    // When it ends, the region empties: the status it held before is not said again.
    await expect(live).toHaveText("");
    expect(await boxes()).toEqual(before);
    if (browserName !== "chromium") return;
    await page.evaluate(() => navigator.clipboard.writeText("old"));
    await page.locator("#cmd").click();
    await expect.poll(clipboard).toBe("hello");
  });

  await test.step("a script's click() on a commandfor button copies and downloads nothing, and says nothing; a real click copies", async () => {
    const cmd = page.locator("#cmd");
    const downloads: string[] = [];
    const downloaded = (download: { suggestedFilename(): string }) =>
      downloads.push(download.suggestedFilename());
    page.on("download", downloaded);
    const copy = own.locator("[part~=copy]");
    await expect(live).toHaveText("", { timeout: 4000 });
    await expect(shown(copy)).toHaveText("Copy");
    if (browserName === "chromium") await page.evaluate(() => navigator.clipboard.writeText("old"));
    // The browser sends a trusted `command` for it; its click is the script's (D143).
    await cmd.evaluate(async (button: HTMLButtonElement) => {
      button.click();
      await new Promise((done) => setTimeout(done, 500));
    });
    // Download needs no gesture of the browser's: only the reader's rule keeps it from a script.
    await page.locator("#dl").evaluate(async (button: HTMLButtonElement) => {
      button.click();
      await new Promise((done) => setTimeout(done, 1000));
    });
    page.off("download", downloaded);
    expect(downloads).toEqual([]);
    await expect(live).toHaveText("");
    await expect(shown(copy)).toHaveText("Copy");
    if (browserName === "chromium") expect(await clipboard()).toBe("old");
    const commands = await cmd.evaluate((button) => "command" in button);
    if (!commands) return;
    await cmd.click();
    await expect(live).toHaveText("Copied");
    if (browserName === "chromium") await expect.poll(clipboard).toBe("hello");
  });

  await test.step("Copy of an output copies its text, and a site's control says Copied the same way", async () => {
    const co = page.locator("#co button");
    await expect(shown(co)).toHaveText("Copy output");
    await expect(co).toBeEnabled();
    const width = boxesOf(co);
    const before = await width();
    await co.click();
    await expect(shown(co)).toHaveText("Copied");
    expect(await width()).toEqual(before);
    await expect(live).toHaveText("Copied");
    if (browserName === "chromium") expect(await clipboard()).toContain("HELLO|INtwo words three");
    await expect(shown(co)).toHaveText("Copy output", { timeout: 4000 });
    expect(await width()).toEqual(before);
    await expect(live).toHaveText("");
    const sv = page.locator("#sv .acme-copied");
    await expect(sv).toHaveText("Copy");
    await sv.click();
    await expect(sv).toHaveText("Copied");
    await expect(live).toHaveText("Copied");
    await expect(sv).toHaveText("Copy", { timeout: 4000 });
    await expect(live).toHaveText("");
    expect(errors).toEqual([]);
  });

  await test.step("under the pseudo-locale en-XA, 40 % longer, Copied moves nothing either", async () => {
    const xa = page.locator("#xa");
    const copy = xa.locator("[part~=copy]");
    const boxes = boxesOf(xa.locator("[part~=run], [part~=copy], .pg-language"));
    const resting = await shown(copy).textContent();
    const before = await boxes();
    await copy.click();
    await expect(shown(copy)).not.toHaveText(resting ?? "");
    expect(await boxes()).toEqual(before);
    await expect(shown(copy)).toHaveText(resting ?? "", { timeout: 4000 });
    expect(await boxes()).toEqual(before);
  });

  await test.step("Download saves a ZIP named after the title, with the code and the project's files", async () => {
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      own.getByRole("button", { name: "Download", exact: true }).click(),
    ]);
    expect(download.suggestedFilename()).toBe("My-demo.zip");
    const path = await download.path();
    const bytes = (await import("node:fs/promises")).readFile(path);
    const text = Buffer.from(await bytes).toString("latin1");
    expect(text.startsWith("PK")).toBe(true);
    expect(text).toContain("hello");
    expect(text).toContain("README.txt");
  });

  await test.step("the files the page put beside the code are in it, in place of the package's of the same name (D194)", async () => {
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.locator("#beside").getByRole("button", { name: "Download", exact: true }).click(),
    ]);
    expect(download.suggestedFilename()).toBe("echo.zip");
    expect(await unzipped(download)).toEqual({
      "echo.echo": "uses more",
      "lib/more.echo": "more",
      "README.txt": "the page's",
    });
  });

  await test.step("`inputs` with a list shows only those kinds; a `stdin` template is the input's text", async () => {
    const only = page.locator("#only");
    await expect(only.getByRole("textbox", { name: "Input" })).toHaveValue("from the page");
    await expect(only.getByLabel("Arguments")).toHaveCount(0);
    await expect(only.locator("[part=option]")).toHaveCount(0);
  });

  await test.step("`argv` and `inputs` change the playground that is there: its output and what the reader typed stay (D220)", async () => {
    const only = page.locator("#only");
    const input = only.getByRole("textbox", { name: "Input" });
    await input.fill("|typed");
    await only.locator(".pg-run").click();
    await expect(only.locator(".pg-output")).toContainText("only|typed");
    type El = HTMLElement & { argv: string; inputs: boolean | string; playground: unknown };
    // The reader is in the field while the page changes what it asks for: the field stays theirs.
    await input.evaluate((field: HTMLTextAreaElement) => {
      field.focus();
      field.setSelectionRange(field.value.length, field.value.length);
    });
    const same = await only.evaluate((el) => {
      const it = el as El;
      const was = it.playground;
      Object.assign(it, { argv: "--two", inputs: "stdin argv" });
      return [it.playground === was, it.getAttribute("argv"), it.inputs];
    });
    expect(same).toEqual([true, "--two", "stdin argv"]);
    await expect(only.getByLabel("Arguments")).toHaveValue("--two");
    await page.keyboard.type("!");
    await expect(input).toHaveValue("|typed!");
    await expect(only.locator(".pg-output")).toContainText("only|typed");
    await only.locator(".pg-run").click();
    await expect(only.locator(".pg-output")).toContainText("only|typed!--two");
    // `true` is the attribute alone, every field, and `false` none; what is read can be written back.
    const read = (value: boolean | string) =>
      only.evaluate((el, value) => {
        const it = el as El;
        it.inputs = value;
        const was = it.inputs;
        it.inputs = was;
        return [it.inputs, it.getAttribute("inputs")];
      }, value);
    expect(await read(true)).toEqual([true, ""]);
    await expect(only.locator("[part=option]")).toHaveCount(1);
    await expect(input).toHaveValue("|typed!");
    // Without the fields the page's own values are sent.
    await only.evaluate((el) => el.setAttribute("argv", "--three"));
    expect(await read(false)).toEqual([false, null]);
    await expect(only.locator(".pg-input")).toHaveCount(0);
    await only.locator(".pg-run").click();
    await expect(only.locator(".pg-output")).toContainText("onlyfrom the page--three");
  });

  await test.step("a change that makes a new playground leaves what the reader typed and chose in the fields (D91)", async () => {
    const only = page.locator("#only");
    await only.evaluate((el) => el.setAttribute("inputs", ""));
    await only.getByLabel("Arguments").fill("--mine");
    await only.getByRole("radio", { name: "Upper case" }).check();
    const same = await only.evaluate((el) => {
      const it = el as HTMLElement & { playground: unknown };
      const was = it.playground;
      it.setAttribute("scope", "another");
      return it.playground === was;
    });
    expect(same).toBe(false);
    await expect(only.getByRole("textbox", { name: "Input" })).toHaveValue("|typed!");
    await expect(only.getByLabel("Arguments")).toHaveValue("--mine");
    await expect(only.getByRole("radio", { name: "Upper case" })).toBeChecked();
    await only.locator(".pg-run").click();
    await expect(only.locator(".pg-output")).toContainText("ONLY|typed!--mine");
  });

  await test.step("without `inputs` a `stdin` template is what each run sends, and a new one is sent next", async () => {
    const piped = page.locator("#piped");
    await piped.locator(".pg-run").click();
    await expect(piped.locator(".pg-output")).toContainText("piped|one");
    await piped.evaluate((host) => {
      const next = document.createElement("template");
      next.dataset["stdin"] = "";
      next.innerHTML = "|two";
      host.querySelector(":scope > template[data-stdin]")?.replaceWith(next);
    });
    await piped.locator(".pg-run").click();
    await expect(piped.locator(".pg-output")).toContainText("piped|two");
    // A template edited in place is the same as one replaced.
    await piped.evaluate((host) => {
      const template = host.querySelector<HTMLTemplateElement>(":scope > template[data-stdin]");
      if (template) template.innerHTML = "|three";
    });
    await piped.locator(".pg-run").click();
    await expect(piped.locator(".pg-output")).toContainText("piped|three");
  });

  await test.step("an `args` template names the option's value that a run is sent and its field begins with; the console says what fits nothing", async () => {
    const piped = page.locator("#piped");
    const said: string[] = [];
    page.on("console", (message) => said.push(message.text()));
    await piped.evaluate((host) => {
      const template = document.createElement("template");
      template.dataset["args"] = "";
      template.innerHTML = '{ "run": { "mode": "upper" }, "lines": 1, "gone": {} }';
      host.append(template);
    });
    await piped.locator(".pg-run").click();
    await expect(piped.locator(".pg-output")).toContainText("PIPED|three");
    await piped.evaluate((host) => host.setAttribute("inputs", "options"));
    await expect(piped.getByRole("radio", { name: "Upper case" })).toBeChecked();
    await piped.getByRole("radio", { name: "As is" }).check();
    await piped.locator(".pg-run").click();
    await expect(piped.locator(".pg-output")).toContainText("piped|three");
    expect(said).toEqual([
      '<paidia-playground id="piped"> args="{\\"gone\\":{}}": the package "echo" has no output "gone"',
    ]);
  });

  await test.step("a package from outside the site's sources has Copy and no Download", async () => {
    const alien = page.locator("#alien");
    await expect(alien.getByRole("button", { name: "Copy", exact: true })).toBeVisible();
    await expect(alien.getByRole("button", { name: "Download", exact: true })).toHaveCount(0);
  });
});

/** Files a program hands the reader (D194), from the site's package and from a stranger's. */
const FILES = [
  "<!doctype html>",
  '<html lang="en"><head><meta charset="utf-8"><title>files from a program</title>',
  '<link rel="stylesheet" href="/element/static.css">',
  '<script type="module" src="/element/define.js"></script></head>',
  "<body><main>",
  '<paidia-playground id="own" language="echo" base="/" title="My demo"><pre><code>file out/page.html\nimage dot</code></pre></paidia-playground>',
  '<paidia-control id="all" for="own" name="download" output="run"></paidia-control>',
  '<paidia-output for="own" output="lines"></paidia-output>',
  '<paidia-control id="lines" for="own" name="download" output="lines"></paidia-control>',
  '<paidia-playground id="alien" language="echo" base="/chat/paidia/"><pre><code>file ann\u202etxt.exe</code></pre></paidia-playground>',
  "</main></body></html>",
].join("\n");

test("a program's file is a name, a size and a button; the reader's press alone saves it, as bytes, and a stranger's is called one (D194)", {
  tag: "@cross-browser",
}, async ({ page, context }) => {
  // What the page gives the browser, and under which type.
  await page.addInitScript(() => {
    const types: string[] = [];
    (window as unknown as { types: string[] }).types = types;
    const { createObjectURL } = URL;
    URL.createObjectURL = (blob: Blob) => {
      types.push(blob.type);
      return createObjectURL.call(URL, blob);
    };
  });
  const types = () =>
    page.evaluate(() => (window as unknown as { types: string[] }).types.splice(0));
  const press = async (button: Locator) =>
    (await Promise.all([page.waitForEvent("download"), button.click()]))[0];
  await servePage(page, `${FULL}/program-files.html`, FILES);
  await openPage(page, `${FULL}/program-files.html`);
  const own = page.locator("#own");
  const all = page.locator("#all button");
  // Nothing to save yet.
  await expect(all).toBeDisabled();
  await own.locator(".pg-run").click();
  const file = own.locator("[part=item-file]");
  await expect(file).toHaveText("page.html13 BDownload");
  const button = file.getByRole("button", { name: "Download page.html" });
  // The picture beside it is drawn from bytes as well, once its view has come.
  await expect(own.getByRole("img", { name: "dot" })).toBeVisible();
  await types();

  // Neither a script's click nor a made event is the reader's: nothing is made of the file.
  const saved: string[] = [];
  const note = (download: Download) => saved.push(download.suggestedFilename());
  page.on("download", note);
  await button.evaluate(async (b: HTMLButtonElement) => {
    b.click();
    b.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
    await new Promise((done) => setTimeout(done, 500));
  });
  expect(await types()).toEqual([]);
  expect(saved).toEqual([]);
  page.off("download", note);

  // The reader's is: a file of HTML is saved and not shown, and leaves the page as bytes.
  const download = await press(button);
  expect(download.suggestedFilename()).toBe("page.html");
  expect(await readFile(await download.path(), "utf8")).toBe("made by echo\n");
  expect(await types()).toEqual(["application/octet-stream"]);
  expect(context.pages()).toHaveLength(1);
  expect(page.url()).toBe(`${FULL}/program-files.html`);

  // The control for an output saves what it holds: one thing as it is, several in one archive.
  await expect(all).toBeEnabled();
  const both = await press(all);
  expect(both.suggestedFilename()).toBe("My-demo-run.zip");
  const inside = await unzipped(both);
  expect(Object.keys(inside)).toEqual(["page.html", "My-demo-run.png"]);
  expect(inside["page.html"]).toBe("made by echo\n");
  expect(inside["My-demo-run.png"]?.slice(1, 4)).toBe("PNG");
  const table = await press(page.locator("#lines button"));
  expect(table.suggestedFilename()).toBe("My-demo-lines.csv");
  expect(await readFile(await table.path(), "utf8")).toBe(
    "line\r\nfile out/page.html\r\nimage dot\r\n",
  );
  expect(new Set(await types())).toEqual(new Set(["application/octet-stream"]));

  // A stranger's: the name reads as it is, and a sentence says whose file it is.
  const alien = page.locator("#alien");
  await alien.locator(".pg-run").click();
  await expect(alien.locator("[part=item-file]")).toContainText(
    /^anntxt\.exe13 BDownloadA program from outside this site made this file\.$/,
  );
  expect((await press(alien.getByRole("button", { name: /^Download/ }))).suggestedFilename()).toBe(
    "anntxt.exe",
  );
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(" ")}`)).toEqual([]);
});

/**
 * A running program asks the reader for a line (D97), over the degrade package's first variant:
 * a worker that asks until the end of input. The page gives this browser the probe it needs (JSPI
 * belongs to the runtime; the protocol is what is tested), so every browser runs the first
 * variant. One playground draws the line and keeps its code and fields in the store; the other has
 * a page that answers for it.
 */
const LIVE = [
  "<!doctype html>",
  '<html lang="en"><head><meta charset="utf-8"><title>live input</title>',
  '<link rel="stylesheet" href="/element/static.css">',
  '<script type="module" src="/element/define.js"></script></head>',
  "<body><main>",
  '<paidia-playground id="p" language="degrade" base="/" scope="line" inputs storage="local" share><pre><code>Name?</code></pre></paidia-playground>',
  '<paidia-playground id="mine" language="degrade" base="/" scope="mine"><pre><code>Page?</code></pre></paidia-playground>',
  '<label>Elsewhere <input id="elsewhere"></label>',
  "</main></body></html>",
].join("\n");

test("a program that asks gets the reader's lines and the end of input; Stop ends the wait; the line takes the focus only for the reader's own run, is never kept, and a page may answer for it", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await servePage(page, `${FULL}/live-input.html`, LIVE);
  await page.addInitScript(() => {
    if (typeof (WebAssembly as unknown as { Suspending?: unknown }).Suspending !== "function")
      Object.defineProperty(WebAssembly, "Suspending", { value: () => {}, configurable: true });
  });
  await openPage(page, `${FULL}/live-input.html`);
  const own = page.locator("#p");
  const ask = own.locator(".pg-ask");
  const field = ask.getByLabel("Name?");
  const asking = (id: string) =>
    page.evaluate(
      (sel) => (document.querySelector(sel) as Element).matches(":state(asking)"),
      `#${id}`,
    );
  await expect(own.locator(".cm-editor")).toBeVisible();
  const code = await own.locator(".pg-editor").boundingBox();
  // The package has one output: the prompt alone labels the field.
  const prompt = ask.locator(".pg-ask-label");
  await expect(ask).toHaveCount(0);

  await test.step("the reader's Run opens the line below the output, with the prompt and the focus; Enter sends it", async () => {
    // The empty field says that the program will ask (D177).
    await expect(own.locator("[part=stdin]")).toHaveAttribute(
      "placeholder",
      "Left empty, the program asks while it runs",
    );
    await own.locator(".pg-run").click();
    await expect(ask).toBeVisible();
    await expect(prompt).toHaveText("Name?");
    await expect(field).toBeFocused();
    await expect(field).toHaveAttribute("autocomplete", "off");
    expect(await asking("p")).toBe(true);
    // Under the output, and the code did not move (D106).
    const line = await ask.boundingBox();
    const output = await own.locator(".pg-output").boundingBox();
    expect((line?.y ?? 0) >= (output?.y ?? 0) + (output?.height ?? 0) - 1).toBe(true);
    expect(await own.locator(".pg-editor").boundingBox()).toEqual(code);
    const { violations } = await new AxeBuilder({ page })
      .include("#p")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(" ")}`)).toEqual([]);
    await page.keyboard.type("secret-7d1f");
    await page.keyboard.press("Enter");
    await expect(own.locator(".pg-output")).toContainText("heard: secret-7d1f");
    // The program asks again: an empty line, focused again.
    await expect(field).toHaveValue("");
    await expect(field).toBeFocused();
  });

  /** How far the end of the output is below the lower edge of its pane, in px. */
  const below = () =>
    own.locator(".pg-output").evaluate((e) => e.scrollHeight - e.clientHeight - e.scrollTop);

  await test.step("in a pane that scrolls, the end of what the program put out last, words or a picture, is in view above the line (D224)", async () => {
    await own.evaluate((e: HTMLElement) => e.style.setProperty("--pg-output-max-height", "2em"));
    for (const answer of ["one", "two", "draw"]) {
      await page.keyboard.type(answer);
      await page.keyboard.press("Enter");
      await expect(own.locator(".pg-output")).toContainText(`heard: ${answer}`);
      // After "draw" the program draws a picture below its words.
      if (answer === "draw")
        await expect(own.locator("img.pg-item-svg")).toHaveCSS("height", "300px");
      await expect.poll(below).toBeLessThan(2);
    }
    expect(await own.locator(".pg-output").evaluate((e) => e.scrollTop)).toBeGreaterThan(0);
  });

  await test.step("Ctrl+D sends the end of input, and the run ends", async () => {
    await page.keyboard.press("Control+d");
    await expect(own.locator(".pg-output")).toContainText("end of input");
    await expect.poll(below).toBeLessThan(2);
    await expect(ask).toHaveCount(0);
    expect(await asking("p")).toBe(false);
  });

  await test.step("what the reader typed is not stored, shared or kept in the snapshot", async () => {
    // A change of the stdin field makes the store save: the program's own fields are kept, the line is not.
    await own.locator("[part=stdin]").fill("kept-field");
    const kept = await page.evaluate(async () => {
      type Pg = {
        snapshot: unknown;
        feature(name: "share"): Promise<{ shareLink(): Promise<string> }>;
      };
      const pg = (document.querySelector("#p") as unknown as { playground: Pg }).playground;
      // The store saves a moment after a change: wait it out.
      await new Promise((resolve) => setTimeout(resolve, 1500));
      const stored = JSON.stringify({ ...localStorage, ...sessionStorage });
      const link = decodeURIComponent(await (await pg.feature("share")).shareLink());
      // The program's output may print what it read: that is the program's, not the line's.
      return [
        stored,
        link,
        decodeURIComponent(location.href),
        JSON.stringify(history.state),
        JSON.stringify({ ...(pg.snapshot as object), outputs: {} }),
      ].join("\n");
    });
    expect(kept).toContain("kept-field");
    expect(kept).not.toContain("secret-7d1f");
  });

  await test.step("Stop while the program waits ends the run and closes the line", async () => {
    await own.locator(".pg-run").click();
    await expect(ask).toBeVisible();
    await own.locator(".pg-stop").click();
    await expect(ask).toHaveCount(0);
    await expect(own.locator(".pg-run")).toBeEnabled();
    expect(await asking("p")).toBe(false);
  });

  await test.step("between two requests the field stays with its focus, and what the reader sends waits for the next; a later request takes no focus from elsewhere", async () => {
    await page.evaluate(() => {
      (document.querySelector("#p") as unknown as { value: string }).value = "Name?\nwait 2000";
    });
    await own.locator(".pg-run").click();
    await expect(field).toBeFocused();
    const height = (await ask.boundingBox())?.height;
    await page.keyboard.type("one");
    await page.keyboard.press("Enter");
    // The program is busy for two seconds: nothing asks, the focus stays, and nothing moves.
    await expect.poll(() => asking("p")).toBe(false);
    await expect(field).toBeFocused({ timeout: 1000 });
    await expect(ask).not.toHaveAttribute("data-waits");
    await expect(ask).toHaveAttribute("aria-label", "Input");
    await expect(prompt).toHaveCSS("opacity", "0");
    expect((await ask.boundingBox())?.height).toBe(height);
    await page.keyboard.type("two");
    await page.keyboard.press("Enter");
    await page.keyboard.type("half");
    await expect(own.locator(".pg-output")).toContainText("heard: two");
    await expect(field).toHaveValue("half");
    await field.fill("");
    await page.locator("#elsewhere").click();
    await page.keyboard.type("mine");
    // The program asks again, two seconds later: the reader's keys stay where they went.
    await expect(ask).toHaveAttribute("data-waits");
    await expect(prompt).toHaveCSS("opacity", "1");
    await page.keyboard.type("-still");
    await expect(page.locator("#elsewhere")).toBeFocused();
    await expect(page.locator("#elsewhere")).toHaveValue("mine-still");
    await expect(field).toHaveValue("");
    // The reader reads further up: what the program goes on to say does not take them from there.
    await expect.poll(below).toBeLessThan(2);
    const pane = own.locator(".pg-output");
    expect(await pane.evaluate((e) => e.scrollTop)).toBeGreaterThan(0);
    await pane.evaluate((e) => e.scrollTo(0, 0));
    await ask.getByRole("button", { name: "End of input" }).click();
    await expect(pane).toContainText("end of input");
    await expect(ask).toHaveCount(0);
    expect(await pane.evaluate((e) => e.scrollTop)).toBe(0);
    await page.evaluate(() => {
      (document.querySelector("#p") as unknown as { value: string }).value = "Name?";
    });
  });

  await test.step("a run the site's script started opens the line without the focus, says so in the live region; the button sends the end", async () => {
    await page.evaluate(() => {
      void (document.querySelector("#p") as unknown as { run(): Promise<unknown> }).run();
    });
    await expect(ask).toBeVisible();
    await expect(field).not.toBeFocused();
    await expect(own.locator(".pg-sr[role=status]")).toHaveText("Waiting for input");
    await ask.getByRole("button", { name: "End of input" }).click();
    await expect(own.locator(".pg-output")).toContainText("end of input");
    await expect(ask).toHaveCount(0);
  });

  await test.step("a page that cancels the event draws no line and answers through the feature's API", async () => {
    const mine = page.locator("#mine");
    await page.evaluate(async () => {
      type Api = { answer(answer: { eof: true }, run?: string): boolean };
      const el = document.querySelector("#mine") as unknown as HTMLElement & {
        ready: Promise<{ feature(name: "input-live"): Promise<Api> }>;
      };
      const api = await (await el.ready).feature("input-live");
      const heard: unknown[] = [];
      Object.assign(window, { heard });
      el.addEventListener("playground-ask", (event) => {
        event.preventDefault();
        const detail = (event as CustomEvent<{ run: string }>).detail;
        heard.push(detail);
        queueMicrotask(() => api.answer({ eof: true }, detail.run));
      });
    });
    await mine.locator(".pg-run").click();
    await expect(mine.locator(".pg-output")).toContainText("end of input");
    await expect(mine.locator(".pg-ask")).toHaveCount(0);
    const heard = await page.evaluate(
      () => (window as unknown as { heard: { output: string; prompt: string }[] }).heard,
    );
    expect(heard).toMatchObject([{ output: "run", prompt: "Page?" }]);
  });
});

test("the line is asked for once: in the pane whose Run was pressed, else in one the reader sees", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const pane = (id: string) =>
    `<paidia-output id="${id}" for="p" output="run" controls></paidia-output>`;
  await servePage(
    page,
    `${FULL}/live-panes.html`,
    LIVE.replace("share", 'share tabs="none"').replace(
      "<label>",
      `<details open>${pane("closed")}</details>${pane("first")}${pane("second")}<label>`,
    ),
  );
  await page.addInitScript(() => {
    if (typeof (WebAssembly as unknown as { Suspending?: unknown }).Suspending !== "function")
      Object.defineProperty(WebAssembly, "Suspending", { value: () => {}, configurable: true });
  });
  await openPage(page, `${FULL}/live-panes.html`);
  // It loads while it is drawn (D196), then the page hides it.
  await expect(page.locator("#closed .pg-run")).toBeVisible();
  await page.locator("details").evaluate((e) => e.removeAttribute("open"));
  const ask = page.locator(".pg-ask");
  const end = () => ask.getByRole("button", { name: "End of input" }).click();
  await page.locator("#second .pg-run").click();
  await expect(ask).toHaveCount(1);
  await expect(page.locator("#second .pg-ask").getByLabel("Name?")).toBeFocused();
  await end();
  await expect(ask).toHaveCount(0);
  // A run no pane started; the line is then where the reader sees one.
  await page.locator("#p").evaluate((e) => {
    void (e as unknown as { run(): Promise<unknown> }).run();
  });
  await expect(page.locator("#first .pg-ask")).toBeVisible();
  await expect(ask).toHaveCount(1);
  await end();
  await expect(page.locator("#second .pg-output")).toContainText("end of input");
});

test.describe("packages of these tests alone", () => {
  const root = join(import.meta.dirname, "..");
  let dir: string;
  let server: TestServer;

  // The package that asks, with a second output that asks too, alone on a site of its own.
  test.beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "e2e-input-two-"));
    const two = join(dir, "package");
    await cp(join(root, "tests", "packages", "degrade"), two, { recursive: true });
    const second = {
      id: "second",
      title: "Second",
      triggers: ["demand"],
      takes: ["stdin"],
      kinds: ["text/x-ansi"],
    };
    const source = JSON.parse(await readFile(join(two, "source.json"), "utf8"));
    source.outputs.push(second);
    await writeFile(join(two, "source.json"), JSON.stringify(source));
    await assemble(two, source);
    // One that prints the `args` of its run, with a parameter of each type (D255).
    const set = join(dir, "set");
    await cp(join(root, "tests", "packages", "links"), set, { recursive: true });
    const links = JSON.parse(await readFile(join(set, "source.json"), "utf8"));
    links.outputs[0].params = [
      { id: "depth", title: "Depth", type: "integer", default: 5, minimum: 1, maximum: 9 },
      { id: "scale", title: "Scale", type: "number", default: 0.5 },
      { id: "trace", title: "Trace", type: "boolean", default: false },
      { id: "goal", title: "Goal", type: "string", default: "x", maxLength: 8 },
    ];
    // One value more than are radios.
    links.outputs[0].options = [
      {
        id: "target",
        title: "Target",
        default: "t2",
        values: Array.from({ length: 8 }, (_, i) => ({ id: `t${i}`, title: `Target ${i}` })),
      },
      {
        id: "way",
        title: "Way",
        default: "w0",
        values: Array.from({ length: 8 }, (_, i) => ({
          id: `w${i}`,
          title: `Way ${i}, which takes more words than a phone has room for`,
        })),
      },
    ];
    await assemble(set, links);
    const frames = join(dir, "frames");
    await buildFrames(frames);
    const element = process.env["E2E_DIR"] ?? join(root, ".cache", "e2e");
    const out = join(dir, "site");
    await assembleSite({ out, frames, element, packages: [two, set] });
    await writeFile(
      join(out, "page.html"),
      '<!doctype html><html lang="en"><title>Two outputs</title><script type="module" src="/element/define.js"></script><main><paidia-playground id="two" language="degrade" base="/"><pre><code>Name?</code></pre></paidia-playground></main></html>',
    );
    await writeFile(
      join(out, "params.html"),
      '<!doctype html><html lang="en"><title>Parameters</title><script type="module" src="/element/define.js"></script><main><paidia-playground id="set" language="links" base="/" inputs><pre><code>plain</code></pre></paidia-playground></main></html>',
    );
    server = await startTestServer({ dir: out });
  });

  test.afterAll(async () => {
    await server?.close();
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  const shim = (page: Page) =>
    page.addInitScript(() => {
      if (typeof (WebAssembly as unknown as { Suspending?: unknown }).Suspending !== "function")
        Object.defineProperty(WebAssembly, "Suspending", { value: () => {}, configurable: true });
    });

  test("the line names the output that asks: it is drawn under whichever output is selected", async ({
    page,
  }) => {
    await shim(page);
    await openPage(page, `${server.url}/page.html`);
    const two = page.locator("#two");
    await expect(two.getByRole("tab", { name: "Output" })).toHaveAttribute("aria-selected", "true");
    // A script runs the second output while the first is selected.
    await page.evaluate(() => {
      void (document.querySelector("#two") as unknown as { run(o: string): Promise<unknown> }).run(
        "second",
      );
    });
    const ask = two.locator(".pg-ask");
    await expect(ask).toBeVisible();
    // The field's label names the output; the prompt alone is still its part.
    await expect(ask.getByLabel("Second: Name?", { exact: true })).toBeVisible();
    await expect(ask.locator("[part=ask-prompt]")).toHaveText("Name?");
    await ask.getByRole("button", { name: "End of input" }).click();
    await expect(ask).toHaveCount(0);
  });

  test("a parameter has a field of its type: it begins with the page's value, keeps to its bounds, and the run is told it (D255)", {
    tag: "@cross-browser",
  }, async ({ page }) => {
    await openPage(page, `${server.url}/params.html`);
    const set = page.locator("#set");
    const fields = set.locator(".pg-input");
    const depth = fields.getByLabel("Depth");
    await expect(depth).toHaveValue("5");
    const pageSets = (args: object) =>
      set.evaluate((e, args) => {
        (e as unknown as { args: object }).args = { run: args };
      }, args);
    await pageSets({ depth: 3, seed: 7 });
    await expect(depth).toHaveValue("3");
    await fields.getByLabel("Trace").check();
    await fields.getByLabel("Goal").fill("λ");
    // An option of many values is a list, as wide as its words and as high as the other fields (D91).
    const target = fields.getByRole("combobox", { name: "Target", exact: true });
    await expect(target).toHaveValue("t2");
    await target.selectOption({ label: "Target 7" });
    const [list, field] = await Promise.all([target, depth].map((one) => one.boundingBox()));
    expect(list?.width).toBeLessThan(200);
    expect(Math.abs((list?.height ?? 0) - (field?.height ?? 0))).toBeLessThan(4);
    const scale = fields.getByLabel("Scale");
    // Each is as wide as what it holds, below its name, and a lone box is level with them, but for what WebKit
    // on Linux makes a list higher.
    const trace = await fields.getByLabel("Trace").boundingBox();
    expect(field?.width).toBeLessThan(100);
    expect((await scale.boundingBox())?.width).toBeLessThan(200);
    const middle = (box: typeof field) => (box?.y ?? 0) + (box?.height ?? 0) / 2;
    expect(Math.abs(middle(trace) - middle(field))).toBeLessThan(4);
    const name = await fields.getByText("Depth", { exact: true }).boundingBox();
    expect((field?.y ?? 0) - (name?.y ?? 0) - (name?.height ?? 0)).toBeGreaterThanOrEqual(4);
    await scale.fill("0.25");
    // The nearest that it takes, once the reader is done; nothing is no number, and the last one stands.
    await depth.fill("40");
    await depth.press("Tab");
    await expect(depth).toHaveValue("9");
    await scale.fill("");
    await scale.press("Tab");
    await expect(scale).toHaveValue("0.25");
    // The page's word on what the reader set waits until they give it up; on the rest it counts.
    await pageSets({ depth: 4, seed: 8 });
    await expect(depth).toHaveValue("9");
    await set.locator(".pg-run").click();
    await expect(set.locator(".pg-output")).toContainText(
      'args {"depth":9,"scale":0.25,"trace":true,"goal":"λ","seed":8}',
    );
    await expect(set.locator(".pg-output")).toContainText('options {"target":"t7","way":"w0"}');
    // A value longer than the screen is wide makes the list no wider than its place.
    await page.setViewportSize({ width: 320, height: 640 });
    const row = await fields.boundingBox();
    const way = await fields.getByRole("combobox", { name: "Way" }).boundingBox();
    expect((way?.x ?? 0) + (way?.width ?? 999)).toBeLessThanOrEqual(
      (row?.x ?? 0) + (row?.width ?? 0),
    );
    const { violations } = await new AxeBuilder({ page })
      .include("#set")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(" ")}`)).toEqual([]);
  });
});
