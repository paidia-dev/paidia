/**
 * What the page owns of `<paidia-playground>` (docs/plan.md D225): each template the element reads at
 * the start it reads again when the page changes it, and each property the page set stays through a
 * new model. The holder's own rules are in `packages/element/shell.test.ts`.
 */
import { expect, test } from "@playwright/test";
import { TEMPLATES } from "../packages/element/early.ts";
import { FULL, openPage, serveFile, servePage, shareLink } from "./sites.ts";

const note = (text: string) => ({
  kind: "note",
  range: { start: { line: 0, character: 0 }, end: { line: 0, character: 4 } },
  text,
});
const output = (text: string) => ({
  snapshot: 1,
  output: "run",
  language: "echo",
  items: [{ kind: "text/plain", data: text }],
  status: "ok",
});

/**
 * Each kind of template: its attribute, the text the page has for a word, and what the model then has.
 */
const KINDS: Readonly<
  Record<
    keyof typeof TEMPLATES | "notes" | "outputs" | "states",
    { attribute: string; text: (word: string) => string; gives: (word: string) => unknown }
  >
> = {
  setup: { attribute: "data-setup", text: (w) => `def ${w}`, gives: (w) => `def ${w}` },
  prelude: { attribute: "data-prelude", text: (w) => `def ${w}`, gives: (w) => `def ${w}` },
  tests: { attribute: "data-tests", text: (w) => `check ${w}`, gives: (w) => `check ${w}` },
  stdin: { attribute: "data-stdin", text: (w) => w, gives: (w) => w },
  args: {
    attribute: "data-args",
    text: (w) => JSON.stringify({ run: { goal: w } }),
    gives: (w) => ({ run: { goal: w } }),
  },
  hints: { attribute: "data-hint", text: (w) => w, gives: (w) => [w] },
  solution: { attribute: "data-solution", text: (w) => `echo ${w}`, gives: (w) => `echo ${w}` },
  afterCode: { attribute: "data-after", text: (w) => `def ${w}`, gives: (w) => `def ${w}` },
  files: {
    attribute: 'data-file="a.echo"',
    text: (w) => `def ${w}`,
    gives: (w) => [{ name: "a.echo", text: `def ${w}` }],
  },
  examples: { attribute: "data-example", text: (w) => `echo ${w}`, gives: (w) => [`echo ${w}`] },
  notes: { attribute: "data-notes", text: (w) => JSON.stringify([note(w)]), gives: (w) => [w] },
  outputs: { attribute: "data-outputs", text: (w) => JSON.stringify([output(w)]), gives: (w) => w },
  states: {
    attribute: "data-states",
    text: (w) => JSON.stringify({ src: `/${w}.json`, hash: w }),
    gives: (w) => w,
  },
};

const page = (body: string, lang = "en", head = "") =>
  [
    "<!doctype html>",
    `<html lang="${lang}"><head><meta charset="utf-8"><title>page</title>`,
    '<link rel="stylesheet" href="/element/static.css">',
    '<script type="module" src="/element/define.js"></script>',
    `${head}</head><body><main>${body}</main></body></html>`,
  ].join("");

