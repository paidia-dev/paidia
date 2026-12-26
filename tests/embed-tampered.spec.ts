/**
 * A tampered chunk of each lazy kind (docs/plan.md D88, D135): what a CDN changed is refused, and
 * nothing of it runs. One page, loaded with the loader and, as the control, without it: then every
 * changed file runs, so the page does ask for each and the change is one that shows.
 *
 * `embed.spec.ts` has the same for a chunk of the first graph and for the playground itself, and
 * the refusals that are not about a file's bytes; here, a chunk that `index.js` and the playground
 * share stands for the chunks the first scripts import. The engine's chunk, refused, is a run that
 * failed with its reason (D141). Run with it, by `checks.embed` (`embed`).
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { extname, join, normalize } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { importMap } from "../packages/build/inline-scripts.ts";
import { openPage } from "./sites.ts";

const dir = process.env["E2E_EMBED"];
test.skip(dir === undefined, "E2E_EMBED names the directory tests/embed-prepare.ts built");

/** The chunk of each kind that the page below loads. */
const KINDS = {
  "a switch's page side": "sandbox-autorun",
  "a feature": "stored",
  "the editor": "editor",
  "a part of the editor": "editor-lsp",
  "an item view": "rare",
  "a region": "input-fields",
  "what every item view is given": "host",
  "the diagnosis of a frame": "diagnose",
  "the HTML sink": "html",
  "the engine": "start",
};

/** A chunk that `index.js` and the playground import statically: refused, it stops both. */
const SHARED = "kernel.diagnosis";

const TYPES: Record<string, string> = {
  ".js": "text/javascript",
  ".json": "application/json",
  ".css": "text/css",
  ".html": "text/html",
};

/** The chunks the servers change, and the files they were asked for. */
let tampered: string[] = [];
let requested: string[] = [];
/** The page's origin and the CDN's: the same files on two ports, and the page at `/`. */
let servers: Server[] = [];
let SITE = "";
let CDN = "";
let html = "";

/** The name of a chunk of the elements, less its hash. */
const chunkOf = (path: string) => /\/(?:chunks|mapped)\/(.+)-[\w-]{8}\.js$/.exec(path)?.[1];

const read = (path: string) => readFileSync(join(dir ?? "", "cdn-root", path));
const sri = (path: string, algorithm: string) =>
  `${algorithm}-${createHash(algorithm).update(read(path)).digest("base64")}`;

test.beforeAll(async () => {
  if (dir === undefined) return;
  const root = join(dir, "cdn-root");
  const serve = (): Promise<string> => {
    const server = createServer((req, res) => {
      const path = new URL(req.url ?? "/", "http://x").pathname;
      if (path === "/") {
        res.writeHead(200, { "content-type": "text/html" }).end(html);
        return;
      }
      const file = normalize(join(root, path));
      try {
        if (!file.startsWith(root)) throw new Error("outside");
        const changed = tampered.filter((name) => chunkOf(path) === name);
        const payload = changed.map((name) => `\n;(globalThis.ran ??= []).push("${name}");\n`);
        const body = Buffer.concat([readFileSync(file), Buffer.from(payload.join(""))]);
        requested.push(...changed);
        res
          .writeHead(200, {
            "content-type": TYPES[extname(file)] ?? "application/octet-stream",
            "access-control-allow-origin": "*",
            "cache-control": "no-store",
          })
          .end(body);
      } catch {
        res.writeHead(404).end();
      }
    });
    servers.push(server);
    return new Promise((resolve) =>
      server.listen(0, "127.0.0.1", () => {
        const address = server.address();
        resolve(`http://127.0.0.1:${typeof address === "object" ? address?.port : 0}`);
      }),
    );
  };
  SITE = await serve();
  CDN = await serve();
});

test.afterAll(() => {
  for (const server of servers) server.close();
  servers = [];
});

/**
 * Opens the page, which asks for a diagnosis: a marked playground that keeps its edits and asks
 * for input up front, in an inline frame, whose `Lines` output is a table.
 */
