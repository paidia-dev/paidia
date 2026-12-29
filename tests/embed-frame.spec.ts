/**
 * The framed embed in real browsers (docs/plan.md D101): a page on one origin frames the
 * `embed/` page of a playgrounds directory on another, through `embedFrame()`. Run by
 * `checks.embed` (and the dev shell's `embed`), which set `E2E_EMBED` to the directory
 * `tests/embed-prepare.ts` built; skipped without it. Three origins: the framing page's (A), the
 * playgrounds' (B, the directory at `/play/` with its headers, the page framable by A alone) and
 * another (C).
 *
 * - the client pins the page, and calls, events and the frame's attributes are as documented;
 * - the parent's `run()` is refused until the reader pressed Run in the frame, with no code in the
 *   address too;
 * - Copy works in the frame, and the program's own frame may not write to the clipboard;
 * - a message from another window, one from the parent's window with another origin after the
 *   first, and each wrong shape: nothing happens, on either side;
 * - the page takes no remote, base or other key it does not know from its fragment, and says in the
 *   frame which known one is wrong;
 * - the frame takes the height of what it shows, up to a bound, unless the framing page says no;
 * - its header names A in `frame-ancestors`: C cannot frame it;
 * - a framing page with an opaque origin (a `data:` frame) gets one warning, and no error;
 * - the escape package's attempts, from a frame of the embed page, come to the default's table.
 */
import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { join } from "node:path";
import { expect, type Frame, type Page, test } from "@playwright/test";
import { serveDirectory, toNodeHandler } from "../packages/serve/index.ts";
import { checkAttempts, escapeTable } from "./escape-table.ts";
import { pixelAt } from "./pixel.ts";
import { openPage } from "./sites.ts";

const dir = process.env["E2E_EMBED"];
test.skip(dir === undefined, "E2E_EMBED names the directory tests/embed-prepare.ts built");

const listen = (server: Server) =>
  new Promise<string>((resolve) =>
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      resolve(`http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`);
    }),
  );

const servers: Server[] = [];
let A = "";
let B = "";
let C = "";
/** The embed page on B. */
let PAGE = "";
/** Requests B answered, by path. */
let playHits: string[] = [];

/**
 * A framing page's server: `/` loads `/client.js` (the CDN's `embed-frame.js`) and exposes
 * `embedFrame` as `window.embedFrame`; `/sibling` is a frame that posts what its fragment says
 * to its parent and to the parent's first frame.
 */
function framingServer(client: string): Server {
  const files: Record<string, [string, string]> = {
    "/": [
      "text/html",
      '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>host</title><script type="module" src="/host.js"></script></head><body><main id="here"></main></body></html>',
    ],
    "/host.js": [
      "text/javascript",
      'import { embedFrame, EmbedError } from "/client.js"; Object.assign(window, { embedFrame, EmbedError }); document.body.dataset.ready = "1";',
    ],
    "/client.js": ["text/javascript", client],
    "/sibling": [
      "text/html",
      '<!doctype html><html><head><meta charset="utf-8"><title>sibling</title><script type="module" src="/sibling.js"></script></head><body></body></html>',
    ],
    "/sibling.js": [
      "text/javascript",
      [
        "const { toPage, toParent } = JSON.parse(decodeURIComponent(location.hash.slice(1)));",
        'for (const m of toPage) parent.frames[0].postMessage(m, "*");',
        'for (const m of toParent) parent.postMessage(m, "*");',
        'document.title = "sent";',
      ].join("\n"),
    ],
  };
  return createServer((req, res) => {
    const file = files[new URL(req.url ?? "/", "http://x").pathname];
    // A `data:` frame's module requests are cross-origin: an opaque origin is no `A`.
    if (file === undefined) res.writeHead(404).end();
    else
      res
        .writeHead(200, { "content-type": file[0], "access-control-allow-origin": "*" })
        .end(file[1]);
  });
}