test("each template is read at the start and again when the page changes it in place", async ({
  page: p,
}) => {
  const templates = Object.values(KINDS)
    .map(({ attribute, text }) => `<template ${attribute}>${text("first")}</template>`)
    .join("");
  const body = `<paidia-playground id="p" language="echo" base="/" notes toolbar="run examples"><pre><code>echo "x"</code></pre>${templates}</paidia-playground>`;
  await servePage(p, `${FULL}/page-owned.html`, page(body));
  await openPage(p, `${FULL}/page-owned.html`);
  const el = p.locator("#p");
  await el.evaluate(async (el) => {
    const pg = (await (el as unknown as { ready: Promise<unknown> }).ready) as Record<
      string,
      never
    >;
    // What the model is told from here on, by kind.
    const told: Record<string, unknown> = {};
    const hear = (method: string, take: (value: never) => object) => {
      const own = (pg[method] as unknown as (value: unknown) => void).bind(pg);
      (pg as Record<string, unknown>)[method] = (value: never) => {
        Object.assign(told, take(value));
        own(value);
      };
    };
    hear("update", (patch: object) => patch);
    hear("seed", ([o]: [{ items: [{ data: string }] }]) => ({ outputs: o.items[0].data }));
    hear("publish", (states: { hash: string }) => ({ states: states.hash }));
    Object.assign(globalThis, { told, pg });
  });
  /** What the model has of a kind now: its own member, what it was told last, or the menu's list. */
  const has = (name: string) =>
    el.evaluate((el, name) => {
      const { told, pg } = globalThis as unknown as Record<"told" | "pg", Record<string, unknown>>;
      if (["setup", "prelude", "tests"].includes(name)) return pg[name];
      if (name === "examples")
        return (el as unknown as { examples: { code: string }[] }).examples.map((e) => e.code);
      const value = told[name];
      return name === "notes"
        ? (value as { text: string }[] | undefined)?.map((n) => n.text)
        : value;
    }, name);
  for (const [name, { gives }] of Object.entries(KINDS))
    if (name in TEMPLATES)
      expect(
        await el.evaluate((el, name) => (el as never as Record<string, unknown>)[name], name),
        name,
      )
        // An example also has its place as its `id`.
        .toEqual(name === "examples" ? [{ id: "t0", code: "echo first" }] : gives("first"));
  for (const [name, { attribute, text, gives }] of Object.entries(KINDS))
    await test.step(name, async () => {
      await el.locator(`> template[${attribute}]`).evaluate((template, text) => {
        template.innerHTML = text;
      }, text("second"));
      await expect.poll(() => has(name)).toEqual(gives("second"));
    });
  // The menu, drawn again, puts the new example in the place of the code.
  await el.getByRole("button", { name: "Examples" }).click();
  await el.getByRole("menuitem", { name: "Example 1" }).click();
  await expect(el.locator(".cm-content")).toContainText("echo second");
});

test("an exercise swapped in one task is the new one, whichever part of it the page changes first", async ({
  page: p,
}) => {
  // The proof with the states a build wrote, put in place of another in the page.
  const built = await (await p.request.get(`${FULL}/goals/`)).text();
  const code = /<code>([\s\S]*?)<\/code>/.exec(built)?.[1] ?? "";
  const states = /<template data-states[^>]*>([\s\S]*?)<\/template>/.exec(built)?.[1] ?? "";
  expect(states).toContain("documentHash");
  const workers: string[] = [];
  p.on("request", (r) => /\/blobs\/.*\.js$/.test(r.url()) && workers.push(r.url()));
  const parts = ["code", "states", "shown", "tests", "markers"];
  for (const order of [parts, [...parts].reverse()])
    await test.step(order.join(", "), async () => {
      const body = `<paidia-playground id="p" language="steps" base="/" toolbar="step reset"><pre><code>intro old.</code></pre></paidia-playground>`;
      await servePage(p, `${FULL}/goals/swap.html`, page(body));
      await openPage(p, `${FULL}/goals/swap.html`);
      const el = p.locator("#p");
      await expect(el.locator(".cm-content")).toContainText("intro old.");
      await el.evaluate(
        (el, { order, code, states }) => {
          const change: Record<string, () => void> = {
            code: () => {
              (el.querySelector("code") as Element).textContent = code;
            },
            states: () => {
              const template = document.createElement("template");
              template.setAttribute("data-states", "");
              template.innerHTML = states;
              el.append(template);
            },
            shown: () => el.setAttribute("shown", "after"),
            tests: () => Object.assign(el, { tests: "" }),
            markers: () => el.setAttribute("markers", "{3}"),
          };
          for (const part of order) change[part]?.();
        },
        { order, code, states },
      );
      await expect(el.locator(".cm-content")).toContainText("simpl.");
      await expect(el.locator(".cm-line.pg-line-mark")).toHaveText(/simpl\.$/);
      await el.getByRole("button", { name: "Step", exact: true }).click();
      await expect(el.locator(".pg-item-goals")).toBeVisible();
      expect(workers).toEqual([]);
      // The new exercise's text is what Reset brings back.
      await el.locator(".cm-content").click();
      await p.keyboard.type("typed");
      await el.locator(".pg-reset").click();
      const value = () => el.evaluate((el) => (el as never as { value: string }).value);
      await expect.poll(value).toBe(code.replace(/\n$/, ""));
    });
});

