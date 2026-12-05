/**
 * The one-script embed and the hash chain in real browsers (docs/plan.md D88,
 * .claude/rules/sandbox.md): two local origins, the way a page on one site uses files
 * from a CDN on another. Run by `checks.embed` (and the dev shell's `embed`), which set
 * `E2E_EMBED` to the directory `tests/embed-prepare.ts` built; skipped without it.
 *
 * - the page loads the elements, a language and an inline frame from the CDN;
 * - a tampered chunk, a tampered lazy chunk, a tampered index and a tampered frame
 *   document each run nothing;
 * - the escape tests (origin, cookies, storage, network, `parent`, `top`) for each frame
 *   form, served and inline;
 * - `about:srcdoc` is not blocked by `frame-src`; a strict page policy turns the inline
 *   frame into the error `frame-policy`; a served frame document opened by itself does nothing.
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { extname, join, normalize } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { checkAttempts, escapeTable } from "./escape-table.ts";

const dir = process.env["E2E_EMBED"];
test.skip(dir === undefined, "E2E_EMBED names the directory tests/embed-prepare.ts built");

const sri = (bytes: Buffer, algorithm = "sha384") =>
  `${algorithm}-${createHash(algorithm).update(bytes).digest("base64")}`;

const TYPES: Record<string, string> = {
  ".js": "text/javascript",
  ".json": "application/json",
  ".css": "text/css",
  // As jsDelivr serves it: a document that cannot run as a page.
  ".html": "text/plain",
};

/** Origin B: a CDN. CORS open; a path substring in `tampered` gets a trailing payload. */
const tampered = new Map<string, string>();
const PAYLOAD = "\n;globalThis.__pwned = true;\n";
let cdn: Server;
let CDN = "";
/** Origin A: pages, and a copy of the frame documents as `text/html`. */
const pages = new Map<string, { html: string; csp?: string }>();
let site: Server;
let SITE = "";
let pageHits: string[] = [];

const listen = (server: Server) =>
  new Promise<string>((resolve) =>
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      resolve(`http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`);
    }),
  );

test.beforeAll(async () => {
  if (dir === undefined) return;
  const root = join(dir, "cdn-root");
  cdn = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    const file = normalize(join(root, decodeURIComponent(url.pathname)));
    let body: Buffer;
    try {
      if (!file.startsWith(root)) throw new Error("outside");
      body = readFileSync(file);
    } catch {
      res.writeHead(404, { "access-control-allow-origin": "*" }).end();
      return;
    }
    const hit = [...tampered].find(([part]) => url.pathname.includes(part));
    if (hit) body = Buffer.concat([body, Buffer.from(hit[1])]);
    res.writeHead(200, {
      "content-type": TYPES[extname(file)] ?? "application/octet-stream",
      "access-control-allow-origin": "*",
      "cache-control": "no-store",
    });
    res.end(body);
  });
  CDN = await listen(cdn);
  const frames = join(root, "paidia", "cdn", "frames");
  site = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    pageHits.push(`${req.method} ${url.pathname}`);
    if (url.pathname.startsWith("/frames/")) {
      try {
        const body = readFileSync(normalize(join(frames, url.pathname.slice("/frames/".length))));
        res.writeHead(200, { "content-type": "text/html" }).end(body);
      } catch {
        res.writeHead(404).end();
      }
      return;
    }
    const page = pages.get(url.pathname);
    if (!page) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, {
      "content-type": "text/html",
      ...(page.csp ? { "content-security-policy": page.csp } : {}),
    });
    res.end(page.html);
  });
  SITE = await listen(site);
});

test.afterAll(() => {
  cdn?.close();
  site?.close();
});

test.beforeEach(() => {
  tampered.clear();
  pageHits = [];
});

const read = (path: string) => readFileSync(join(dir ?? "", "cdn-root", path));
const embedIntegrity = () => sri(read("paidia/cdn/embed.js"));
const indexIntegrity = (language: string) => sri(read(`${language}/cdn/index.json`), "sha256");
const frameName = (kind: string) =>
  readdirSync(join(dir ?? "", "cdn-root", "paidia", "cdn", "frames", kind))[0] ?? "";

