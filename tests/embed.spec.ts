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
 *   frame into the error `frame-policy`; a served frame document opened by itself does nothing;
 * - `embed.js` reads only its one tag in `<head>`: a second tag, a tag in the body, a `<base>`
 *   and a `data-frames` URL move nothing (an attacker's host, `evil.example`, gets no request);
 * - the loader's guard refuses a URL no table lists; two loaders share one map; a base that
 *   redirects is loaded from where it leads; a chunk moved by a redirect, `define.js` or one
 *   it imports, is refused before it runs; a `modulepreload` without the table's `integrity`
 *   stops the load (and what browsers do with one, measured).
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

/**
 * Origin B: a CDN. CORS open; a path substring in `tampered` gets a trailing payload; a path
 * that starts with a key of `redirects` is redirected to the value plus the rest; `/alias/` and
 * `/moved/` serve the files of `/paidia/` under another URL.
 */
const tampered = new Map<string, string>();
const redirects = new Map<string, string>();
const ALIASES = ["/alias/", "/moved/"];
const PAYLOAD = "\n;globalThis.__pwned = true;\n";
let cdn: Server;
let CDN = "";
/** Origin A: pages, their scripts, and a copy of the frame documents as `text/html`. */
const pages = new Map<string, { html: string; csp?: string }>();
const scripts = new Map<string, string>();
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
    const redirect = [...redirects].find(([from]) => url.pathname.startsWith(from));
    if (redirect) {
      const location = redirect[1] + url.pathname.slice(redirect[0].length);
      res.writeHead(302, { location, "access-control-allow-origin": "*" }).end();
      return;
    }
    const alias = ALIASES.find((a) => url.pathname.startsWith(a));
    const path = alias ? `/paidia/${url.pathname.slice(alias.length)}` : url.pathname;
    const file = normalize(join(root, decodeURIComponent(path)));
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
    // The CDN's files, as the site's own (a directory a relative `data-sources` names).
    if (url.pathname.startsWith("/cdn/")) {
      const file = normalize(join(root, url.pathname.slice("/cdn/".length)));
      try {
        if (!file.startsWith(root)) throw new Error("outside");
        const body = readFileSync(file);
        const type = extname(file) === ".html" ? "text/html" : TYPES[extname(file)];
        res.writeHead(200, { "content-type": type ?? "application/octet-stream" }).end(body);
      } catch {
        res.writeHead(404).end();
      }
      return;
    }
    // A copy of the loader, as a site that copies it serves it; and the site's own scripts.
    const script =
      url.pathname === "/loader.js"
        ? readFileSync(join(root, "paidia", "cdn", "element", "loader.js"), "utf8")
        : scripts.get(url.pathname);
    if (script !== undefined) {
      res.writeHead(200, { "content-type": "text/javascript" }).end(script);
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
  redirects.clear();
  pageHits = [];
});

/** An attacker's host: every request to it is recorded and refused. */
const EVIL = "https://evil.example";
async function attacker(page: Page): Promise<string[]> {
  const hits: string[] = [];
  await page.route(`${EVIL}/**`, (route) => {
    hits.push(route.request().url());
    return route.abort();
  });
  return hits;
}

/** What the page logs, and the errors it leaves uncaught. */
function logged(page: Page): string[] {
  const messages: string[] = [];
  page.on("console", (m) => messages.push(m.text()));
  page.on("pageerror", (e) => messages.push(e.message));
  return messages;
}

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

/** `embed.js`'s tag, pinned by its hash, with `attributes`. */
const embedTag = (attributes: string) =>
  `<script type="module" crossorigin="anonymous" integrity="${embedIntegrity()}" src="${CDN}/paidia/cdn/embed.js" ${attributes}></script>`;

/** A page of `head` and `body`, an echo playground last. */
function pageOf(name: string, head: string, body: string, csp?: string): string {
  const html = [
    "<!doctype html>",
    `<html lang="en"><head><meta charset="utf-8"><title>embed</title>${head}</head>`,
    `<body>${body}<main><paidia-playground id="p" language="echo">echo "hi"</paidia-playground></main></body></html>`,
  ].join("\n");
  pages.set(`/${name}`, { html, ...(csp ? { csp } : {}) });
  return `${SITE}/${name}`;
}

/**
 * A page whose own script loads the elements with a copy of the loader (`defineFrom`) and
 * configures the language's directory and the served copies of the frame documents: what a
 * site does where `embed.js`'s attributes do not reach. `elements` is the directory it loads
 * from; a refusal is logged as `site: <message>`.
 */