test.beforeAll(async () => {
  if (dir === undefined) return;
  const client = readFileSync(join(dir, "cdn-root", "paidia", "cdn", "embed-frame.js"), "utf8");
  const [a, c] = [framingServer(client), framingServer(client)];
  A = await listen(a);
  C = await listen(c);
  const handle = toNodeHandler(
    serveDirectory(join(dir, "site"), { base: "/play/", embedAncestors: A }),
  );
  // The same directory with no headers: a policy's `frame-ancestors` matches no opaque ancestor,
  // so only a page without one can be framed by a `data:` frame.
  const bare = toNodeHandler(serveDirectory(join(dir, "site"), { base: "/bare/", headers: false }));
  const b = createServer((req, res) => {
    const path = new URL(req.url ?? "/", "http://x").pathname;
    playHits.push(path);
    // A page that moved to another origin, whose page says ready as the embed page would.
    if (path === "/moved/") {
      const ready = { toPage: [], toParent: [{ type: "ready", id: 0, version: 1 }] };
      res.writeHead(302, { location: `${C}/sibling#${encodeURIComponent(JSON.stringify(ready))}` });
      res.end();
      return;
    }
    if (path.startsWith("/bare/")) bare(req, res);
    else handle(req, res);
  });
  B = await listen(b);
  PAGE = `${B}/play/embed/`;
  servers.push(a, b, c);
});

test.afterAll(() => {
  for (const server of servers) server.close();
});

test.beforeEach(() => {
  playHits = [];
});

/** What a page and its frames log. */
function logged(page: Page): string[] {
  const messages: string[] = [];
  page.on("console", (m) => messages.push(m.text()));
  page.on("pageerror", (e) => messages.push(e.message));
  return messages;
}

/** An attacker's host: every request to it is recorded and refused. */
async function attacker(page: Page): Promise<string[]> {
  const hits: string[] = [];
  await page.route("https://evil.example/**", (route) => {
    hits.push(route.request().url());
    return route.abort();
  });
  return hits;
}

interface Options {
  language?: string;
  /** The program (default `echo "hi"`); `undefined`: the address has none. */
  code?: string | undefined;
  toolbar?: string;
  autoHeight?: boolean;
  maxHeight?: number;
}

/**
 * Origin A's page with one framed embed of `options` as `window.pg`, ready; each message the
 * frame's window posts is kept in `window.said`, each height it tells in
 * `window.heights`, and each other event in `window.events`.
 */
async function framed(page: Page, options: Options = {}): Promise<Frame> {
  await openPage(page, `${A}/`);
  await expect(page.locator("body[data-ready]")).toHaveCount(1);
  await page.evaluate(
    ([page, options]) => {
      const w = window as unknown as Record<string, unknown> & {
        embedFrame(t: string, o: object): EventTarget & { frame: HTMLIFrameElement };
      };
      w["said"] = [];
      w["events"] = [];
      w["heights"] = [];
      const pg = w.embedFrame("#here", { page, ...options });
      w["pg"] = pg;
      addEventListener("message", (e) => {
        if (e.source === pg.frame.contentWindow) (w["said"] as unknown[]).push(e.data);
      });
      pg.addEventListener("resize", (e) =>
        (w["heights"] as unknown[]).push((e as CustomEvent).detail),
      );
      for (const name of ["input", "output"])
        pg.addEventListener(name, (e) =>
          (w["events"] as unknown[]).push({ name, ...(e as CustomEvent).detail }),
        );
    },
    [PAGE, { language: "echo", code: 'echo "hi"', ...options }] as const,
  );
  return embedFrameOf(page);
}

async function embedFrameOf(page: Page): Promise<Frame> {
  await expect.poll(() => page.frames().some((f) => f.url().startsWith(PAGE))).toBe(true);
  return page.frames().find((f) => f.url().startsWith(PAGE)) as Frame;
}

/** `window.pg.<call>(...args)` on the framing page: its value, or `{ error: code }`. */
function call(page: Page, name: string, ...args: unknown[]): Promise<unknown> {
  return page.evaluate(
    async ([name, args]) => {
      const pg = (
        window as unknown as Record<string, Record<string, (...a: unknown[]) => unknown>>
      )["pg"];
      try {
        return await pg?.[name]?.(...args);
      } catch (error) {
        return { error: (error as { code?: string }).code ?? String(error) };
      }
    },
    [name, args] as const,
  );
}

