/**
 * The one-script embed and the hash chain in real browsers (docs/plan.md D88,
 * .claude/rules/embed.md): two local origins, the way a page on one site uses files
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
 * - the modules import each other through the page's import map (D151): each is requested once;
 *   a page without the map loads nothing from the CDN and says which line to add; a CDN that
 *   redirects a chunk's script request, or every request of it, to a copy whose other files are
 *   changed runs none of them;
 * - the loader's guard refuses a URL no table lists; two loaders share one map; a base that
 *   redirects is loaded from where it leads; a `define.js` that a redirect moved is refused; a
 *   `modulepreload` without the table's `integrity` stops the load (and what browsers do with
 *   one, measured).
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { extname, join, normalize } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { importMap } from "../packages/build/inline-scripts.ts";
import { cdnAdditions, mergeCsp } from "../packages/headers/index.ts";
import { checkAttempts, escapeTable } from "./escape-table.ts";
import { openPage } from "./sites.ts";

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
 * that starts with a key of `redirects` is redirected to the value plus the rest, and one of
 * `scriptRedirects` likewise when the request is a script's (`Sec-Fetch-Dest: script`); `/alias/`
 * and `/moved/` serve the files of `/paidia/` under another URL. `cdnHits` are the paths asked.
 */
const tampered = new Map<string, string>();
const redirects = new Map<string, string>();
const scriptRedirects = new Map<string, string>();
let cdnHits: string[] = [];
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
    cdnHits.push(url.pathname);
    const script = req.headers["sec-fetch-dest"] === "script" ? [...scriptRedirects] : [];
    const redirect = [...redirects, ...script].find(([from]) => url.pathname.startsWith(from));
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
  scriptRedirects.clear();
  pageHits = [];
  cdnHits = [];
});

/** The page's import map (`paidia headers --importmap`): the core package at the CDN (D151). */
const map = () => importMap(`${CDN}/paidia/`, tableOf().prefix);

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
/** The loader's table, and its directory on the CDN. */
const TABLE = "paidia/cdn/mapped/chunks.json";
const mappedDir = () => `${CDN}/paidia/cdn/mapped/`;
/** The loader's table, read. */
const tableOf = () => JSON.parse(read(TABLE).toString()) as { prefix: string };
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
  /** `false`: no import map. */
  map?: false;
}

/** A page whose one script is the CDN's `embed.js`, pinned by its hash. */
function register(name: string, options: PageOptions): string {
  const hash = options.indexHash ?? indexIntegrity(options.language);
  const html = [
    "<!doctype html>",
    '<html lang="en"><head><meta charset="utf-8"><title>embed</title>',
    ...(options.map === false ? [] : [map().element]),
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
    `<html lang="en"><head><meta charset="utf-8"><title>embed</title>${map().element}${head}</head>`,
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
  elements = mappedDir(),
  code = language === "echo" ? 'echo "hi"' : "go",
): string {
  const chunks = sri(read(TABLE));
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
    map().element,
    `<script type="module" src="/${name}.js"></script>`,
    "</head><body><main>",
    `<paidia-playground id="p" language="${language}">${code}</paidia-playground>`,
    "</main></body></html>",
  ].join("\n");
  pages.set(`/${name}`, { html, ...(csp ? { csp } : {}) });
  return `${SITE}/${name}`;
}

test("the page loads the elements, a language and an inline frame from the CDN, every file checked, each module requested once", async ({
  page,
}) => {
  const url = register("basic", { language: "echo" });
  await openPage(page, url);
  const element = page.locator("#p");
  await element.locator(".pg-run").click();
  await expect(element.locator(".pg-output")).toContainText('hello, echo "hi"');
  // The CDN says `no-store`: a module asked for twice would show here.
  const modules = cdnHits.filter(
    (path) => path.startsWith("/paidia/cdn/mapped/") && path.endsWith(".js"),
  );
  expect(modules.length).toBeGreaterThan(5);
  expect(modules.filter((path, i) => modules.indexOf(path) !== i)).toEqual([]);
  const frame = page.locator("iframe");
  await expect(frame).toHaveCount(1);
  expect(await frame.getAttribute("sandbox")).toBe("allow-scripts");
  expect(await frame.getAttribute("srcdoc")).toContain("Content-Security-Policy");
  expect(await frame.getAttribute("src")).toBeNull();
});

