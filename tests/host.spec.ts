/**
 * The element's API for a host that keeps code and outputs in a shared
 * document (docs/plan.md D37): change events and remote changes between two
 * elements relayed as a host would, the `code` property, item and state
 * events, seeded outputs, `run()`, a graph's standalone SVG, and a nested
 * base with files that are stored compressed, and with compressed ones beside the others.
 */
import { expect, type Page, test } from "@playwright/test";
import type { DirectoryIndex, Manifest } from "../packages/protocol/index.ts";
import { FULL, hasPackage, openPage } from "./sites.ts";

interface Logged {
  id: string;
  type: string;
  detail: Record<string, unknown>;
}

/**
 * Makes `<paidia-playground>` elements on host.html, logging their events in
 * `window.events`. `code` is set as a property before connecting; the text
 * inside is what the element would otherwise read.
 */
async function make(
  page: Page,
  elements: { id: string; code?: string; seeds?: [string, unknown[]][] }[],
): Promise<void> {
  await page.evaluate((elements) => {
    const w = window as unknown as { events: Logged[] };
    w.events ??= [];
    for (const { id, code, seeds } of elements) {
      const el = document.createElement("paidia-playground") as HTMLElement & {
        value: string;
        ready: Promise<{ seed(snapshot: unknown): void }>;
      };
      el.id = id;
      el.setAttribute("share", id);
      el.setAttribute("language", "echo");
      el.setAttribute("base", "/");
      el.textContent = "\n    from the text\n";
      if (code !== undefined) el.value = code;
      // Seeded once the element has made its model, before it loads its package.
      if (seeds)
        void el.ready.then((pg) => {
          for (const [output, items] of seeds)
            pg.seed({ snapshot: 1, output, language: "echo", items, status: "ok" });
        });
      for (const type of ["playground-change", "playground-items", "playground-state"])
        el.addEventListener(type, (e) =>
          w.events.push({
            id,
            type,
            detail: JSON.parse(JSON.stringify((e as CustomEvent).detail)),
          }),
        );
      document.querySelector("main")?.append(el);
    }
  }, elements);
}

const events = (page: Page, id: string, type: string) =>
  page.evaluate(
    ([id, type]) =>
      (window as unknown as { events: Logged[] }).events.filter(
        (e) => e.id === id && e.type === type,
      ),
    [id, type] as const,
  );

/** Relays each element's changes to the other, as a host's shared document would. */
async function relay(page: Page, a: string, b: string): Promise<void> {
  await page.evaluate(
    ([a, b]) => {
      type El = HTMLElement & { playground: { applyChanges(c: unknown): void } };
      const ea = document.getElementById(a) as El;
      const eb = document.getElementById(b) as El;
      ea.addEventListener("playground-change", (e) =>
        eb.playground.applyChanges((e as CustomEvent).detail.changes),
      );
      eb.addEventListener("playground-change", (e) =>
        ea.playground.applyChanges((e as CustomEvent).detail.changes),
      );
    },
    [a, b] as const,
  );
}