const ready = (page: Page) =>
  page.evaluate(() => (window as unknown as { pg: { ready: Promise<void> } }).pg.ready);

test("embedFrame() frames the page without a sandbox attribute, its calls and events answered @cross-browser", async ({
  page,
}) => {
  const frame = await framed(page);
  await ready(page);
  const iframe = page.locator("#here iframe");
  expect(await iframe.getAttribute("sandbox")).toBeNull();
  expect(await iframe.getAttribute("allow")).toBeNull();
  expect(await iframe.getAttribute("title")).toBe("echo");
  expect(await iframe.getAttribute("src")).toBe(`${PAGE}#language=echo&code=echo+%22hi%22&lang=en`);
  // The page made the playground of the fragment, with no remote and Run and Stop.
  const element = frame.locator("paidia-playground");
  await expect(element).toHaveAttribute("remote", "off");
  await expect(element).toHaveAttribute("toolbar", "run stop");
  expect(await frame.evaluate(() => document.documentElement.lang)).toBe("en");
  // Light or dark as the framing page says of the iframe, again when that changes. In Chromium a scheme that
  // Playwright emulates goes before it.
  await page.emulateMedia({ colorScheme: null });
  for (const scheme of ["dark", "light"]) {
    await iframe.evaluate((node, scheme) => {
      node.style.colorScheme = scheme;
    }, scheme);
    await expect(frame.locator("html")).toHaveCSS("color-scheme", scheme);
  }
  expect(await call(page, "getCode")).toBe('echo "hi"');
  expect(await call(page, "setCode", 'echo "bye"')).toBeUndefined();
  expect(await call(page, "getCode")).toBe('echo "bye"');
  // The reader's edit is told; the parent's own `setCode` is not.
  expect(await page.evaluate(() => (window as unknown as { events: unknown[] }).events)).toEqual(
    [],
  );
  await frame.locator("paidia-playground .cm-content").click();
  await page.keyboard.press("End");
  await page.keyboard.type("!");
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { events: unknown[] }).events))
    .toEqual([{ name: "input", value: 'echo "bye"!' }]);
  // A wrong argument is a TypeError, and the client's bundle names no allow-same-origin.
  const client = readFileSync(
    join(dir ?? "", "cdn-root", "paidia", "cdn", "embed-frame.js"),
    "utf8",
  );
  expect(client).not.toContain("allow-same-origin");
  expect(
    await page.evaluate(() => {
      const w = window as unknown as { embedFrame(t: string, o: object): unknown };
      return ["#nowhere", "#here"].map((target) => {
        try {
          w.embedFrame(target, { page: "javascript:alert(1)", language: "echo" });
          return "made";
        } catch (error) {
          return (error as Error).name;
        }
      });
    }),
  ).toEqual(["TypeError", "TypeError"]);
});

test("the parent's run() of foreign code is refused until the reader pressed Run in the frame @cross-browser", async ({
  page,
}) => {
  const frame = await framed(page);
  await ready(page);
  expect(await call(page, "run")).toEqual({ error: "foreign-code" });
  await expect(frame.locator("paidia-playground .pg-output")).not.toContainText("hello");
  // The reader runs it: the page tells the output, and the parent may run it again.
  await frame.locator("paidia-playground .pg-run").click();
  await expect(frame.locator("paidia-playground .pg-output")).toContainText('hello, echo "hi"');
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { events: unknown[] }).events))
    .toContainEqual({ name: "output", output: "run", status: "ok" });
  expect(await call(page, "run")).toEqual({ outputs: { run: { status: "ok" } } });
  // One output by its id, as the element's `run(output)`.
  expect(await call(page, "run", "run")).toEqual({ outputs: { run: { status: "ok" } } });
  // New foreign code is refused again.
  await call(page, "setCode", 'echo "other"');
  expect(await call(page, "run")).toEqual({ error: "foreign-code" });
  // With no code in the address, neither the empty text nor what the reader types is the parent's to run.
  const empty = await framed(page, { code: undefined });
  await ready(page);
  expect(await call(page, "run")).toEqual({ error: "foreign-code" });
  await empty.locator("paidia-playground .cm-content").click();
  await page.keyboard.type("typed");
  expect(await call(page, "getCode")).toBe("typed");
  expect(await call(page, "run")).toEqual({ error: "foreign-code" });
  await empty.locator("paidia-playground .pg-run").click();
  await expect(empty.locator("paidia-playground .pg-output")).toContainText("hello, typed");
  expect(await call(page, "run")).toEqual({ outputs: { run: { status: "ok" } } });
});