test("a page's new code is there with a new language, and its computed outputs go with their template", async ({
  page: p,
}) => {
  const answer = (id: string, text: string) =>
    `<paidia-playground id="${id}" language="echo" base="/"><pre><code>echo "x"</code></pre><template data-outputs>${JSON.stringify([output(text)])}</template></paidia-playground>`;
  await servePage(
    p,
    `${FULL}/page-owned.html`,
    page(answer("p", "old answer") + answer("ran", "old answer")),
  );
  await openPage(p, `${FULL}/page-owned.html`);
  const el = p.locator("#p");
  await expect(el.locator(".pg-output")).toContainText("old answer");
  const ran = p.locator("#ran");
  await ran.locator(".pg-run").click();
  await expect(ran.locator(".pg-output")).toContainText("x");
  for (const it of [el, ran])
    await it.evaluate((el) => el.querySelector("template[data-outputs]")?.remove());
  await expect(el.locator(".pg-output")).not.toContainText("old answer");
  // What the reader's own run gave stays.
  await expect(ran.locator(".pg-output")).toContainText("x");
  // The code first, then a row that makes a new model.
  await el.evaluate((el) => {
    (el.querySelector("code") as Element).textContent = "intro new.";
    el.setAttribute("language", "steps");
  });
  await expect(el.locator(".cm-content")).toContainText("intro new.");
});

test("`value = null` brings the page's text back, also where the reader's text was once the same", async ({
  page: p,
}) => {
  const body = `<paidia-playground id="p" language="echo" base="/"><pre><code>one</code></pre></paidia-playground>`;
  await servePage(p, `${FULL}/page-owned.html`, page(body));
  await openPage(p, `${FULL}/page-owned.html`);
  const el = p.locator("#p");
  await el.locator(".cm-content").click();
  await p.keyboard.press("Control+End");
  await p.keyboard.type("a");
  await p.keyboard.press("Backspace");
  await p.keyboard.type("bcd");
  const value = () => el.evaluate((el) => (el as never as { value: string }).value);
  expect(await value()).toBe("onebcd");
  await el.evaluate((el) => Object.assign(el, { value: null }));
  expect(await value()).toBe("one");
});

/** What a page does to its playground, in order and in one task up to each `wait`. */
type Act =
  | "older"
  | "tidy"
  | "same"
  | "value"
  | "model"
  | "null"
  | "diff"
  | "update"
  | "reset"
  | "form"
  | "gone"
  | "back"
  | "wait";