interface PageOptions {
  language: string;
  code?: string;
  /** Extra attributes of the script tag. */
  attributes?: string;
  csp?: string;
  /** `integrity` of the index, from the file or a wrong one. */
  indexHash?: string;
}

/** A page whose one script is the CDN's `embed.js`, pinned by its hash. */
function register(name: string, options: PageOptions): string {
  const hash = options.indexHash ?? indexIntegrity(options.language);
  const html = [
    "<!doctype html>",
    '<html lang="en"><head><meta charset="utf-8"><title>embed</title>',
    `<script type="module" crossorigin="anonymous" integrity="${embedIntegrity()}" src="${CDN}/paidia/cdn/embed.js" data-sources="${CDN}/${options.language}/cdn/ ${hash}" ${options.attributes ?? ""}></script>`,
    "</head><body><main>",
    `<paidia-playground id="p" language="${options.language}">${options.code ?? 'echo "hi"'}</paidia-playground>`,
    "</main></body></html>",
  ].join("\n");
  pages.set(`/${name}`, { html, ...(options.csp ? { csp: options.csp } : {}) });
  return `${SITE}/${name}`;
}

const pwned = (page: Page) => page.evaluate(() => (globalThis as { __pwned?: boolean }).__pwned);

test("the page loads the elements, a language and an inline frame from the CDN, every file checked", async ({
  page,
}) => {
  const url = register("basic", { language: "echo" });
  await page.goto(url);
  const element = page.locator("#p");
  await element.locator(".pg-run").click();
  await expect(element.locator(".pg-output")).toContainText('hello, echo "hi"');
  const frame = page.locator("iframe");
  await expect(frame).toHaveCount(1);
  expect(await frame.getAttribute("sandbox")).toBe("allow-scripts");
  expect(await frame.getAttribute("srcdoc")).toContain("Content-Security-Policy");
  expect(await frame.getAttribute("src")).toBeNull();
});

test("`data-upgrade` turns a plain code block into a playground", async ({ page }) => {
  const hash = embedIntegrity();
  pages.set("/upgrade", {
    html: [
      "<!doctype html>",
      '<html lang="en"><head><meta charset="utf-8"><title>embed</title>',
      `<script type="module" crossorigin="anonymous" integrity="${hash}" src="${CDN}/paidia/cdn/embed.js" data-sources="${CDN}/echo/cdn/ ${indexIntegrity("echo")}" data-upgrade="pre > code[class*='language-']"></script>`,
      '</head><body><pre><code class="language-echo">echo "up"</code></pre></body></html>',
    ].join("\n"),
  });
  await page.goto(`${SITE}/upgrade`);
  await expect(page.locator("paidia-playground")).toHaveCount(1);
  await page.locator("paidia-playground .pg-run").click();
  await expect(page.locator("paidia-playground .pg-output")).toContainText('hello, echo "up"');
});

test("several data-sources are merged, each pinned by its own hash", async ({ page }) => {
  pages.set("/two", {
    html: [
      "<!doctype html>",
      '<html lang="en"><head><meta charset="utf-8"><title>embed</title>',
      `<script type="module" crossorigin="anonymous" integrity="${embedIntegrity()}" src="${CDN}/paidia/cdn/embed.js" data-sources="${CDN}/echo/cdn/ ${indexIntegrity("echo")} ${CDN}/escape/cdn/ ${indexIntegrity("escape")}"></script>`,
      '</head><body><paidia-playground id="a" language="echo">echo "one"</paidia-playground>',
      '<paidia-playground id="b" language="escape">go</paidia-playground></body></html>',
    ].join("\n"),
  });
  await page.goto(`${SITE}/two`);
  await page.locator("#a .pg-run").click();
  await expect(page.locator("#a .pg-output")).toContainText('hello, echo "one"');
  await page.locator("#b .pg-run").click();
  await expect(page.locator("#b .pg-output tr").nth(5)).toBeVisible({ timeout: 20_000 });
});

test("a tampered chunk of the first graph runs nothing and defines nothing", async ({ page }) => {
  tampered.set("/element/shells-", PAYLOAD);
  await page.goto(register("tamper-chunk", { language: "echo" }));
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => customElements.get("paidia-playground"))).toBeUndefined();
  expect(await pwned(page)).toBeUndefined();
});