test("Copy, in a toolbar that names it, copies from the frame @cross-browser", async ({
  page,
  context,
  browserName,
}) => {
  // Chromium with no window has nobody to grant it to; without `allow` on the frame it is refused still.
  if (browserName === "chromium") await context.grantPermissions(["clipboard-write"]);
  const frame = await framed(page, { toolbar: "run copy" });
  await ready(page);
  await frame.locator("paidia-playground [part~=copy]").click();
  await expect(frame.locator('paidia-playground .pg-sr[role="status"]')).toHaveText("Copied");
  // The page alone may write to the clipboard: the frame the program runs in may not.
  await frame.locator("paidia-playground .pg-run").click();
  await expect(frame.locator("paidia-playground .pg-output")).toContainText("hello");
  const allowed = (where: Frame) =>
    where.evaluate(() =>
      (
        document as unknown as { featurePolicy: { allowsFeature(name: string): boolean } }
      ).featurePolicy.allowsFeature("clipboard-write"),
    );
  if (browserName !== "chromium") return;
  expect(await allowed(frame)).toBe(true);
  for (const inner of frame.childFrames()) expect(await allowed(inner)).toBe(false);
  expect(frame.childFrames().length).toBeGreaterThan(0);
});

test("the frame is as high as what it shows, up to a bound, unless the page says no @cross-browser", async ({
  page,
}) => {
  /** The frame's height inside its border, and what its page scrolls. */
  const heights = async (frame: Frame) => ({
    frame: await page.locator("#here iframe").evaluate((f) => f.clientHeight),
    over: await frame.evaluate(() => {
      const root = document.documentElement;
      return root.scrollHeight - root.clientHeight;
    }),
  });
  const lines = Array.from({ length: 40 }, (_, i) => `line ${i}`).join("\n");
  const frame = await framed(page, { code: "one line" });
  await ready(page);
  await expect.poll(async () => (await heights(frame)).over).toBe(0);
  const low = (await heights(frame)).frame;
  // Of a box with a border, too: the height is that of the inside.
  await page.locator("#here iframe").evaluate((f) => {
    Object.assign((f as HTMLElement).style, { boxSizing: "border-box", border: "7px solid" });
  });
  await call(page, "setCode", lines);
  await expect.poll(async () => (await heights(frame)).frame).toBeGreaterThan(low + 500);
  await frame.locator("paidia-playground .pg-run").click();
  await expect(frame.locator("paidia-playground .pg-output")).toContainText("line 39");
  await expect.poll(async () => (await heights(frame)).over).toBe(0);
  // And lower again.
  await call(page, "setCode", "one line");
  await frame.locator("paidia-playground .pg-run").click();
  await expect.poll(async () => (await heights(frame)).frame).toBeLessThan(low + 100);
  // The site's bound: the frame's page scrolls.
  const bounded = await framed(page, { code: lines, maxHeight: 200 });
  await ready(page);
  await expect.poll(async () => (await heights(bounded)).frame).toBe(200);
  expect((await heights(bounded)).over).toBeGreaterThan(300);
  // Turned off, the height is told and not taken.
  const fixed = await framed(page, { code: lines, autoHeight: false });
  await ready(page);
  await expect
    .poll(() =>
      page.evaluate(() => (window as unknown as { heights: { height: number }[] }).heights.at(-1)),
    )
    .toEqual({ height: expect.any(Number) });
  expect((await heights(fixed)).frame).toBe(150);
});