test("a stranger's program that the page writes back stays the stranger's, and the page's own text comes back (D115)", async ({
  page: p,
}) => {
  await p.clock.install();
  const body = (code: string, attributes = "") =>
    `<form><paidia-playground id="p" language="echo" base="/" share ${attributes}>${code}</paidia-playground></form>`;
  const pre = '<pre><code>echo "page"</code></pre>';
  type Model = { provenance: string; run(): Promise<unknown>; update(given: object): void };
  type El = HTMLElement & {
    value: string | null;
    readonly defaultValue: string;
    playground: object | undefined;
    ready: Promise<Model>;
    reset(): Promise<void>;
    form: HTMLFormElement;
  };
  // Its last line break is gone when the element reads the text back from the page.
  const stranger = 'echo "stranger"\n';
  const theirs = ['echo "stranger" # tu\n', "foreign", "foreign-code", 'echo "page"'];
  const ours = ['echo "page"', "site", "ran", 'echo "page"'];
  // An older text is the reader's typing one key before: what a page with a delay writes back. Its acts
  // take it from what the reader typed, whatever the element holds by then.
  const cases: [name: string, acts: Act[], gives: string[], body?: string, stranger?: string][] = [
    ["an older text into its code", ["older"], theirs],
    ["an older text into its code and a new model, in one task", ["older", "model"], theirs],
    ["a new model and an older text into its code, in one task", ["model", "older"], theirs],
    [
      "an older text into its code while the element has no model",
      ["gone", "older", "back"],
      theirs,
    ],
    ["an older text into its code, then `value = null`", ["older", "wait", "null"], ours],
    ["an older text into its code, then the form's reset", ["older", "wait", "form"], ours],
    ["`update({ code })` with the text it holds, then Reset", ["update", "reset"], ours],
    [
      "its text into its code, a new model, then Reset",
      ["same", "wait", "model", "wait", "reset"],
      ours,
    ],
    ["its text into its code, then `value = null`", ["same", "wait", "null"], ours],
    // The text that is there changes nothing: the older one is an echo still.
    ["its text as `value`, then an older text into its code", ["value", "older"], theirs],
    [
      "its text without the blanks around it into its code",
      ["tidy"],
      ['echo "stranger" # tu\necho "b"', ...theirs.slice(1)],
      body(pre),
      '  echo "stranger"\necho "b"',
    ],
    [
      "a link with the page's own program, then `value = null`",
      ["null"],
      ['echo "stranger"', "site", "ran", 'echo "stranger"'],
      body('<pre><code>echo "stranger"</code></pre>'),
    ],
    // The page starts the window of echoes again, and the list of foreign texts knows the older text.
    [
      "`value = null`, then an older text into its code",
      ["null", "older"],
      ['echo "stranger" # t', ...theirs.slice(1)],
    ],
    [
      "an older text into its `<template>`, which is read without its indentation",
      ["older"],
      ['  echo "stranger" # tu', ...theirs.slice(1)],
      body('<template data-code>echo "page"</template>'),
      '  echo "stranger"',
    ],
    [
      "an older text into the code of a `diff`, which is read without its signs",
      ["older"],
      [' echo "stranger" # tu', ...theirs.slice(1)],
      body(pre, "diff"),
      ' echo "stranger"',
    ],
    [
      "its text into its code, then `diff`",
      ["same", "wait", "diff"],
      ['+echo "stranger" # tu', ...theirs.slice(1)],
      body(pre),
      '+echo "stranger"',
    ],
  ];
  for (const [name, acts, gives, html = body(pre), program = stranger] of cases)
    await test.step(name, async () => {
      // A page of its own each time: the same address with another fragment would not load again.
      const url = `${FULL}/page-owned-${cases.findIndex(([it]) => it === name)}.html`;
      await servePage(p, url, page(html));
      await openPage(p, `${url}#${shareLink("p", program)}`);
      await expect(p.locator("#p .cm-content")).toContainText("stranger");
      await p.locator("#p .cm-content").click();
      await p.keyboard.press("Control+Home");
      await p.keyboard.press("End");
      await p.keyboard.type(" # tu");
      await expect(p.locator("#p .cm-content")).toContainText("# tu");
      // Up to `gone`, and after it: each in one call, so that only a `wait` ends a task.
      const cut = acts.indexOf("gone") + 1;
      for (const part of cut > 0 ? [acts.slice(0, cut), acts.slice(cut)] : [acts]) {
        await p.evaluate(async (part) => {
          const kept = globalThis as unknown as { el?: El; typed?: string };
          kept.el ??= document.querySelector("#p") as El;
          const el = kept.el;
          kept.typed ??= el.value as string;
          const typed = kept.typed;
          const code = (el.querySelector("code") ?? el.querySelector("template")?.content) as Node;
          const does: Record<Act, () => unknown> = {
            older: () => (code.textContent = typed.replace("# tu", "# t")),
            tidy: () => (code.textContent = typed.trim()),
            same: () => (code.textContent = el.value),
            value: () => (el.value = typed),
            model: () => el.setAttribute("scope", `s${Math.random()}`),
            null: () => (el.value = null),
            diff: () => el.setAttribute("diff", ""),
            update: async () => (await el.ready).update({ code: el.value }),
            reset: () => el.reset(),
            form: () => el.form.reset(),
            // The time it keeps its model for starts in the next task.
            gone: () => {
              el.remove();
              return new Promise((resolve) => setTimeout(resolve, 0));
            },
            back: () => document.querySelector("form")?.append(el),
            wait: () => new Promise((resolve) => setTimeout(resolve, 0)),
          };
          for (const act of part) {
            const done = does[act]();
            if (done instanceof Promise) await done;
          }
        }, part);
        // Out of the page past its grace period the element drops its model. The clock jumps, and does
        // not run: the frame would have none of that time to answer in (D231).
        if (part.at(-1) === "gone") {
          await p.clock.fastForward(31_000);
          const dropped = () => (globalThis as unknown as { el: El }).el.playground === undefined;
          expect(await p.evaluate(dropped)).toBe(true);
        }
      }
      /** The code, whose it is, and what the page's own `run()` of it comes to. */
      const now = () =>
        p.locator("#p").evaluate(async (el) => {
          const model = await (el as El).ready;
          const ran = await model.run().then(
            () => "ran",
            (error: { code: string }) => error.code,
          );
          return [(el as El).value, model.provenance, ran, (el as El).defaultValue];
        });
      await expect.poll(now).toEqual(gives);
    });
});