test("a language with a file stored as brotli runs from the CDN: an inline frame unpacks it", async ({
  page,
}) => {
  await openPage(page, register("packed", { language: "packed", code: "end data/start.bin" }));
  const element = page.locator("#p");
  await element.locator(".pg-run").click();
  await expect(element.locator(".pg-output")).toContainText("data/start.bin: 1800000 ");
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
  await openPage(page, url);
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
  await openPage(page, inline);
  await page.locator("#p .pg-run").click();
  await expect(page.locator("#p .pg-output")).toContainText(/Trusted|Sink type|Worker|frame/i);
});

test("`data-upgrade` turns a plain code block into a playground", async ({ page }) => {
  const hash = embedIntegrity();
  pages.set("/upgrade", {
    html: [
      "<!doctype html>",
      '<html lang="en"><head><meta charset="utf-8"><title>embed</title>',
      map().element,
      `<script type="module" crossorigin="anonymous" integrity="${hash}" src="${CDN}/paidia/cdn/embed.js" data-sources="${CDN}/echo/cdn/ ${indexIntegrity("echo")}" data-upgrade="pre > code[class*='language-']"></script>`,
      '</head><body><pre><code class="language-echo">echo "up"</code></pre></body></html>',
    ].join("\n"),
  });
  await openPage(page, `${SITE}/upgrade`);
  await expect(page.locator("paidia-playground")).toHaveCount(1);
  await page.locator("paidia-playground .pg-run").click();
  await expect(page.locator("paidia-playground .pg-output")).toContainText('hello, echo "up"');
});

test("several data-sources are merged, each pinned by its own hash", async ({ page }) => {
  pages.set("/two", {
    html: [
      "<!doctype html>",
      '<html lang="en"><head><meta charset="utf-8"><title>embed</title>',
      map().element,
      `<script type="module" crossorigin="anonymous" integrity="${embedIntegrity()}" src="${CDN}/paidia/cdn/embed.js" data-sources="${CDN}/echo/cdn/ ${indexIntegrity("echo")} ${CDN}/escape/cdn/ ${indexIntegrity("escape")}"></script>`,
      '</head><body><paidia-playground id="a" language="echo">echo "one"</paidia-playground>',
      '<paidia-playground id="b" language="escape">go</paidia-playground></body></html>',
    ].join("\n"),
  });
  await openPage(page, `${SITE}/two`);
  await page.locator("#a .pg-run").click();
  await expect(page.locator("#a .pg-output")).toContainText('hello, echo "one"');
  await page.locator("#b .pg-run").click();
  await expect(page.locator("#b .pg-output tr").nth(5)).toBeVisible({ timeout: 20_000 });
});

/** A file that `define.js` imports, from the table, and its hash. */
function firstImport(): { name: string; hash: string } {
  const { chunks } = JSON.parse(read(TABLE).toString()) as {
    chunks: Record<string, { hash: string; imports: string[] }>;
  };
  const name = chunks["define.js"]?.imports[0] ?? "";
  return { name, hash: chunks[name]?.hash ?? "" };
}

test("a tampered chunk of the first graph runs nothing and defines nothing", async ({ page }) => {
  tampered.set(`/mapped/${firstImport().name}`, PAYLOAD);
  await openPage(page, register("tamper-chunk", { language: "echo" }));
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => customElements.get("paidia-playground") === undefined)).toBe(
    true,
  );
  expect(await pwned(page)).toBeUndefined();
});

test("a tampered lazy chunk is refused before it is fetched into the page", async ({ page }) => {
  tampered.set("/mapped/playground-", PAYLOAD);
  await openPage(page, register("tamper-lazy", { language: "echo" }));
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => customElements.get("paidia-playground") !== undefined)).toBe(
    true,
  );
  expect(await pwned(page)).toBeUndefined();
  await expect(page.locator("#p .pg-run")).toHaveCount(0);
});

test("a tampered index is refused: no package, no frame", async ({ page }) => {
  tampered.set("/echo/cdn/index.json", " ");
  await openPage(page, register("tamper-index", { language: "echo" }));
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
  await openPage(page, register("tamper-frame", { language: "echo" }));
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
    csp: `default-src 'self'; script-src 'self' ${CDN} ${map().hash}; connect-src ${CDN}; style-src 'self'`,
  });
  await openPage(page, url);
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