test("a message from another window is ignored on both sides @cross-browser", async ({ page }) => {
  const messages = logged(page);
  await framed(page);
  await ready(page);
  // A sibling frame (C) posts calls to the embed page and a forged event and answer to the parent.
  const sent = {
    toPage: [
      { type: "setCode", id: 1, code: "pwned" },
      { type: "getCode", id: 2 },
    ],
    toParent: [
      { type: "event", id: 3, name: "input", detail: { value: "forged" } },
      { type: "ready", id: 0 },
    ],
  };
  await page.evaluate(
    (src) => {
      const sibling = document.createElement("iframe");
      sibling.src = src;
      document.body.append(sibling);
    },
    `${C}/sibling#${encodeURIComponent(JSON.stringify(sent))}`,
  );
  await expect
    .poll(() =>
      page
        .frames()
        .find((f) => f.url().startsWith(`${C}/sibling`))
        ?.title(),
    )
    .toBe("sent");
  expect(await call(page, "getCode")).toBe('echo "hi"');
  const events = await page.evaluate(() => (window as unknown as { events: unknown[] }).events);
  expect(events).toEqual([]);
  // Silently: another window's message is for someone else.
  expect(messages.filter((m) => /dropped/.test(m))).toEqual([]);
});

test("after the first, a message from the frame's or the parent's window with another origin is dropped @cross-browser", async ({
  page,
  browserName,
}) => {
  const messages = logged(page);
  const frame = await framed(page);
  await ready(page);
  // The page: what the browser would deliver were the parent's document of another origin. A
  // parent keeps its origin while it holds the frame, so the event is made in the frame; Firefox
  // takes no cross-origin window as a made event's `source`.
  if (browserName !== "firefox") {
    await frame.evaluate(() =>
      dispatchEvent(
        new MessageEvent("message", {
          data: { type: "setCode", id: 9, code: "pwned" },
          origin: "https://evil.example",
          source: window.parent,
        }),
      ),
    );
    expect(await call(page, "getCode")).toBe('echo "hi"');
    expect(messages).toContain(
      "embed page: dropped a message from another origin than the parent's first",
    );
  }
  // The client: its frame goes to another origin (C), whose page posts a forged event.
  const forged = {
    type: "event",
    id: 4,
    name: "input",
    detail: { value: "forged" },
  };
  await page.evaluate(
    (src) => {
      (window as unknown as { pg: { frame: HTMLIFrameElement } }).pg.frame.src = src;
    },
    `${C}/sibling#${encodeURIComponent(JSON.stringify({ toPage: [], toParent: [forged] }))}`,
  );
  await expect
    .poll(() =>
      page
        .frames()
        .find((f) => f.url().startsWith(`${C}/sibling`))
        ?.title(),
    )
    .toBe("sent");
  await expect
    .poll(() => messages)
    .toContain("embed-frame: dropped a message from another origin than the page's");
  expect(await page.evaluate(() => (window as unknown as { events: unknown[] }).events)).toEqual(
    [],
  );
});

test("a message of a wrong shape gets no answer and changes nothing @cross-browser", async ({
  page,
}) => {
  const messages = logged(page);
  await framed(page);
  await ready(page);
  const wrong: unknown[] = [
    "getCode",
    null,
    { type: "eval", id: 1, code: "x" },
    { type: "result", id: 2, value: 1 },
    { type: "setCode", id: 3, code: 5 },
    { type: "setCode", id: 4, code: "pwned", base: "https://evil.example/" },
    { type: "getCode", id: -5 },
    { type: "run" },
  ];
  await page.evaluate(
    ([wrong, origin]) => {
      const pg = (window as unknown as { pg: { frame: HTMLIFrameElement } }).pg;
      for (const message of wrong) pg.frame.contentWindow?.postMessage(message, origin);
      pg.frame.contentWindow?.postMessage({ type: "getCode", id: 777 }, origin);
    },
    [wrong, B] as const,
  );
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { said: { id: number }[] }).said))
    .toContainEqual({ type: "result", id: 777, value: 'echo "hi"' });
  // No answer but the handshake's and the last one.
  const said = await page.evaluate(
    () => (window as unknown as { said: { type: string; id: number }[] }).said,
  );
  expect(said.filter((m) => !["ready", "event"].includes(m.type)).map((m) => m.id)).toEqual([
    1, 777,
  ]);
  expect(messages.filter((m) => m.startsWith("embed page: dropped")).sort()).toEqual(
    [
      "embed page: dropped a message of no known type",
      "embed page: dropped a message of type result from the wrong side",
      "embed page: dropped a message of type setCode of the wrong shape",
      "embed page: dropped a message of type getCode of the wrong shape",
      "embed page: dropped a message of type run of the wrong shape",
    ].sort(),
  );
});