test("two elements stay in step through change events, without echo or a moved cursor", {
  tag: "@cross-browser",
}, async ({ page }) => {
  await openPage(page, `${FULL}/host.html`);
  // Code set as a property is taken as it is: not dedented, the text not read.
  await make(page, [
    { id: "a", code: '  echo "a"\nline two' },
    { id: "b", code: '  echo "a"\nline two' },
  ]);
  await relay(page, "a", "b");
  const a = page.locator("#a .cm-content");
  const b = page.locator("#b .cm-content");
  await expect(a).toHaveText('  echo "a"line two');
  await expect(b).toHaveText('  echo "a"line two');

  // The reader's cursor in b: at the end of line two.
  await b.locator(".cm-line").nth(1).click();
  await page.keyboard.press("End");
  // Typing in a, before b's cursor.
  await a.locator(".cm-line").first().click();
  await page.keyboard.press("ControlOrMeta+Home");
  await page.keyboard.type("X");
  await expect(b).toHaveText('X  echo "a"line two');

  const changes = await events(page, "a", "playground-change");
  expect(changes.at(-1)?.detail).toEqual({
    changes: [{ from: 0, to: 0, insert: "X" }],
    code: 'X  echo "a"\nline two',
    by: "reader",
  });
  // A remote change fires nothing.
  expect(await events(page, "b", "playground-change")).toEqual([]);

  // b's cursor moved with the text: back in b, typing lands at the end of line two.
  await b.focus();
  await page.keyboard.type("Y");
  await expect(a).toHaveText('X  echo "a"line twoY');
  // b's undo takes back its own typing only.
  await page.keyboard.press("ControlOrMeta+z");
  await expect(b).toHaveText('X  echo "a"line two');
  await expect(a).toHaveText('X  echo "a"line two');
  const fromB = await events(page, "b", "playground-change");
  expect(fromB.map((e) => e.detail["changes"])).toEqual([
    [{ from: 20, to: 20, insert: "Y" }],
    [{ from: 20, to: 21, insert: "" }],
  ]);

  // The code property after connecting: a remote change, no event.
  const before = (await events(page, "a", "playground-change")).length;
  await page.evaluate(() => {
    (document.getElementById("a") as HTMLElement & { value: string }).value = "echo set";
  });
  await expect(a).toHaveText("echo set");
  expect(await events(page, "a", "playground-change")).toHaveLength(before);
  expect(
    await page.evaluate(
      () => (document.getElementById("a") as HTMLElement & { value: string }).value,
    ),
  ).toBe("echo set");
  // An invalid change set is refused, and changes nothing.
  const error = await page.evaluate(() => {
    try {
      (
        document.getElementById("a") as HTMLElement & {
          playground: { applyChanges(c: unknown): void };
        }
      ).playground.applyChanges([{ from: 0, to: 99, insert: "" }]);
      return "";
    } catch (e) {
      return (e as Error).name;
    }
  });
  expect(error).toBe("RangeError");
  await expect(a).toHaveText("echo set");
});

test("run() and change-triggered outputs report items; remote changes trigger nothing", async ({
  page,
}) => {
  await openPage(page, `${FULL}/host.html`);
  await make(page, [
    { id: "a", code: 'echo "run"' },
    { id: "b", code: 'echo "run"' },
  ]);
  // Only `live="all"` keeps an output nobody shows current.
  await page.evaluate(() => document.getElementById("a")?.setAttribute("live", "all"));
  await relay(page, "a", "b");
  await expect(page.locator("#a .cm-content")).toHaveText('echo "run"');

  // run() resolves once the run ends; it is the host's run.
  await page.evaluate(() =>
    (document.getElementById("a") as HTMLElement & { run(): Promise<void> }).run(),
  );
  await expect(page.locator("#a .pg-output")).toContainText('echo "run"');
  const runs = (await events(page, "a", "playground-items"))
    .map((e) => e.detail)
    .filter((d) => d["output"] === "run");
  expect(
    runs.every(
      (d) =>
        d["output"] === "run" &&
        (d["run"] as { by: string }).by === "site" &&
        (d["run"] as { trigger: string }).trigger === "run",
    ),
  ).toBe(true);
  expect(runs.every((d) => d["code"] === 'echo "run"')).toBe(true);
  // While it streams: cleared, then the greeting; finally the greeting and the output.
  expect(runs.map((d) => [d["final"], (d["items"] as unknown[]).length])).toEqual([
    [false, 0],
    [false, 1],
    [true, 2],
  ]);
  expect(runs.at(-1)?.["status"]).toBe("ok");
  expect(((runs.at(-1)?.["items"] ?? []) as { kind: string }[]).map((i) => i.kind)).toEqual([
    "text/plain",
    "text/x-ansi",
  ]);

  const states = (await events(page, "a", "playground-state")).map((e) => e.detail["engine"]);
  expect(states[0]).toBe("idle");
  expect(states).toContain("loading");
  expect(states.at(-1)).toBe("ready");
  // b shares the engine, and says so.
  await expect
    .poll(async () => (await events(page, "b", "playground-state")).at(-1)?.detail["engine"])
    .toBe("ready");

  // The reader's edit in a produces the change-triggered output, as "auto".
  await page.locator("#a .cm-content").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("!");
  await expect
    .poll(async () =>
      (await events(page, "a", "playground-items")).some(
        (e) =>
          e.detail["output"] === "lines" && e.detail["final"] && e.detail["code"] === 'echo "run"!',
      ),
    )
    .toBe(true);
  const lines = (await events(page, "a", "playground-items")).filter(
    (e) => e.detail["output"] === "lines",
  );
  expect(
    lines.every((e) => {
      const run = e.detail["run"] as { by: string; trigger: string };
      return run.by === "auto" && run.trigger === "change";
    }),
  ).toBe(true);
  expect(lines.at(-1)?.detail["code"]).toBe('echo "run"!');

  // b got the same edit, remotely: no output of its own.
  await expect(page.locator("#b .cm-content")).toHaveText('echo "run"!');
  await page.waitForTimeout(1200);
  expect(await events(page, "b", "playground-items")).toEqual([]);
});