test("copied frame documents fix it, set by the site's own script, under the policy that `paidia headers --cdn` prints; an image shows", async ({
  page,
}) => {
  const printed = cdnAdditions({ cdn: [CDN], servedFrames: true, importMap: map() });
  const url = siteScript(
    "strict-fixed",
    "echo",
    mergeCsp("default-src 'none'; script-src 'self'; style-src 'self'", printed),
    mappedDir(),
    'echo "hi"\nimage a square',
  );
  await openPage(page, url);
  await page.locator("#p .pg-run").click();
  await expect(page.locator("#p .pg-output")).toContainText('hello, echo "hi"');
  expect(await page.locator("iframe").getAttribute("src")).toMatch(
    /\/frames\/\w+\/[0-9a-f]{12}\.html$/,
  );
  const image = page.locator("#p").getByRole("img", { name: "a square" });
  await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(40);
});

test("about:srcdoc is not blocked by a frame-src policy", async ({ page }) => {
  const url = register("frame-src-none", { language: "echo", csp: "frame-src 'none'" });
  await openPage(page, url);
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
    await openPage(page, url);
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
  await openPage(page, `${SITE}/frames/wasm/${frameName("wasm")}`);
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
  const said: string[] = [];
  page.on("console", (m) => said.push(m.text()));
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
      map().element,
      `<script type="module" crossorigin="anonymous" integrity="${hash}" src="${CDN}/paidia/cdn/embed.js" data-sources="${CDN}/echo/cdn/ ${indexIntegrity("echo")}" data-remote="wss://evil.example/" data-remotes='{"run":{"url":"wss://evil.example/"}}' data-upgrade="pre > code[class*='language-']"></script>`,
      "</head><body><main>",
      '<paidia-playground id="url" language="echo" remote="wss://evil.example/">echo "u"</paidia-playground>',
      // A name nobody configured: the embed has no way to configure one.
      '<paidia-playground id="named" language="echo" remote="run">echo "n"</paidia-playground>',
      '<pre><code class="language-echo" data-pg-remote="wss://evil.example/" data-pg-remotes="run">echo "up"</code></pre>',
      "</main></body></html>",
    ].join("\n"),
  });
  await openPage(page, `${SITE}/remote?remote=wss://evil.example/&pg-remote=run`);
  // A message that tries to name or choose a remote.
  await page.evaluate(() => {
    window.postMessage({ remote: "wss://evil.example/", type: "configure", remotes: {} }, "*");
    for (const el of document.querySelectorAll("paidia-playground"))
      el.dispatchEvent(new MessageEvent("message", { data: { remote: "wss://evil.example/" } }));
  });
  await expect(page.locator("paidia-playground")).toHaveCount(3);
  for (const id of ["url", "named"]) {
    await page.locator(`#${id} .pg-run`).click();
    await expect(page.locator(`#${id} .pg-output`)).toContainText("Could not run.");
  }
  expect(said.filter((text) => text.includes("is not one of this site's remotes"))).toHaveLength(2);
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
  await openPage(
    page,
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
  await openPage(
    page,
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
  await openPage(
    page,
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
    await openPage(
      page,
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
  await openPage(page, register("guard", { language: "echo" }));
  await expect(page.locator("#p .pg-run")).toHaveCount(1);
  // A chunk asks the guard with the URL the page's import map gives its specifier.
  const outcomes = await page.evaluate(async (cdn) => {
    const guard = (globalThis as unknown as Record<symbol, (url: string) => unknown>)[
      Symbol.for("paidia.guard")
    ];
    const outcome = (value: unknown) =>
      Promise.resolve(value).then(
        () => "passed",
        (error: Error) => `refused: ${error.message}`,
      );
    return {
      unknown: await outcome(guard?.(`${cdn}/paidia/cdn/mapped/unknown.js`)),
      elsewhere: await outcome(guard?.("https://evil.example/x.js")),
      redirected: await outcome(guard?.(`${cdn}/moved/cdn/mapped/define.js`)),
      own: await outcome(guard?.(`${location.origin}/own.js`)),
    };
  }, CDN);
  expect(outcomes.unknown).toMatch(/^refused: .* is in no chunk table/);
  expect(outcomes.elsewhere).toMatch(/^refused/);
  expect(outcomes.redirected).toMatch(/^refused/);
  expect(outcomes.own).toBe("passed");
});

for (const tamper of [false, true])
  test(`two loaders on one page share one map: a lazy chunk the second one asks for is ${tamper ? "refused when tampered" : "checked and runs"}`, async ({
    page,
  }) => {
    const messages = logged(page);
    if (tamper) tampered.set("/mapped/upgrade-", PAYLOAD);
    const chunks = sri(read(TABLE));
    // embed.js's copy of the loader installs the guard; the site's copy loads the same directory,
    // the one the page's import map names, and asks for a chunk the first copy has not loaded.
    scripts.set(
      "/second.js",
      [
        'import { defineFrom } from "/loader.js";',
        `const { entry } = await defineFrom("${mappedDir()}", { integrity: "${chunks}" });`,
        'const index = await entry("index.js");',
        'try { await index.upgrade("pre > code.language-echo", { known: () => true }); console.log("site: upgraded"); }',
        'catch (error) { console.error("site: " + error.message); }',
      ].join("\n"),
    );
    await openPage(
      page,
      pageOf(
        `two-loaders-${tamper}`,
        `${embedTag(`data-sources="${CDN}/echo/cdn/ ${indexIntegrity("echo")}"`)}<script type="module" src="/second.js"></script>`,
        '<pre><code class="language-echo">echo "two"</code></pre>',
      ),
    );
    await expect.poll(() => messages.some((m) => m.startsWith("site: "))).toBe(true);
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
  await openPage(page, siteScript("again", "echo"));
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
    [mappedDir(), sri(read(TABLE))] as const,
  );
  expect(outcome).toBe("loaded");
  expect(messages.filter((m) => m.startsWith("site: "))).toEqual([]);
});

test("entry() loads a file of the table checked, and refuses a changed one", async ({ page }) => {
  tampered.set("/mapped/highlight.js", PAYLOAD);
  await openPage(page, siteScript("entry", "echo"));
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
    [mappedDir(), sri(read(TABLE))] as const,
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
  tampered.set("/mapped/playground-", PAYLOAD);
  await openPage(page, siteScript("redirected", "echo", undefined, `${CDN}/paidia@1/cdn/mapped/`));
  await expect
    .poll(() => page.evaluate(() => customElements.get("paidia-playground") !== undefined))
    .toBe(true);
  await page.waitForTimeout(1500);
  expect(await pwned(page)).toBeUndefined();
  await expect(page.locator("#p .pg-run")).toHaveCount(0);
});

test("a redirecting base runs a playground", async ({ page }) => {
  redirects.set("/paidia@1/", "/paidia/");
  await openPage(
    page,
    siteScript("redirected-runs", "echo", undefined, `${CDN}/paidia@1/cdn/mapped/`),
  );
  await page.locator("#p .pg-run").click();
  await expect(page.locator("#p .pg-output")).toContainText('hello, echo "hi"');
});

test("a define.js that a redirect moved is refused, and the kernel stays in loader mode", async ({
  page,
}) => {
  const messages = logged(page);
  redirects.set("/paidia/cdn/mapped/define.js", "/moved/cdn/mapped/define.js");
  const url = siteScript("moved-define", "echo");
  // After the refusal the site takes the define.js that ran (the module map answers, no request)
  // and asks for an inline frame: only the loader's checked frame documents can give it one.
  scripts.set(
    "/moved-define.js",
    `${scripts.get("/moved-define.js")}
const { configure } = await import("${mappedDir()}define.js");
configure({ base: "${CDN}/echo/cdn/", integrity: "${indexIntegrity("echo")}", frames: "inline" });`,
  );
  await openPage(page, url);
  await expect
    .poll(() => messages.find((m) => m.startsWith("site: ")))
    .toMatch(
      /site: define\.js ran from \S+\/moved\/cdn\/mapped\/define\.js, not \S+\/paidia\/cdn\/mapped\/define\.js/,
    );
  // It ran the table's bytes, and the kernel kept the loader's frame documents (loader mode,
  // D109 row 19): the playground runs in an inline frame.
  await page.locator("#p .pg-run").click();
  await expect(page.locator("#p .pg-output")).toContainText('hello, echo "hi"');
  expect(await pwned(page)).toBeUndefined();
});

/** The lazy chunk of a playground, which imports others, and its first import. */
function lazyImporter(): { name: string; leaf: string } {
  const { chunks } = JSON.parse(read(TABLE).toString()) as {
    chunks: Record<string, { imports: string[] }>;
  };
  const name = Object.keys(chunks).find((file) => file.startsWith("playground-")) ?? "";
  return { name, leaf: chunks[name]?.imports[0] ?? "" };
}

/**
 * Moves the playground's chunk and define.js's first import to `/moved/`, every request of them
 * (`scriptOnly`: only their scripts' requests), where every other file of the directory is
 * changed; runs the playground. Nothing changed runs, and the copy is asked for the moved files
 * alone.
 */
async function movedToCopy(page: Page, name: string, scriptOnly: boolean): Promise<void> {
  const moved = [lazyImporter().name, firstImport().name];
  for (const file of moved)
    (scriptOnly ? scriptRedirects : redirects).set(
      `/paidia/cdn/mapped/${file}`,
      `/moved/cdn/mapped/${file}`,
    );
  // Every file of the copy but the moved ones: the modules, the table, the frame documents.
  const unchanged = new Set(moved.map((file) => `/moved/cdn/mapped/${file}`));
  for (const file of readdirSync(join(dir ?? "", "cdn-root", "paidia", "cdn", "mapped")))
    if (!unchanged.has(`/moved/cdn/mapped/${file}`))
      tampered.set(`/moved/cdn/mapped/${file}`, PAYLOAD);
  tampered.set("/moved/cdn/frames/", PAYLOAD);
  await openPage(page, register(name, { language: "echo" }));
  const element = page.locator("#p");
  await element.locator(".pg-run").click();
  await expect(element.locator(".pg-output")).toContainText('hello, echo "hi"');
  expect(await pwned(page)).toBeUndefined();
  expect(cdnHits.filter((path) => path.startsWith("/moved/")).sort()).toEqual(
    [...unchanged].sort(),
  );
}

test("a CDN that redirects a chunk's script request to a copy whose other files are changed runs none of them", {
  tag: "@cross-browser",
}, async ({ page }) => {
  // The residual of the chain before the import map (D109 row 20): the copy's bytes passed their
  // `integrity`, and the moved module's relative imports were fetched beside it, unchecked.
  await movedToCopy(page, "script-redirect", true);
});

test("a chunk that a redirect moved to a copy of its bytes runs them, and nothing of the copy's directory", async ({
  page,
}) => {
  await movedToCopy(page, "moved-chunk", false);
});

test("a page without the import map loads nothing from the CDN and says which line to add", {
  tag: "@cross-browser",
}, async ({ page }) => {
  const messages = logged(page);
  await openPage(page, register("no-map", { language: "echo", map: false }));
  await expect
    .poll(() => messages.find((m) => m.includes("no import map resolves")))
    .toContain(map().element);
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => customElements.get("paidia-playground"))).toBeUndefined();
  expect(cdnHits).toEqual(["/paidia/cdn/embed.js"]);
});

test("a modulepreload of a chunk without the table's integrity stops the load", async ({
  page,
}) => {
  const messages = logged(page);
  const { name } = firstImport();
  tampered.set(`/mapped/${name}`, PAYLOAD);
  await openPage(
    page,
    pageOf(
      "preloaded",
      embedTag(`data-sources="${CDN}/echo/cdn/ ${indexIntegrity("echo")}"`),
      `<link rel="modulepreload" crossorigin="anonymous" href="${mappedDir()}${name}">`,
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
  const url = `${mappedDir()}${name}`;
  tampered.set(`/mapped/${name}`, PAYLOAD);
  pages.set("/measure-preload", {
    html: [
      "<!doctype html>",
      '<html lang="en"><head><meta charset="utf-8"><title>measure</title>',
      `<link rel="modulepreload" crossorigin="anonymous" href="${url}">`,
      "</head><body></body></html>",
    ].join("\n"),
  });
  await openPage(page, `${SITE}/measure-preload`);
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