test("a framing page with an opaque origin gets one warning and no error; the page stays usable @cross-browser", async ({
  page,
}) => {
  const messages = logged(page);
  // In every frame: what nothing handled.
  await page.addInitScript(() =>
    addEventListener("unhandledrejection", (e) =>
      console.log(`unhandled rejection: ${String(e.reason)}`),
    ),
  );
  await openPage(page, `${A}/`);
  const bare = `${B}/bare/embed/`;
  // A `data:` frame: the opaque origin a sandboxed frame has too, but the frames in it are not
  // sandboxed with it, so the embed page loads.
  const framing = [
    '<!doctype html><html lang="en"><body><script type="module">',
    `import { embedFrame } from "${A}/client.js";`,
    `embedFrame(document.body, { page: "${bare}", language: "echo", code: 'echo "opaque"' });`,
    "</script></body></html>",
  ].join("");
  await page.evaluate(
    (src) => {
      const opaque = document.createElement("iframe");
      opaque.src = src;
      document.body.append(opaque);
    },
    `data:text/html,${encodeURIComponent(framing)}`,
  );
  await expect.poll(() => page.frames().some((f) => f.url().startsWith(bare))).toBe(true);
  const frame = page.frames().find((f) => f.url().startsWith(bare)) as Frame;
  // The handshake's call from the opaque parent is dropped, and the page says why, once.
  await expect
    .poll(() => messages.filter((m) => /opaque origin/.test(m)))
    .toEqual([expect.stringMatching(/^embed page: .*opaque origin/)]);
  // The reader edits and runs: the events the page would tell go nowhere, and throw nothing.
  const element = frame.locator("paidia-playground");
  await element.locator(".cm-content").click();
  await page.keyboard.press("End");
  await page.keyboard.type("!");
  await element.locator(".pg-run").click();
  await expect(element.locator(".pg-output")).toContainText('hello, echo "opaque"!');
  expect(messages.filter((m) => /opaque origin|unhandled|Error/.test(m))).toEqual([
    expect.stringMatching(/opaque origin/),
  ]);
});

test("the page leaves out a key it does not know, and says which known one is wrong @cross-browser", async ({
  page,
}) => {
  const messages = logged(page);
  const hits = await attacker(page);
  const others = "remote=https://evil.example/&base=https://evil.example/&zzz%0A%E2%80%AE=1";
  await openPage(page, `${PAGE}#language=echo&code=x&${others}`);
  const element = page.locator("paidia-playground");
  await element.locator(".pg-run").click();
  await expect(element.locator(".pg-output")).toContainText("hello, x");
  await expect(element).toHaveAttribute("remote", "off");
  expect(await element.getAttribute("base")).toBeNull();
  expect(messages.filter((m) => /left out/.test(m))).toEqual([
    'embed page: left out what this page does not take in its address: ["remote","base","zzz\\n\\u202e"]',
  ]);
  expect(hits).toEqual([]);
  // The look, by the keys it does know: Run alone, and the code as text. Reset, which has nothing to go
  // back to, is left out.
  await page.goto("about:blank");
  await openPage(page, `${PAGE}#language=echo&code=x&editor=none&toolbar=run+reset`);
  await expect(element.locator(".pg-toolbar button")).toHaveCount(1);
  await expect(element.locator(".pg-toolbar .pg-run")).toBeVisible();
  await expect(element.locator(".cm-editor")).toHaveCount(0);
  // The ground is the reader's scheme's.
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    const ground = Math.max(...(await pixelAt(page, 10, 700)));
    if (colorScheme === "dark") expect(ground).toBeLessThan(64);
    else expect(ground).toBe(255);
  }
  // Reset alone names nothing that is left: Run and Stop, not the element's default. And the ground is the address's.
  await page.goto("about:blank");
  await openPage(page, `${PAGE}#language=echo&code=x&toolbar=reset&color-scheme=light`);
  await expect(element.locator(".pg-toolbar .pg-run")).toBeVisible();
  expect(Math.max(...(await pixelAt(page, 10, 700)))).toBe(255);
  await expect(element.locator(".pg-toolbar .pg-reset")).toHaveCount(0);
  await page.goto("about:blank");
  await openPage(page, `${PAGE}#language=echo&code=x&toolbar=default+copy+-stop`);
  await expect(element).toHaveAttribute("toolbar", "run copy");
  // A new document: a change of the fragment alone loads none.
  await page.goto("about:blank");
  await openPage(page, `${PAGE}#language=echo&language=escape`);
  await expect(page.locator("body")).toHaveText(
    "No playground to show: the address of this frame gives “language” twice.",
  );
  await expect(element).toHaveCount(0);
});