test("a stranger's program that the page shows in its other playgrounds stays the stranger's there (D115)", {
  tag: "@cross-browser",
}, async ({ page: p }) => {
  const playground = (id: string, attributes = "") =>
    `<paidia-playground id="${id}" language="echo" base="/" ${attributes}><pre><code>echo "page"</code></pre></paidia-playground>`;
  const far = "<p>line</p>".repeat(300);
  const body = `${playground("a", "share")}${playground("value")}${playground("diff", "diff")}${far}${playground("code")}`;
  await servePage(p, `${FULL}/page-owned.html`, page(body));
  await openPage(p, `${FULL}/page-owned.html#${shareLink("a", 'echo "stranger"')}`);
  await expect(p.locator("#a .cm-content")).toContainText("stranger");
  // The last one is far below: it has not read its code yet.
  expect(
    await p.locator("#code").evaluate((el) => (el as { playground?: unknown }).playground),
  ).toBeUndefined();
  await p.evaluate(() => {
    const code = (id: string) => document.querySelector(`#${id} code`) as Element;
    document.querySelector("#a")?.addEventListener("playground-change", (event) => {
      const text = (event as CustomEvent<{ code: string }>).detail.code;
      (document.querySelector("#value") as HTMLElement & { value: string }).value = text;
      code("diff").textContent = `-echo "page"\n+${text}`;
      code("code").textContent = text;
    });
  });
  await p.locator("#a .cm-content").click();
  await p.keyboard.press("Control+End");
  await p.keyboard.type(" # tu");
  await expect(p.locator("#a .cm-content")).toContainText("# tu");
  for (const id of ["value", "diff", "code"]) {
    const el = p.locator(`#${id}`);
    await el.scrollIntoViewIfNeeded();
    await expect
      .poll(() =>
        el.evaluate(async (el) => {
          type El = { value: string; defaultValue: string; ready: Promise<Model> };
          type Model = { provenance: string; run(): Promise<unknown> };
          const { value, defaultValue, ready } = el as unknown as El;
          const model = await ready;
          const ran = await model.run().then(
            () => "ran",
            (error: { code: string }) => error.code,
          );
          return [value, model.provenance, ran, defaultValue];
        }),
      )
      .toEqual(['echo "stranger" # tu', "foreign", "foreign-code", 'echo "page"']);
  }
});