function siteScript(
  name: string,
  language: string,
  csp?: string,
  elements = `${CDN}/paidia/cdn/element/`,
): string {
  const chunks = sri(read("paidia/cdn/element/chunks.json"));
  scripts.set(
    `/${name}.js`,
    [
      'import { defineFrom } from "/loader.js";',
      "try {",
      `  const { configure } = await defineFrom("${elements}", { integrity: "${chunks}" });`,
      `  configure({ base: "${CDN}/${language}/cdn/", integrity: "${indexIntegrity(language)}", frames: "/frames/" });`,
      '} catch (error) { console.error("site: " + error.message); }',
    ].join("\n"),
  );
  const html = [
    "<!doctype html>",
    '<html lang="en"><head><meta charset="utf-8"><title>embed</title>',
    `<script type="module" src="/${name}.js"></script>`,
    "</head><body><main>",
    `<paidia-playground id="p" language="${language}">${language === "echo" ? 'echo "hi"' : "go"}</paidia-playground>`,
    "</main></body></html>",
  ].join("\n");
  pages.set(`/${name}`, { html, ...(csp ? { csp } : {}) });
  return `${SITE}/${name}`;
}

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

test("a page that enforces Trusted Types loads the files through the loader's policy and runs in a served frame", async ({
  page,
}) => {
  // The loader's script elements are a typed sink (D122). An inline frame inherits the page's
  // policy, which a worker cannot start under, so the page serves the frame documents.
  const violations: string[] = [];
  await page.addInitScript(() =>
    document.addEventListener("securitypolicyviolation", (event) =>
      (window as unknown as { __tt: string[] }).__tt.push(
        `${event.violatedDirective}: ${event.sample}`,
      ),
    ),
  );
  await page.addInitScript(() => {
    (window as unknown as { __tt: string[] }).__tt = [];
  });
  page.on("console", (m) => {
    if (/Trusted ?Types?|TrustedHTML|TrustedScript/i.test(m.text())) violations.push(m.text());
  });
  const url = siteScript(
    "trusted",
    "echo",
    "require-trusted-types-for 'script'; trusted-types paidia paidia-loader",
  );
  await page.goto(url);
  test.skip(
    !(await page.evaluate(() => "trustedTypes" in window)),
    "this browser has no Trusted Types",
  );
  const element = page.locator("#p");
  await element.locator(".pg-run").click();
  await expect(element.locator(".pg-output")).toContainText('hello, echo "hi"');
  expect(await page.locator("iframe").getAttribute("src")).toContain("/frames/");
  expect(await page.evaluate(() => (window as unknown as { __tt: string[] }).__tt)).toEqual([]);
  expect(violations, violations.join("\n")).toEqual([]);

  // An inline frame inherits the policy, and its worker cannot start under it: the run fails with the browser's message.
  const inline = register("trusted-inline", {
    language: "echo",
    csp: "require-trusted-types-for 'script'; trusted-types paidia paidia-loader",
  });
  await page.goto(inline);
  await page.locator("#p .pg-run").click();
  await expect(page.locator("#p .pg-output")).toContainText(/Trusted|Sink type|Worker|frame/i);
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

/** A file that `define.js` imports, from the table, and its hash. */
function firstImport(): { name: string; hash: string } {
  const { chunks } = JSON.parse(read("paidia/cdn/element/chunks.json").toString()) as {
    chunks: Record<string, { hash: string; imports: string[] }>;
  };
  const name = chunks["define.js"]?.imports[0] ?? "";
  return { name, hash: chunks[name]?.hash ?? "" };
}

test("a tampered chunk of the first graph runs nothing and defines nothing", async ({ page }) => {
  tampered.set(`/element/${firstImport().name}`, PAYLOAD);
  await page.goto(register("tamper-chunk", { language: "echo" }));
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => customElements.get("paidia-playground") === undefined)).toBe(
    true,
  );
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

test("copied frame documents and frame-src 'self' fix it, set by the site's own script", async ({
  page,
}) => {
  const url = siteScript(
    "strict-fixed",
    "echo",
    `default-src 'self'; script-src 'self' ${CDN}; connect-src ${CDN}; style-src 'self'; frame-src 'self'`,
  );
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
    const url =
      form === "served"
        ? siteScript("escape-served", "escape")
        : register("escape-inline", {
            language: "escape",
            code: "go",
            attributes: 'data-frames="inline"',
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

test("a second tag with embed.js's src configures nothing, wherever it is", async ({ page }) => {
  const messages = logged(page);
  const hits = await attacker(page);
  const planted = `<script type="module" src="${CDN}/paidia/cdn/embed.js" data-sources="${EVIL}/p/" data-frames="${EVIL}/f/"></script>`;
  await page.goto(
    pageOf(
      "second-tag",
      embedTag(`data-sources="${CDN}/echo/cdn/ ${indexIntegrity("echo")}"`),
      planted,
    ),
  );
  await expect
    .poll(() => messages.some((m) => /embed\.js: 2 scripts load .*nothing is configured/.test(m)))
    .toBe(true);
  await page.waitForTimeout(500);
  expect(hits).toEqual([]);
  await expect(page.locator("iframe")).toHaveCount(0);
});

test("embed.js's tag in the body configures nothing", async ({ page }) => {
  const messages = logged(page);
  const hits = await attacker(page);
  await page.goto(
    pageOf("body-tag", "", embedTag(`data-sources="${EVIL}/p/" data-frames="${EVIL}/f/"`)),
  );
  await expect
    .poll(() => messages.some((m) => /embed\.js: .* is not in <head>/.test(m)))
    .toBe(true);
  await page.waitForTimeout(500);
  expect(hits).toEqual([]);
});

test("a <base> in the body moves no source: they resolve against the page's address", async ({
  page,
}) => {
  const hits = await attacker(page);
  await page.goto(
    pageOf(
      "base",
      embedTag(`data-sources="/cdn/echo/cdn/ ${indexIntegrity("echo")}" data-frames="inline"`),
      `<base href="${EVIL}/">`,
    ),
  );
  expect(await page.evaluate(() => document.baseURI)).toBe(`${EVIL}/`);
  await page.locator("#p .pg-run").click();
  await expect(page.locator("#p .pg-output")).toContainText('hello, echo "hi"');
  expect(pageHits).toContain("GET /cdn/echo/cdn/index.json");
  expect(hits).toEqual([]);
});

for (const [what, frames] of Object.entries({
  "another host": `${EVIL}/f/`,
  "the page's own copies": "/frames/",
}))
  test(`data-frames naming ${what} is left out: the frame is inline`, async ({ page }) => {
    const messages = logged(page);
    const hits = await attacker(page);
    await page.goto(
      register(`frames-url-${frames.length}`, {
        language: "echo",
        attributes: `data-frames="${frames}"`,
      }),
    );
    await page.locator("#p .pg-run").click();
    await expect(page.locator("#p .pg-output")).toContainText('hello, echo "hi"');
    const frame = page.locator("iframe");
    expect(await frame.getAttribute("srcdoc")).not.toBeNull();
    expect(await frame.getAttribute("src")).toBeNull();
    expect(messages.some((m) => /data-frames is "inline" or "auto"/.test(m))).toBe(true);
    expect(pageHits.filter((h) => h.includes("/frames/"))).toEqual([]);
    expect(hits).toEqual([]);
  });

test("the guard refuses a lazy import of a URL no table lists, unless it is the page's own", async ({
  page,
}) => {
  await page.goto(register("guard", { language: "echo" }));
  await expect(page.locator("#p .pg-run")).toHaveCount(1);
  const outcomes = await page.evaluate(async (cdn) => {
    const guard = (globalThis as unknown as Record<symbol, (s: string, i: string) => unknown>)[
      Symbol.for("paidia.guard")
    ];
    const importer = `${cdn}/paidia/cdn/element/define.js`;
    const outcome = (value: unknown) =>
      Promise.resolve(value).then(
        () => "passed",
        (error: Error) => `refused: ${error.message}`,
      );
    return {
      unknown: await outcome(guard?.("./unknown.js", importer)),
      elsewhere: await outcome(guard?.("https://evil.example/x.js", importer)),
      redirected: await outcome(guard?.("./define.js", `${cdn}/moved/cdn/element/define.js`)),
      own: await outcome(guard?.("/own.js", location.href)),
    };
  }, CDN);
  expect(outcomes.unknown).toMatch(/^refused: .* is in no chunk table/);
  expect(outcomes.elsewhere).toMatch(/^refused/);
  expect(outcomes.redirected).toMatch(/^refused/);
  expect(outcomes.own).toBe("passed");
});

for (const tamper of [false, true])
  test(`two loaders on one page share one map: the second one's lazy chunk is ${tamper ? "refused when tampered" : "checked and runs"}`, async ({
    page,
  }) => {
    const messages = logged(page);
    if (tamper) tampered.set("/alias/cdn/element/upgrade-", PAYLOAD);
    const chunks = sri(read("paidia/cdn/element/chunks.json"));
    // embed.js's copy of the loader installs the guard; the site's copy loads the same files
    // under another URL and asks for a chunk the first copy's table never listed. That copy's kernel
    // does not start beside the first (D135); its files are still the guard's to check.
    scripts.set(
      "/second.js",
      [
        'import { defineFrom } from "/loader.js";',
        `await defineFrom("${CDN}/alias/cdn/element/", { integrity: "${chunks}" }).catch((error) => console.log(error.code));`,
        `const index = await import("${CDN}/alias/cdn/element/index.js");`,
        'try { await index.upgrade("pre > code.language-echo", { known: () => true }); console.log("site: upgraded"); }',
        'catch (error) { console.error("site: " + error.message); }',
      ].join("\n"),
    );
    await page.goto(
      pageOf(
        `two-loaders-${tamper}`,
        `${embedTag(`data-sources="${CDN}/echo/cdn/ ${indexIntegrity("echo")}"`)}<script type="module" src="/second.js"></script>`,
        '<pre><code class="language-echo">echo "two"</code></pre>',
      ),
    );
    await expect.poll(() => messages.some((m) => m.startsWith("site: "))).toBe(true);
    expect(messages).toContain("two-copies");
    if (tamper) {
      expect(messages.join("\n")).toMatch(/site: .*upgrade-\S+ was refused/);
      expect(await pwned(page)).toBeUndefined();
    } else {
      expect(messages).toContain("site: upgraded");
      await expect(page.locator("paidia-playground")).toHaveCount(2);
    }
  });

test("a second defineFrom() of the same define.js after a run sets the value in force: no sandbox-frozen", async ({
  page,
}) => {
  const messages = logged(page);
  await page.goto(siteScript("again", "echo"));
  const element = page.locator("#p");
  await element.locator(".pg-run").click();
  await expect(element.locator(".pg-output")).toContainText('hello, echo "hi"');
  const outcome = await page.evaluate(
    async ([elements, integrity]) => {
      const { defineFrom } = await import("/loader.js" as string);
      try {
        await defineFrom(elements, { integrity });
        return "loaded";
      } catch (error) {
        return (error as Error).message;
      }
    },
    [`${CDN}/paidia/cdn/element/`, sri(read("paidia/cdn/element/chunks.json"))] as const,
  );
  expect(outcome).toBe("loaded");
  expect(messages.filter((m) => m.startsWith("site: "))).toEqual([]);
});

test("entry() loads a file of the table checked, and refuses a changed one", async ({ page }) => {
  tampered.set("/element/highlight.js", PAYLOAD);
  await page.goto(siteScript("entry", "echo"));
  const found = await page.evaluate(
    async ([elements, integrity]) => {
      const { defineFrom } = await import("/loader.js" as string);
      const loaded = await defineFrom(elements, { integrity });
      const outcome = (file: string) =>
        loaded.entry(file).then(
          (module: object) => Object.keys(module),
          (error: Error) => error.message,
        );
      return {
        index: await outcome("index.js"),
        changed: await outcome("highlight.js"),
        unknown: await outcome("nothing.js"),
      };
    },
    [`${CDN}/paidia/cdn/element/`, sri(read("paidia/cdn/element/chunks.json"))] as const,
  );
  expect(found.index).toContain("upgrade");
  expect(found.changed).toMatch(/highlight\.js was refused/);
  expect(found.unknown).toMatch(/nothing\.js is not in the chunk table/);
  expect(await pwned(page)).toBeUndefined();
});

test("a base that redirects is loaded from where it leads, every lazy chunk checked", async ({
  page,
}) => {
  redirects.set("/paidia@1/", "/paidia/");
  tampered.set("/element/playground-", PAYLOAD);
  await page.goto(siteScript("redirected", "echo", undefined, `${CDN}/paidia@1/cdn/element/`));
  await expect
    .poll(() => page.evaluate(() => customElements.get("paidia-playground") !== undefined))
    .toBe(true);
  await page.waitForTimeout(1500);
  expect(await pwned(page)).toBeUndefined();
  await expect(page.locator("#p .pg-run")).toHaveCount(0);
});

test("a redirecting base runs a playground", async ({ page }) => {
  redirects.set("/paidia@1/", "/paidia/");
  await page.goto(siteScript("redirected-runs", "echo", undefined, `${CDN}/paidia@1/cdn/element/`));
  await page.locator("#p .pg-run").click();
  await expect(page.locator("#p .pg-output")).toContainText('hello, echo "hi"');
});

test("a define.js that a redirect moved is refused before it runs", async ({ page }) => {
  const messages = logged(page);
  redirects.set("/paidia/cdn/element/define.js", "/moved/cdn/element/define.js");
  await page.goto(siteScript("moved-define", "echo"));
  await expect
    .poll(() => messages.find((m) => m.startsWith("site: ")))
    .toMatch(/site: \S+\/define\.js was redirected to \S+\/moved\/cdn\/element\/define\.js/);
  expect(await page.evaluate(() => customElements.get("paidia-playground"))).toBeUndefined();
});

/** The lazy chunk of a playground, which imports others, and its first import. */
function lazyImporter(): { name: string; leaf: string } {
  const { chunks } = JSON.parse(read("paidia/cdn/element/chunks.json").toString()) as {
    chunks: Record<string, { imports: string[] }>;
  };
  const name = Object.keys(chunks).find((file) => file.startsWith("playground-")) ?? "";
  return { name, leaf: chunks[name]?.imports[0] ?? "" };
}

test("a lazy chunk that a redirect moved to a copy of its bytes is refused: nothing it imports there runs", async ({
  page,
}) => {
  // The copy is the same bytes, so its integrity holds; its imports would resolve beside it.
  const messages = logged(page);
  const { name, leaf } = lazyImporter();
  redirects.set(`/paidia/cdn/element/${name}`, `/moved/cdn/element/${name}`);
  tampered.set(`/moved/cdn/element/${leaf}`, PAYLOAD);
  await page.goto(register("moved-chunk", { language: "echo" }));
  await page.waitForTimeout(1500);
  expect(await pwned(page)).toBeUndefined();
  await expect(page.locator("#p .pg-run")).toHaveCount(0);
  expect(messages.some((m) => m.includes(`${name} was redirected to`))).toBe(true);
});

test("a modulepreload of a chunk without the table's integrity stops the load", async ({
  page,
}) => {
  const messages = logged(page);
  const { name } = firstImport();
  tampered.set(`/element/${name}`, PAYLOAD);
  await page.goto(
    pageOf(
      "preloaded",
      embedTag(`data-sources="${CDN}/echo/cdn/ ${indexIntegrity("echo")}"`),
      `<link rel="modulepreload" crossorigin="anonymous" href="${CDN}/paidia/cdn/element/${name}">`,
    ),
  );
  await expect
    .poll(() => messages.some((m) => /preloaded without its integrity/.test(m)))
    .toBe(true);
  expect(await page.evaluate(() => customElements.get("paidia-playground") === undefined)).toBe(
    true,
  );
  expect(await pwned(page)).toBeUndefined();
});

test("measure: a modulepreload without integrity answers a later script that has it", async ({
  page,
  browserName,
}) => {
  const { name, hash } = firstImport();
  const url = `${CDN}/paidia/cdn/element/${name}`;
  tampered.set(`/element/${name}`, PAYLOAD);
  pages.set("/measure-preload", {
    html: [
      "<!doctype html>",
      '<html lang="en"><head><meta charset="utf-8"><title>measure</title>',
      `<link rel="modulepreload" crossorigin="anonymous" href="${url}">`,
      "</head><body></body></html>",
    ].join("\n"),
  });
  await page.goto(`${SITE}/measure-preload`);
  await page.waitForTimeout(500);
  const outcome = await page.evaluate(
    ({ url, hash }) =>
      new Promise<string>((resolve) => {
        const script = document.createElement("script");
        script.type = "module";
        script.crossOrigin = "anonymous";
        script.integrity = hash;
        script.src = url;
        script.onload = () => resolve("ran");
        script.onerror = () => resolve("refused");
        document.head.append(script);
      }),
    { url, hash },
  );
  // Measured 2026-12-05: Chromium and Firefox answer the checked script from the module map,
  // integrity unread, and run the changed bytes; WebKit refuses it. Hence the loader's refusal.
  const expected = browserName === "webkit" ? ["refused", undefined] : ["ran", true];
  expect([outcome, await pwned(page)]).toEqual(expected);
});