test("a page that redirects to another origin fails ready and every call, with origin @cross-browser", async ({
  page,
}) => {
  await openPage(page, `${A}/`);
  await expect(page.locator("body[data-ready]")).toHaveCount(1);
  const codes = await page.evaluate(async (moved) => {
    const w = window as unknown as {
      embedFrame(t: string, o: object): { ready: Promise<void>; getCode(): Promise<string> };
    };
    const pg = w.embedFrame("#here", { page: moved, language: "echo" });
    const code = (p: Promise<unknown>) =>
      p.then(
        () => "resolved",
        (e: { code?: string }) => e.code,
      );
    return Promise.all([code(pg.ready), code(pg.getCode())]);
  }, `${B}/moved/`);
  expect(codes).toEqual(["origin", "origin"]);
});

test("its header lets the origin it names frame it, and no other @cross-browser", async ({
  page,
  request,
}) => {
  const response = await request.get(PAGE);
  const policy = response.headers()["content-security-policy"] ?? "";
  expect(policy).toMatch(new RegExp(`; frame-ancestors ${A}$`));
  expect(policy).not.toMatch(/unsafe|sandbox/);
  // On C, the browser refuses to show it: the page never says ready.
  await openPage(page, `${C}/`);
  await expect(page.locator("body[data-ready]")).toHaveCount(1);
  await page.evaluate((page) => {
    const w = window as unknown as { embedFrame(t: string, o: object): unknown; pg: unknown };
    w.pg = w.embedFrame("#here", { page, language: "echo" });
  }, PAGE);
  const answer = await page.evaluate(() =>
    Promise.race([
      (window as unknown as { pg: { ready: Promise<void> } }).pg.ready.then(() => "ready"),
      new Promise((resolve) => setTimeout(() => resolve("none"), 3000)),
    ]),
  );
  expect(answer).toBe("none");
});

test("a hostile package cannot get out of a frame of the embed page @cross-browser", async ({
  page,
  context,
}) => {
  await context.addCookies([
    { name: "secret", value: "1", url: A },
    { name: "secret", value: "1", url: B },
  ]);
  const frame = await framed(page, { language: "escape", code: "go" });
  await ready(page);
  await frame.locator("paidia-playground .pg-run").click();
  const output = frame.locator("paidia-playground .pg-output tr");
  await expect(output.nth(10)).toBeVisible({ timeout: 20_000 });
  const rows = (await output.allInnerTexts())
    .filter((row) => !/^attempt\b/i.test(row))
    .map((row): [string, string] => {
      const [attempt = "", ...outcome] = row.split("\t");
      return [attempt.trim(), outcome.join(" ").trim()];
    });
  // The default's table, as for a page of the site's own (D105).
  checkAttempts(rows, escapeTable("frame"));
  const inner = frame.locator("iframe");
  expect(await inner.getAttribute("sandbox")).toBe("allow-scripts");
  expect(playHits.filter((h) => /\/api|\/steal/.test(h))).toEqual([]);
});