test("of a new code in the page and a write of `value`, the later one holds, with a model and without one", async ({
  page: p,
}) => {
  await p.clock.install();
  const body = `<paidia-playground id="p" language="echo" base="/"><pre><code>one</code></pre></paidia-playground>`;
  await servePage(p, `${FULL}/page-owned.html`, page(body));
  await openPage(p, `${FULL}/page-owned.html`);
  await expect(p.locator("#p .cm-content")).toContainText("one");
  type El = HTMLElement & { value: string; playground: object | undefined };
  /** Writes both in one task, in this order, and puts the element into the page if it is out of it. */
  const write = (order: ("code" | "value")[], word: string) =>
    p.evaluate(
      ([order, word]) => {
        const kept = globalThis as unknown as { el?: El };
        kept.el ??= document.querySelector("#p") as El;
        const el = kept.el;
        for (const what of order)
          if (what === "code") (el.querySelector("code") as Element).textContent = `${word} code`;
          else el.value = `${word} value`;
        const model = el.playground !== undefined;
        document.querySelector("main")?.append(el);
        return model;
      },
      [order, word] as const,
    );
  const value = () => p.evaluate(() => (globalThis as unknown as { el: El }).el.value);
  for (const live of [true, false])
    for (const [order, holds] of [
      [["code", "value"], "value"],
      [["value", "code"], "code"],
    ] as const) {
      const word = `${live ? "live" : "kept"} ${holds}`;
      if (!live) {
        await p.evaluate(() => {
          (globalThis as unknown as { el: El }).el.remove();
          // The time it keeps its model for starts in the next task.
          return new Promise((resolve) => setTimeout(resolve, 0));
        });
        // The clock jumps, and does not run: the frame would have none of that time to answer in (D231).
        await p.clock.fastForward(31_000);
      }
      expect(await write([...order], word), word).toBe(live);
      await expect.poll(value, word).toBe(`${word} ${holds}`);
    }
});

test("a property the page set stays through a new model, until the page takes it back", async ({
  page: p,
}) => {
  const body = `<paidia-playground id="p" language="echo" base="/"><pre><code>echo "x"</code></pre><template data-tests>check page</template></paidia-playground>`;
  await servePage(p, `${FULL}/page-owned.html`, page(body));
  await openPage(p, `${FULL}/page-owned.html`);
  const said = await p.locator("#p").evaluate(async (host) => {
    type Pg = { live: unknown; tests: unknown; setup: unknown };
    const el = host as unknown as Record<string, unknown> & { ready: Promise<Pg> };
    const first = await el.ready;
    const set = {
      setup: "def a",
      prelude: "def b",
      tests: "check c",
      stdin: "typed",
      hints: ["one"],
      solution: "echo s",
      afterCode: "def d",
      files: [{ name: "a.echo", text: "a" }],
      examples: [{ id: "a", label: "A", code: "a" }],
      live: ["run", "check"],
      storage: "session",
      messages: { run: "Go" },
      markers: "{1}",
    };
    Object.assign(el, set);
    host.setAttribute("scope", "other");
    const next = await el.ready;
    const kept = Object.fromEntries(Object.keys(set).map((name) => [name, el[name]]));
    const model = { live: next.live, tests: next.tests, setup: next.setup };
    el["tests"] = null;
    return { remade: next !== first, set, kept, model, back: next.tests };
  });
  expect(said.remade).toBe(true);
  expect(said.kept).toEqual(said.set);
  expect(said.model).toEqual({ live: ["run", "check"], tests: "check c", setup: "def a" });
  expect(said.back).toBe("check page");
  await expect(p.locator("#p").getByRole("button", { name: "Go", exact: true })).toBeVisible();
});