test("a button sends its own action's args, though actions share an id", async ({ page }) => {
  await openPage(page, `${FULL}/host.html`);
  await make(page, [{ id: "a", code: 'echo "act"' }]);
  await page.evaluate(() => {
    const out = document.createElement("paidia-output");
    out.id = "o";
    out.setAttribute("for", "a");
    out.setAttribute("output", "rich");
    document.querySelector("main")?.append(out);
  });
  type El = HTMLElement & { run(o: string): Promise<unknown> };
  await page.evaluate(() => (document.getElementById("a") as El).run("rich"));
  const buttons = page.locator("#o .pg-actions > .pg-action");
  await expect(buttons).toHaveCount(2);
  await expect(buttons.first()).toBeEnabled();
  await page.evaluate(() => {
    const w = window as unknown as { acted: unknown[] };
    w.acted = [];
    const model = (document.getElementById("a") as HTMLElement & { playground: { act: unknown } })
      .playground;
    model.act = ({ action, args }: { action: string; args: unknown }) => {
      w.acted.push([action, args]);
      return Promise.resolve();
    };
  });
  await buttons.nth(1).click();
  await buttons.first().click();
  expect(await page.evaluate(() => (window as unknown as { acted: unknown[] }).acted)).toEqual([
    ["apply", 2],
    ["apply", 1],
  ]);
});

test("seeded outputs show before and after loading, inert, with no event", async ({ page }) => {
  await openPage(page, `${FULL}/host.html`);
  const stored = [
    { kind: "text/plain", data: "stored before" },
    {
      id: "s",
      kind: "text/plain",
      data: "a button",
      ref: "r1",
      actions: [{ id: "go", title: "Go" }],
    },
    { kind: "text/plain", data: 42 },
  ];
  await make(page, [
    {
      id: "a",
      code: 'echo "seed"',
      seeds: [
        ["run", stored],
        ["missing", [{ kind: "text/plain", data: "ignored" }]],
      ],
    },
  ]);
  const output = page.locator("#a .pg-output");
  await expect(output).toContainText("stored before");
  // An invalid item (data not a string) is dropped; buttons are off.
  await expect(output.locator(".pg-item")).toHaveCount(2);
  await expect(output.locator(".pg-action")).toBeDisabled();
  expect(await page.locator("iframe").count()).toBe(0);

  // Again, once loaded: it replaces what the output shows.
  await page.evaluate(async () => {
    const el = document.getElementById("a") as HTMLElement & {
      ready: Promise<{ seed(snapshot: unknown): void }>;
    };
    (await el.ready).seed({
      snapshot: 1,
      output: "run",
      language: "echo",
      items: [{ kind: "text/plain", data: "stored after" }],
      status: "ok",
    });
  });
  await expect(output).toContainText("stored after");
  await expect(output).not.toContainText("stored before");
  expect(await events(page, "a", "playground-items")).toEqual([]);
  // Nothing ran: no engine.
  expect(await page.locator("iframe").count()).toBe(0);

  // A run replaces the seeded items.
  await page.locator("#a .pg-run").click();
  await expect(output).toContainText('echo "seed"');
  await expect(output).not.toContainText("stored after");
});