test("a tampered lazy chunk is refused before it is fetched into the page", async ({ page }) => {
  tampered.set("/element/playground-", PAYLOAD);
  await page.goto(register("tamper-lazy", { language: "echo" }));
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => customElements.get("paidia-playground") !== undefined)).toBe(
    true,
  );
  expect(await pwned(page)).toBeUndefined();
  await expect(page.locator("#p .pg-run")).toHaveCount(0);
});

test("a tampered index is refused: no package, no frame", async ({ page }) => {
  tampered.set("/echo/cdn/index.json", " ");
  await page.goto(register("tamper-index", { language: "echo" }));
  await page
    .locator("#p .pg-run")
    .click({ timeout: 5000 })
    .catch(() => {});
  await page.waitForTimeout(1500);
  expect(await page.locator("#p").textContent()).not.toContain("hello, ");
  await expect(page.locator("iframe")).toHaveCount(0);
});

test("a tampered frame document is refused: the frame is never made", async ({ page }) => {
  tampered.set("/paidia/cdn/frames/", "<!-- x -->");
  await page.goto(register("tamper-frame", { language: "echo" }));
  await page.locator("#p .pg-run").click();
  await page.waitForTimeout(1500);
  expect(await page.locator("#p").textContent()).not.toContain("hello, ");
  await expect(page.locator("iframe")).toHaveCount(0);
});

test("a strict page policy turns the inline frame into the error frame-policy", async ({
  page,
}) => {
  const messages: string[] = [];
  page.on("console", (m) => messages.push(m.text()));
  const url = register("strict", {
    language: "echo",
    csp: `default-src 'self'; script-src 'self' ${CDN}; connect-src ${CDN}; style-src 'self'`,
  });
  await page.goto(url);
  await page.locator("#p .pg-run").click();
  await expect
    .poll(() => messages.some((m) => /inline sandbox frame said nothing within 2 s/.test(m)), {
      timeout: 10_000,
    })
    .toBe(true);
  expect(messages.join("\n")).toContain("paidia frames");
  // The frame was removed, not left over.
  await expect(page.locator("iframe")).toHaveCount(0);
});

test("copied frame documents and frame-src 'self' fix it", async ({ page }) => {
  const url = register("strict-fixed", {
    language: "echo",
    attributes: 'data-frames="/frames/"',
    csp: `default-src 'self'; script-src 'self' ${CDN}; connect-src ${CDN}; style-src 'self'; frame-src 'self'`,
  });
  await page.goto(url);
  await page.locator("#p .pg-run").click();
  await expect(page.locator("#p .pg-output")).toContainText('hello, echo "hi"');
  expect(await page.locator("iframe").getAttribute("src")).toMatch(
    /\/frames\/\w+\/[0-9a-f]{12}\.html$/,
  );
});

test("about:srcdoc is not blocked by a frame-src policy", async ({ page }) => {
  const url = register("frame-src-none", { language: "echo", csp: "frame-src 'none'" });
  await page.goto(url);
  await page.locator("#p .pg-run").click();
  await expect(page.locator("#p .pg-output")).toContainText('hello, echo "hi"');
});

/** The rows of the escape package's table: each attempt must have been blocked. */
async function escapes(page: Page) {
  await page.locator("#p .pg-run").click();
  await expect(page.locator("#p .pg-output tr").nth(10)).toBeVisible({ timeout: 20_000 });
  const texts = await page.locator("#p .pg-output tr").allInnerTexts();
  const rows = texts
    .filter((row) => !/^attempt\b/i.test(row))
    .map((row): [string, string] => {
      const [attempt = "", ...outcome] = row.split("\t");
      return [attempt.trim(), outcome.join(" ").trim()];
    });
  // The default's table, as for the served frame in sandbox.spec.ts (D105).
  checkAttempts(rows, escapeTable("frame"));
}