test("examples without a label are named in the page's language, and a template that does not count is said once", async ({
  page: p,
}) => {
  const warnings: string[] = [];
  p.on("console", (m) => m.type() === "warning" && warnings.push(m.text()));
  const body = `<paidia-playground id="p" language="echo" base="/" toolbar="run examples"><pre><code>x</code></pre><template data-example>a</template><template data-example data-label="Zwei">b</template><template data-after>def u</template></paidia-playground>
<paidia-playground id="q" language="echo" base="/" notes><pre><code>x</code></pre><template data-file="a.csv" data-output="run"></template></paidia-playground>`;
  await servePage(p, `${FULL}/page-owned.html`, page(body, "de"));
  await openPage(p, `${FULL}/page-owned.html`);
  const el = p.locator("#p");
  await el.getByRole("button", { name: "Beispiele" }).click();
  await expect(el.getByRole("menuitem")).toHaveText(["Beispiel 1", "Zwei"]);
  // Another change of the page says nothing more.
  await el.evaluate((el) => {
    el.setAttribute("scope", "other");
    const template = el.querySelector("template");
    if (template) template.innerHTML = "c";
  });
  await expect
    .poll(() =>
      el.evaluate((el) => (el as never as { examples: { code: string }[] }).examples[0]?.code),
    )
    .toBe("c");
  expect(warnings.filter((text) => text.includes(" template=")).sort()).toEqual([
    '<paidia-playground id="p"> template="data-after": counts with the attribute `notes`, or shown="after"',
    '<paidia-playground id="q"> template="data-output": counts with `data-from`, the playground it is of',
  ]);
});

/** `docs/model.md`'s editor, shortened to what this page needs. */
const EDITOR = `
const editorFactory = ({ host, doc, onLocalChange, onChange }) => {
  const field = document.createElement("textarea");
  field.ariaLabel = "Ours";
  field.value = doc;
  host.append(field);
  let text = doc;
  const now = (next, changes) => {
    text = next;
    if (field.value !== next) field.value = next;
    if (changes) onLocalChange?.({ changes, text, typed: true, history: false });
    onChange?.({ text, remote: !changes });
  };
  const changed = (changes) =>
    changes.reduceRight((t, c) => t.slice(0, c.from) + c.insert + t.slice(c.to), text);
  field.addEventListener("input", () =>
    now(field.value, [{ from: 0, to: text.length, insert: field.value }]));
  return {
    text: () => text,
    setText: (next) => now(next, [{ from: 0, to: text.length, insert: next }]),
    applyLocal: (changes) => now(changed(changes), changes),
    applyRemote: (changes) => now(changed(changes)),
    insert: () => false,
    selection: () => ({ from: field.selectionStart, to: field.selectionEnd }),
    setReadOnly(value) { field.readOnly = value; },
    focus: () => field.focus(),
    destroy: () => field.remove(),
  };
};
// Before the element is defined, as a wrapper sets it on a first visit.
document.getElementById("p").editorFactory = editorFactory;
`;

test("`editorFactory` makes the site's own editor, also set before the element is defined", async ({
  page: p,
}) => {
  await serveFile(p, `${FULL}/own-editor.js`, "text/javascript", EDITOR);
  const body = `<paidia-playground id="p" language="echo" base="/"><pre><code>echo "x"</code></pre></paidia-playground><script src="/own-editor.js"></script>`;
  await servePage(p, `${FULL}/page-owned.html`, page(body));
  await openPage(p, `${FULL}/page-owned.html`);
  const el = p.locator("#p");
  await el.getByRole("textbox", { name: "Ours" }).fill('echo "typed"');
  await el.locator(".pg-run").click();
  await expect(el.locator(".pg-output")).toContainText("typed");
  // A new model has it too.
  await el.evaluate((el) => el.setAttribute("scope", "other"));
  await expect(el.getByRole("textbox", { name: "Ours" })).toHaveValue('echo "typed"');
  await expect(el.locator(".cm-content")).toHaveCount(0);
});