test("reset, a share link, outputs and output() read and reset an element", async ({ page }) => {
  await openPage(page, `${FULL}/host.html`);
  await make(page, [{ id: "a", code: 'echo "m"' }]);
  await expect(page.locator("#a .cm-content")).toHaveText('echo "m"');
  type El = HTMLElement & {
    run(o?: string): Promise<void>;
    reset(): Promise<void>;
    ready: Promise<{
      feature(name: "share"): Promise<{ shareLink(): Promise<string> }>;
      outputs: { id: string }[];
      output(o: string): { items: { kind: string }[]; status: string };
    }>;
  };
  const read = () =>
    page.evaluate(async () => {
      const pg = await (document.getElementById("a") as El).ready;
      return {
        outputs: pg.outputs.map((o) => o.id),
        kinds: pg.output("run").items.map((i) => i.kind),
        status: pg.output("run").status,
      };
    });
  await expect
    .poll(async () => (await read()).outputs)
    .toEqual(["run", "lines", "graph", "rich", "session", "check"]);
  expect((await read()).status).toBe("idle");
  await page.evaluate(() => (document.getElementById("a") as El).run());
  expect(await read()).toMatchObject({ kinds: ["text/plain", "text/x-ansi"], status: "ok" });

  // A share link names the element's `id` and pre-fills it with the code.
  const link = await page.evaluate(async () => {
    const pg = await (document.getElementById("a") as El).ready;
    return (await pg.feature("share")).shareLink();
  });
  expect(link).toMatch(/#pg\.a=[A-Za-z0-9_-]+$/);

  // Reset: the page's own text (`defaultValue`), not what the site wrote to `value`; no outputs.
  await page.locator("#a .cm-content").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(" more");
  await page.evaluate(() => (document.getElementById("a") as El).reset());
  await expect(page.locator("#a .cm-content")).toHaveText("from the text");
  expect(await read()).toMatchObject({ kinds: [], status: "idle" });
});

test("activate() starts the engine and the editor's language server, and runs nothing (D54)", async ({
  page,
}) => {
  await openPage(page, `${FULL}/host.html`);
  // Called before the element connects: it waits for it.
  const done = page.evaluate(async () => {
    const el = document.createElement("paidia-playground") as HTMLElement & {
      activate(): Promise<void>;
      value: string;
    };
    el.id = "act";
    el.setAttribute("language", "echo");
    el.setAttribute("base", "/");
    el.value = 'echo "a"\n!wrong';
    const states: string[] = [];
    const items: unknown[] = [];
    el.addEventListener("playground-state", (e) => states.push((e as CustomEvent).detail.engine));
    el.addEventListener("playground-items", (e) => items.push((e as CustomEvent).detail));
    const activated = el.activate();
    document.querySelector("main")?.append(el);
    await activated;
    return { states, items };
  });
  const { states, items } = await done;
  expect(states).toContain("loading");
  expect(states.at(-1)).toBe("ready");
  expect(items).toEqual([]);
  // The language server answers at once: the error line is underlined, and nothing ran.
  await expect(page.locator("#act .cm-lintRange-error")).toHaveCount(1);
  await expect(page.locator("#act .pg-output .pg-item")).toHaveCount(0);
});

test("runs under a nested base, from a directory built with compact and precompress (D257)", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const id = "lambda-template-rust";
  test.skip(!hasPackage(id), `the ${id} package is not in the e2e directory (PLAYGROUND_PACKAGES)`);
  await openPage(page, `${FULL}/nested.html`);
  const outputs = { nested: 'echo "nested"', compact: "λx. x" };
  for (const [name, text] of Object.entries(outputs))
    await test.step(name, async () => {
      const el = page.locator(`#${name}`);
      await expect(el.locator(".pg-run")).toHaveText(/^Run \(\d+ (B|kB)\)$/);
      await el.locator(".pg-run").click();
      await expect(el.locator(".pg-output")).toContainText(text);
    });
  const base = `${FULL}/chat/paidia/`;
  const get = async (path: string) => page.request.get(base + path);
  expect((await get("index.json.br")).ok()).toBe(true);
  // What ran there is a WebAssembly file that is stored as a gzip stream, and has no other beside it.
  const { packages } = (await (await get("index.json")).json()) as DirectoryIndex;
  const path = packages.find((entry) => entry.id === id)?.path;
  const manifest = (await (await get(`${path}manifest.json`)).json()) as Manifest;
  const files = manifest.workers.flatMap((w) => w.variants.flatMap((v) => v.files));
  const wasm = files.find((file) => file.path.endsWith(".wasm"));
  expect(wasm?.encoding).toBe("gzip");
  expect((await get(`blobs/${wasm?.hash}.wasm`)).ok()).toBe(true);
  expect((await get(`blobs/${wasm?.hash}.wasm.br`)).status()).toBe(404);
});