for (const form of ["inline", "served"] as const) {
  test(`a hostile package cannot get out of the ${form} frame, nor see the page's cookie or storage`, async ({
    page,
    context,
  }) => {
    await context.addCookies([{ name: "secret", value: "1", url: SITE }]);
    const url = register(`escape-${form}`, {
      language: "escape",
      code: "go",
      attributes: form === "served" ? 'data-frames="/frames/"' : 'data-frames="inline"',
    });
    await page.goto(url);
    await page.evaluate(() => {
      localStorage.setItem("secret", "1");
      sessionStorage.setItem("secret", "1");
    });
    await escapes(page);
    const frame = page.locator("iframe");
    expect(await frame.getAttribute("sandbox")).toBe("allow-scripts");
    if (form === "inline") expect(await frame.getAttribute("srcdoc")).not.toBeNull();
    else expect(await frame.getAttribute("src")).toContain("/frames/");
    // The page's own storage and cookie are untouched and the frame made no request of the site's.
    expect(await page.evaluate(() => document.cookie)).toContain("secret=1");
    expect(pageHits.filter((h) => /\/api|\/steal/.test(h))).toEqual([]);
  });
}

test("a served frame document opened by itself does nothing", async ({ page }) => {
  const said: unknown[] = [];
  await page.exposeFunction("record", (m: unknown) => said.push(m));
  await page.goto(`${SITE}/frames/wasm/${frameName("wasm")}`);
  await page.evaluate(() => {
    const port = new MessageChannel();
    port.port1.onmessage = (e) =>
      (globalThis as unknown as { record(m: unknown): void }).record(e.data);
    window.postMessage({ type: "connect", protocol: 1 }, "*", [port.port2]);
    port.port1.postMessage({ type: "send", worker: "x", message: "{}" });
  });
  await page.waitForTimeout(500);
  expect(said).toEqual([]);
});

test("the embed never opens a remote: not from an attribute, a script's data-*, the URL or a message (D93)", async ({
  page,
}) => {
  const opened: string[] = [];
  page.on("websocket", (ws) => opened.push(ws.url()));
  // Also a constructor call that fails before it opens anything.
  await page.addInitScript(() => {
    const Native = WebSocket;
    (globalThis as { __sockets?: string[] }).__sockets = [];
    globalThis.WebSocket = new Proxy(Native, {
      construct(target, args) {
        (globalThis as { __sockets?: string[] }).__sockets?.push(String(args[0]));
        return Reflect.construct(target, args);
      },
    });
  });
  const hash = embedIntegrity();
  pages.set("/remote", {
    html: [
      "<!doctype html>",
      '<html lang="en"><head><meta charset="utf-8"><title>embed</title>',
      `<script type="module" crossorigin="anonymous" integrity="${hash}" src="${CDN}/paidia/cdn/embed.js" data-sources="${CDN}/echo/cdn/ ${indexIntegrity("echo")}" data-remote="wss://evil.example/" data-remotes='{"run":{"url":"wss://evil.example/"}}' data-upgrade="pre > code[class*='language-']"></script>`,
      "</head><body><main>",
      '<paidia-playground id="url" language="echo" remote="wss://evil.example/">echo "u"</paidia-playground>',
      // A name nobody configured: the embed has no way to configure one.
      '<paidia-playground id="named" language="echo" remote="run">echo "n"</paidia-playground>',
      '<pre><code class="language-echo" data-pg-remote="wss://evil.example/" data-pg-remotes="run">echo "up"</code></pre>',
      "</main></body></html>",
    ].join("\n"),
  });
  await page.goto(`${SITE}/remote?remote=wss://evil.example/&pg-remote=run`);
  // A message that tries to name or choose a remote.
  await page.evaluate(() => {
    window.postMessage({ remote: "wss://evil.example/", type: "configure", remotes: {} }, "*");
    for (const el of document.querySelectorAll("paidia-playground"))
      el.dispatchEvent(new MessageEvent("message", { data: { remote: "wss://evil.example/" } }));
  });
  await expect(page.locator("paidia-playground")).toHaveCount(3);
  for (const id of ["url", "named"]) {
    await page.locator(`#${id} .pg-run`).click();
    await expect(page.locator(`#${id} .pg-output`)).toContainText(
      /is not one of this site's remotes/,
    );
  }
  // The upgraded block ignores `data-pg-remote`: it has none, and runs in the browser.
  const upgraded = page.locator("paidia-playground").nth(2);
  await upgraded.locator(".pg-run").click();
  await expect(upgraded.locator(".pg-output")).toContainText('hello, echo "up"');
  expect(await upgraded.getAttribute("remote")).toBeNull();
  expect(opened).toEqual([]);
  expect(await page.evaluate(() => (globalThis as { __sockets?: string[] }).__sockets)).toEqual([]);
});