async function open(page: Page, names: string[], loader: boolean, runs = true): Promise<void> {
  tampered = names;
  requested = [];
  // The loader takes `cdn/mapped/` through the page's import map (D151); a page's own script
  // imports `cdn/element/`, whose modules import each other relative to their address.
  const element = `${CDN}/paidia/cdn/element/`;
  const mapped = `${CDN}/paidia/cdn/mapped/`;
  const configure = loader
    ? [
        'import { defineFrom } from "/paidia/cdn/mapped/loader.js";',
        `const { configure, entry } = await defineFrom("${mapped}", { integrity: "${sri("paidia/cdn/mapped/chunks.json", "sha384")}" });`,
        'const { diagnoseSandbox } = await entry("index.js");',
      ]
    : [
        `import { configure } from "${element}define.js";`,
        `import { diagnoseSandbox } from "${element}index.js";`,
        `const { frames } = await (await fetch("${mapped}chunks.json")).json();`,
        `const text = async (kind) => (await fetch(new URL(frames[kind].path, "${mapped}"))).text();`,
        "configure({ frameDocument: text });",
      ];
  html = [
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>tampered</title>',
    importMap(
      `${CDN}/paidia/`,
      (JSON.parse(read("paidia/cdn/mapped/chunks.json").toString()) as { prefix: string }).prefix,
    ).element,
    '<script type="module">',
    ...configure,
    `configure({ base: "${CDN}/echo/cdn/", integrity: "${sri("echo/cdn/index.json", "sha256")}", frames: "inline" });`,
    'await diagnoseSandbox("/no-frame");',
    "</script></head><body><main>",
    '<paidia-playground id="p" language="echo" autorun storage="local" inputs>echo "hi"</paidia-playground>',
    "</main></body></html>",
  ].join("\n");
  await openPage(page, SITE);
  if (runs) await page.locator("#p .pg-tab", { hasText: "Lines" }).click();
}

const ran = (page: Page) => page.evaluate(() => (globalThis as { ran?: string[] }).ran ?? []);

test("without the loader, the page runs a changed chunk of every kind", async ({ page }) => {
  const names = [...Object.values(KINDS), SHARED];
  await open(page, names, false);
  await expect.poll(async () => (await ran(page)).sort()).toEqual([...names].sort());
});

for (const [kind, name] of Object.entries(KINDS))
  test(`with the loader, nothing of a changed chunk runs: ${kind}`, async ({ page }) => {
    await open(page, [name], true);
    await expect.poll(() => requested).toContain(name);
    // The code of the page still shows, and no later step imports what was refused.
    await page.waitForTimeout(500);
    expect(await ran(page)).toEqual([]);
    await expect(page.locator("#p")).toContainText('echo "hi"');
  });

test("with the loader, a changed engine chunk fails each run with its reason, until the CDN has the right one", async ({
  page,
}) => {
  await open(page, ["start"], true);
  // The engine's code (D141): the start that needed it says why, and nothing of it ran. Each press
  // asks again, with the hash (D247).
  const failed = "The page may have changed since you opened it.";
  await expect(page.locator("#p")).toContainText(failed);
  const before = requested.length;
  await page.locator("#p .pg-run").click();
  await expect.poll(() => requested.length).toBeGreaterThan(before);
  await page.waitForTimeout(500);
  await expect(page.locator("#p")).toContainText(failed);
  expect(await ran(page)).toEqual([]);
  tampered = [];
  await page.locator("#p .pg-run").click();
  await expect(page.locator("#p .pg-output")).toHaveAttribute("data-status", "ok");
  expect(await ran(page)).toEqual([]);
});

test("with the loader, nothing of a changed chunk that the first scripts share runs", async ({
  page,
}) => {
  await open(page, [SHARED], true, false);
  await expect.poll(() => requested).toContain(SHARED);
  await page.waitForTimeout(500);
  expect(await ran(page)).toEqual([]);
  await expect(page.locator("#p")).toContainText('echo "hi"');
});
