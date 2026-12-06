/**
 * The tested configurations (docs/plan.md D108; `CONFIGURATIONS` in
 * packages/element/modules.ts) in Chromium, Firefox and WebKit. Each page works; the
 * files it fetches in each phase equal `tests/golden/configurations/<name>.json` (from
 * the test server's log, so an eager import fails here, not a budget later); the
 * script it downloads is within its budget; the code's box does not move; and what
 * else its row's `asserts` says (below the fold: only `define` until a playground is near).
 *
 * Phases: `parse` (the page loaded, nothing scrolled), `near` (the first playground
 * scrolled into view), `active` (Run pressed, its output shown). A phase ends when the
 * servers have had no request for a second.
 *
 * Run by `checks.configurations` and the dev shell's `configurations`, which set
 * E2E_CONFIGURATIONS to the directory `tests/configurations-prepare.ts` built (skipped
 * without it), and E2E_FRAMEWORKS to the wrappers' site (`wrappers` is skipped without it).
 * `UPDATE_GOLDEN=1` writes the lists from Chromium's run instead of comparing them.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { extname, join, normalize } from "node:path";
import { type Browser, expect, type Page, test } from "@playwright/test";
import {
  CONFIGURATIONS,
  type Configuration,
  type ConfigurationName,
  type ModuleName,
} from "../packages/element/modules.ts";
import { brotli, measure } from "../packages/element/sizes.ts";
import { startTestServer, type TestServer } from "../packages/testing/serve.ts";

const dir = process.env["E2E_CONFIGURATIONS"];
const frameworks = process.env["E2E_FRAMEWORKS"];
const update = process.env["UPDATE_GOLDEN"] === "1";
test.skip(
  dir === undefined,
  "E2E_CONFIGURATIONS names the directory configurations-prepare.ts built",
);

const goldenDir = join(import.meta.dirname, "golden", "configurations");
const languages = (): Record<string, { code: string; prints: string }> =>
  JSON.parse(readFileSync(join(dir ?? "", "languages.json"), "utf8"));

/**
 * A requested path with its hashes as `*`, so a list survives a change of content (a site's
 * bundler may add its own hash to a chunk's name).
 */
function normalisePath(path: string): string {
  return path
    .replace(/(-[A-Za-z0-9_-]{8})+\.js$/, "-*.js")
    .replace(/\/[0-9a-f]{12}\.html$/, "/*.html")
    .replace(/\/([a-z0-9-]+)\.[0-9a-f]{12}\//, "/$1.*/")
    .replace(/\/[0-9a-f]{64}(\.\w+)$/, "/*$1");
}

/** The element's script files that modules bring, as the test server logs them. */
function scriptOf(...names: ModuleName[]): Set<string> {
  const report = measure(join(dir ?? "", "site", "element"));
  return new Set(
    names
      .flatMap((name) => report.modules[name]?.files ?? [])
      .map((f) => normalisePath(`/element/${f}`)),
  );
}

/** What a phase fetched of the element's script beyond `allowed`. */
const beyond = (phase: readonly string[] | undefined, allowed: Set<string>) =>
  (phase ?? []).filter((p) => p.startsWith("/element/") && p.endsWith(".js") && !allowed.has(p));

/**
 * A log of requests: `METHOD /path`, the method dropped for GET; no favicon; each path once
 * (WebKit fetches a module again when a preload and an import differ in mode).
 */
const listOf = (log: readonly string[]) => [
  ...new Set(
    log
      .map((line) => line.replace(/^GET /, ""))
      .filter((line) => !line.endsWith("/favicon.ico"))
      .map(normalisePath),
  ),
];

/** Where the files a page fetches come from: a server and the directory it serves. */
interface Source {
  requests(): string[];
  dir: string;
  /** Paths under this prefix that end in `.js` are the page's script. */
  script: RegExp;
}

/** Waits until no source has had a request for a second; returns what each logged. */
async function quiet(page: Page, sources: readonly Source[]): Promise<string[][]> {
  const seen = sources.map(() => [] as string[]);
  let still = 0;
  while (still < 1000) {
    await page.waitForTimeout(250);
    const now = sources.map((s) => s.requests());
    for (const [i, log] of now.entries()) seen[i]?.push(...log);
    still = now.some((log) => log.length > 0) ? 0 : still + 250;
  }
  return seen;
}

/** The code's top on the page: the editor's box once there, else the static view's `<pre>`. */
const codeTop = (page: Page, id: string) =>
  page.evaluate((id) => {
    const host = document.getElementById(id);
    const code = host?.shadowRoot?.querySelector(".pg-editor") ?? host?.querySelector("pre");
    const r = code?.getBoundingClientRect();
    return r ? Math.round((r.top + scrollY) * 10) / 10 : undefined;
  }, id);

interface Step {
  phase: "parse" | "near" | "active" | "edit";
  /** What makes the phase happen, after the previous one ended. */
  act?: (page: Page) => Promise<void>;
  /** What shows the phase's work is done, before waiting for quiet. */
  done?: (page: Page) => Promise<void>;
}

/**
 * Each phase's normalised list, the script's brotli bytes, and the code's top in each phase.
 * The page opens in a context of its own: nothing comes from an earlier page's cache.
 */
async function record(
  browser: Browser,
  url: string,
  sources: readonly Source[],
  steps: readonly Step[],
  element: string | undefined,
): Promise<Recorded> {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    return await recordOn(page, url, sources, steps, element);
  } finally {
    await context.close();
  }
}

/** What a recording found: the files of each phase, and the script (brotli bytes) of all of them and of the first. */
interface Recorded {
  phases: Record<string, string[]>;
  /** Every path requested, as the servers logged it (hashes kept), in every phase. */
  requested: string[];
  /** The same, by phase. */
  requestedIn: Record<string, string[]>;
  script: number;
  /** The script files counted, with their brotli bytes. */
  files: { path: string; bytes: number }[];
  first: number;
}

async function recordOn(
  page: Page,
  url: string,
  sources: readonly Source[],
  steps: readonly Step[],
  element: string | undefined,
): Promise<Recorded> {
  const phases: Record<string, string[]> = {};
  const requested: string[] = [];
  const requestedIn: Record<string, string[]> = {};
  let script = 0;
  const files: { path: string; bytes: number }[] = [];
  let first: number | undefined;
  const counted = new Set<string>();
  const tops: (number | undefined)[] = [];
  await page.goto(url);
  for (const step of steps) {
    await step.act?.(page);
    await step.done?.(page);
    const logs = await quiet(page, sources);
    const list: string[] = [];
    const rawList: string[] = [];
    logs.forEach((log, i) => {
      const source = sources[i] as Source;
      for (const line of log) {
        const path = line.replace(/^\w+ /, "");
        requested.push(path);
        rawList.push(path);
        const file = join(source.dir, path);
        if (counted.has(file) || !source.script.test(path) || !path.endsWith(".js")) continue;
        if (!existsSync(file)) continue;
        counted.add(file);
        const bytes = brotli(readFileSync(file));
        script += bytes;
        files.push({ path, bytes });
      }
      list.push(...listOf(log));
    });
    phases[step.phase] = [...new Set(list)].sort();
    requestedIn[step.phase] = rawList;
    first ??= script;
    if (element) tops.push(await codeTop(page, element));
  }
  // Nothing shifts the code (D106): its box stays where the static view put it.
  const placed = tops.filter((t): t is number => t !== undefined);
  for (const top of placed) expect(Math.abs(top - (placed[0] ?? top))).toBeLessThanOrEqual(1);
  return { phases, requested, requestedIn, script, files, first: first ?? 0 };
}

/**
 * The files only the language server's worker lists, as `/blobs/<hash>` paths: a package with a
 * worker per role (D113). None for a package whose one worker serves both.
 */
function lspOnlyFiles(language: string): string[] {
  const root = join(dir ?? "", "site", "packages");
  const entry = readdirSync(root).find((d) => d.startsWith(`${language}.`));
  if (!entry) return [];
  type Worker = {
    serves: string[];
    variants: { files: (string | { path: string; hash: string })[] }[];
  };
  const manifest = JSON.parse(readFileSync(join(root, entry, "manifest.json"), "utf8")) as {
    workers: Worker[];
  };
  const hashes = (w: Worker) =>
    w.variants.flatMap((v) =>
      v.files.map((f) => (typeof f === "string" ? f : `${f.hash}${extname(f.path)}`)),
    );
  const own = manifest.workers.filter(
    (w) => !w.serves.includes("outputs") && w.serves.includes("lsp"),
  );
  const outputs = new Set(
    manifest.workers.filter((w) => w.serves.includes("outputs")).flatMap(hashes),
  );
  return own
    .flatMap(hashes)
    .filter((h) => !outputs.has(h))
    .map((h) => `/blobs/${h}`);
}

/** Compares a configuration's lists with its golden file, or writes them (UPDATE_GOLDEN=1). */
function golden(
  name: ConfigurationName,
  browser: string,
  found: Record<string, Record<string, string[]>>,
): void {
  const file = join(goldenDir, `${name}.json`);
  if (update) {
    if (browser !== "chromium") return;
    mkdirSync(goldenDir, { recursive: true });
    writeFileSync(file, `${JSON.stringify(found, null, 2)}\n`);
    return;
  }
  expect(found).toEqual(JSON.parse(readFileSync(file, "utf8")));
}

/**
 * The share of each built chunk that comes from paidia and, within it, from a wrapper, by the
 * file's name: from the bundler's own account of each chunk's modules (the wrappers' site writes
 * `sizes.json` for its Vite pages and Angular's `stats.json`).
 */
function chunkShares(root: string): Record<string, { paidia: number; wrapper: number }> {
  const result: Record<string, { paidia: number; wrapper: number }> = {};
  const vite = join(root, "sizes.json");
  if (existsSync(vite))
    for (const [file, c] of Object.entries(
      JSON.parse(readFileSync(vite, "utf8")) as Record<
        string,
        { total: number; paidia: number; wrapper: number }
      >,
    ))
      result[file] = { paidia: c.paidia / c.total, wrapper: c.wrapper / c.total };
  const angular = join(root, "angular", "stats.json");
  if (existsSync(angular)) {
    const { outputs } = JSON.parse(readFileSync(angular, "utf8")) as {
      outputs: Record<string, { inputs: Record<string, { bytesInOutput: number }> }>;
    };
    for (const [file, output] of Object.entries(outputs)) {
      let total = 0;
      let own = 0;
      let wrapper = 0;
      for (const [id, { bytesInOutput }] of Object.entries(output.inputs)) {
        total += bytesInOutput;
        if (!/node_modules\/@?paidia\//.test(id)) continue;
        own += bytesInOutput;
        if (/\/adapters\/angular\//.test(id)) wrapper += bytesInOutput;
      }
      if (total > 0)
        result[file.split("/").pop() ?? file] = { paidia: own / total, wrapper: wrapper / total };
    }
  }
  return result;
}

/**
 * What one wrapper's own module may weigh, brotli bytes (docs/plan.md D127): 2 kB. Vue's and
 * Svelte's are above that today (their components carry a runtime declaration of every prop),
 * and held at what they measure until they are brought down.
 */
const WRAPPER_MODULE: Record<string, number> = { preact: 2100, vue: 2300, svelte: 2600 };
const WRAPPER_DEFAULT = 2100;
/**
 * The same module with `itemView`, `controlView` and their portals (D124), each ceiling above by
 * what they weigh. A page that imports only `Playground` is held to the ceilings above.
 */
const WRAPPER_WITH_VIEWS: Record<string, number> = {
  react: 2600,
  preact: 2600,
  vue: 2800,
  svelte: 3000,
  solid: 2600,
};

/** Holds the script within the configuration's budget, and says what it measured. */
function budget(name: ConfigurationName, scripts: readonly number[], first?: number): void {
  const most = Math.max(0, ...scripts);
  console.log(`configuration ${name}: ${most} B of ${CONFIGURATIONS[name].budget} B`);
  expect(most).toBeLessThanOrEqual(CONFIGURATIONS[name].budget);
  const limit = (CONFIGURATIONS[name] as Configuration).parse;
  if (limit !== undefined && first !== undefined) {
    console.log(`configuration ${name}, before any playground is near: ${first} B of ${limit} B`);
    expect(first).toBeLessThanOrEqual(limit);
  }
}

let site: TestServer;
let siteSource: Source;

test.beforeAll(async () => {
  if (dir === undefined) return;
  site = await startTestServer({ dir: join(dir, "site"), mode: "full" });
  siteSource = {
    requests: site.requests,
    dir: join(dir, "site"),
    script: /^\/(element|headless)\//,
  };
});

test.afterAll(async () => {
  await site?.close();
});

const run = (id: string, prints: string, button = `#${id} .pg-run`): Step => ({
  phase: "active",
  act: (page) => page.locator(button).click(),
  done: (page) => expect(page.locator(`#${id} .pg-output`)).toContainText(prints),
});
const mounted = (id: string) => (page: Page) =>
  expect(page.locator(`#${id} .pg-toolbar`)).toBeVisible();
const near = (id: string): Step => ({
  phase: "near",
  act: (page) => page.locator(`#${id}`).scrollIntoViewIfNeeded(),
  done: mounted(id),
});

test("static: the page's `<pre>` and its sheet, no script", async ({ browser, browserName }) => {
  const { phases, script } = await record(
    browser,
    `${site.url}/static.html`,
    [siteSource],
    [{ phase: "parse" }],
    "p",
  );
  expect(phases["parse"]?.filter((p) => p.endsWith(".js"))).toEqual([]);
  golden("static", browserName, { echo: phases });
  budget("static", [script]);
});

test("below-fold: playgrounds out of view", async ({ browser, browserName }) => {
  const echo = languages()["echo"] as { prints: string };
  const { phases, script } = await record(
    browser,
    `${site.url}/below-fold.html`,
    [siteSource],
    [{ phase: "parse" }, near("p"), run("p", echo.prints)],
    "p",
  );
  // Nothing but `define` until a playground is near (D110).
  expect(beyond(phases["parse"], scriptOf("define"))).toEqual([]);
  golden("below-fold", browserName, { echo: phases });
  budget("below-fold", [script]);
});

test("upgrade: `data-upgrade`, blocks out of view", async ({ browser, browserName }) => {
  const echo = languages()["echo"] as { prints: string };
  const { phases, script, first } = await record(
    browser,
    `${site.url}/upgrade.html`,
    [siteSource],
    [{ phase: "parse" }, near("p"), run("p", echo.prints)],
    "p",
  );
  // Nothing but `define` and `upgrade` until a playground is near (D110).
  expect(beyond(phases["parse"], scriptOf("define", "upgrade"))).toEqual([]);
  golden("upgrade", browserName, { echo: phases });
  budget("upgrade", [script], first);
});

test(`readonly-none: ${CONFIGURATIONS["readonly-none"].page}`, async ({ browser, browserName }) => {
  const found: Record<string, Record<string, string[]>> = {};
  const scripts: number[] = [];
  for (const [language, { prints }] of Object.entries(languages())) {
    const { phases, script, requestedIn } = await record(
      browser,
      `${site.url}/readonly-none-${language}.html`,
      [siteSource],
      [
        { phase: "parse", done: mounted("p") },
        run("p", prints),
        {
          phase: "edit",
          act: (page) => page.locator("#edit button").click(),
          done: (page) => expect(page.locator("#p .cm-content")).toBeVisible(),
        },
      ],
      "p",
    );
    // No editor before Edit, then the editor's chunk once (and the language server's with it).
    const before = [...(phases["parse"] ?? []), ...(phases["active"] ?? [])];
    expect(before.filter((p) => /\/element\/editor-/.test(p))).toEqual([]);
    expect((phases["edit"] ?? []).filter((p) => /\/element\/editor-\*\.js$/.test(p))).toHaveLength(
      1,
    );
    // The language server's worker comes with the editor at `full`, never before.
    const beforeEdit = [...(requestedIn["parse"] ?? []), ...(requestedIn["active"] ?? [])];
    for (const file of lspOnlyFiles(language)) expect(beforeEdit).not.toContain(file);
    found[language] = phases;
    scripts.push(script);
  }
  golden("readonly-none", browserName, found);
  budget("readonly-none", scripts);
});

for (const name of ["run", "parts", "plain", "basic", "full"] as const)
  test(`${name}: ${CONFIGURATIONS[name].page}`, async ({ browser, browserName }) => {
    const found: Record<string, Record<string, string[]>> = {};
    const scripts: number[] = [];
    for (const [language, { prints }] of Object.entries(languages())) {
      const { phases, script, requested } = await record(
        browser,
        `${site.url}/${name}-${language}.html`,
        [siteSource],
        [
          { phase: "parse", done: mounted("p") },
          name === "parts" ? run("p", prints, "#go button") : run("p", prints),
        ],
        "p",
      );
      // The ladder (D114): `run` has no editor; `basic` no session, completion, lint or `marked`.
      const fetched = Object.values(phases).flat();
      // The highlighter loads with an editor (`basic`, `full`). `run` keeps the colours the build
      // gave the code: it loads none until a code item of an output needs it (D112).
      const highlighter = scriptOf("highlighter");
      const highlighted = fetched.filter((p) => highlighter.has(p));
      const noEditor = name === "run" || name === "parts";
      const textOnly = language === "echo" || language === "roles";
      // `plain` is the browser's own field (D120): no CodeMirror, and no highlighter while the
      // output is text; the page's colours stay on its code. Its chunk is the one file more than
      // `run` fetches.
      const plain = name === "plain";
      if (noEditor) expect((phases["parse"] ?? []).filter((p) => highlighter.has(p))).toEqual([]);
      else if (plain) {
        if (textOnly) expect(highlighted).toEqual([]);
      } else expect(highlighted).not.toEqual([]);
      if (noEditor || plain)
        expect(fetched.filter((p) => /\/element\/editor-/.test(p))).toEqual([]);
      expect(fetched.some((p) => /\/element\/plain-/.test(p))).toBe(plain);
      // Text and ANSI are the base pane's: a language that prints only those loads no item view (D118, D126).
      if ((noEditor || plain) && textOnly)
        expect(
          fetched.filter((p) => /\/element\/(view-|pane-toolbar-|remote-notice-)/.test(p)),
        ).toEqual([]);
      if (name === "basic")
        expect(fetched.filter((p) => /\/element\/(editor-lsp|lsp|marked\.esm)-/.test(p))).toEqual(
          [],
        );
      // `run`, `plain` and `basic` never start the `lsp` role: no file only its worker lists (D113, D114).
      if (name !== "full")
        for (const file of lspOnlyFiles(language)) expect(requested).not.toContain(file);
      console.log(`configuration ${name}, ${language}: ${script} B`);
      found[language] = phases;
      scripts.push(script);
    }
    golden(name, browserName, found);
    budget(name, scripts);
  });

test("headless: `createModel` and one run, bundled", async ({ browser, browserName }) => {
  const { phases, script } = await record(
    browser,
    `${site.url}/headless.html`,
    [siteSource],
    [
      {
        phase: "parse",
        done: (page) => expect(page.locator("#result")).toContainText('echo "headless"'),
      },
    ],
    undefined,
  );
  golden("headless", browserName, { echo: phases });
  budget("headless", [script]);
});

test.describe("embed: `embed.js` from a second origin", () => {
  const TYPES: Record<string, string> = {
    ".js": "text/javascript",
    ".json": "application/json",
    ".css": "text/css",
    ".html": "text/plain",
  };
  const sri = (bytes: Buffer, algorithm: string) =>
    `${algorithm}-${createHash(algorithm).update(bytes).digest("base64")}`;
  let cdn: Server;
  let pages: Server;
  const log: string[] = [];
  const listen = (server: Server) =>
    new Promise<string>((resolve) =>
      server.listen(0, "127.0.0.1", () => {
        const address = server.address();
        resolve(`http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`);
      }),
    );
  let CDN = "";
  let SITE = "";

  test.beforeAll(async () => {
    if (dir === undefined) return;
    const root = join(dir, "embed", "cdn-root");
    // The CDN: open to every origin, as jsDelivr is.
    cdn = createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://x");
      log.push(`${req.method} ${url.pathname}`);
      const file = normalize(join(root, decodeURIComponent(url.pathname)));
      if (!file.startsWith(root) || !existsSync(file)) {
        res.writeHead(404, { "access-control-allow-origin": "*" }).end();
        return;
      }
      res.writeHead(200, {
        "content-type": TYPES[extname(file)] ?? "application/octet-stream",
        "access-control-allow-origin": "*",
      });
      res.end(readFileSync(file));
    });
    CDN = await listen(cdn);
    const read = (path: string) => readFileSync(join(root, path));
    const echo = languages()["echo"] as { code: string };
    const html = [
      "<!doctype html>",
      '<html lang="en"><head><meta charset="utf-8"><title>embed</title>',
      `<script type="module" crossorigin="anonymous" integrity="${sri(read("paidia/cdn/embed.js"), "sha384")}" src="${CDN}/paidia/cdn/embed.js" data-sources="${CDN}/echo/cdn/ ${sri(read("echo/cdn/index.json"), "sha256")}"></script>`,
      "</head><body><main>",
      `<paidia-playground id="p" language="echo" editor="basic"><pre><code>${echo.code.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</code></pre></paidia-playground>`,
      "</main></body></html>",
    ].join("\n");
    // The page's host sends no headers (D75).
    pages = createServer((_req, res) => {
      res.writeHead(200, { "content-type": "text/html" });
      res.end(html);
    });
    SITE = await listen(pages);
  });

  test.afterAll(() => {
    cdn?.close();
    pages?.close();
  });

  test("basic, inline frame, a host with no headers", async ({ browser, browserName }) => {
    const echo = languages()["echo"] as { prints: string };
    const source: Source = {
      requests: () => log.splice(0),
      dir: join(dir ?? "", "embed", "cdn-root"),
      script: /^\/paidia\/cdn\//,
    };
    const { phases, script } = await record(
      browser,
      `${SITE}/`,
      [source],
      [{ phase: "parse", done: mounted("p") }, run("p", echo.prints)],
      "p",
    );
    golden("embed", browserName, { echo: phases });
    budget("embed", [script]);
  });
});

test.describe("wrappers: rendered on a server and hydrated", () => {
  test.skip(frameworks === undefined, "no wrapper site (E2E_FRAMEWORKS)");
  let server: TestServer;
  test.beforeAll(async () => {
    if (frameworks === undefined) return;
    server = await startTestServer({ dir: frameworks, mode: "site", base: "/paidia/" });
  });
  test.afterAll(async () => {
    await server?.close();
  });

  test("React, Preact, Vue, Svelte, Solid and Angular on `full`", async ({
    browser,
    browserName,
  }) => {
    const source: Source = {
      requests: () => server.requests(),
      dir: frameworks ?? "",
      // A framework bundles the elements with its own code: all of it counts as loaded.
      script: /^\/(assets|react|preact|vue|svelte|solid|angular)\//,
    };
    const shares = chunkShares(frameworks ?? "");
    // Each Vite page's wrapper bundled alone, minified (the site's build wrote it).
    const alone: Record<string, number> = JSON.parse(
      readFileSync(join(frameworks ?? "", "wrapper-modules.json"), "utf8"),
    );
    const found: Record<string, Record<string, string[]>> = {};
    const paidia: number[] = [];
    const tooBig: string[] = [];
    for (const framework of ["react", "preact", "vue", "svelte", "solid", "angular"]) {
      const playground = (page: Page) => page.locator("paidia-playground").first();
      const { phases, script, files } = await record(
        browser,
        `${server.url}/${framework}/`,
        [source],
        [
          {
            phase: "parse",
            done: (page) => expect(playground(page).locator(".pg-toolbar")).toBeVisible(),
          },
          {
            phase: "active",
            act: (page) => playground(page).locator(".pg-run").click(),
            done: (page) => expect(playground(page).locator(".pg-output")).toContainText(framework),
          },
        ],
        undefined,
      );
      // paidia's bytes are the budget's: the element's files and the wrapper's module. The
      // framework's own runtime and the page's code are reported beside it, never budgeted.
      let own = 0;
      let chunked = 0;
      for (const { path, bytes } of files) {
        const share = shares[path.split("/").pop() ?? path];
        // A chunk the bundler has no record of is not paidia's.
        own += bytes * (share?.paidia ?? 0);
        chunked += bytes * (share?.wrapper ?? 0);
      }
      // Angular's build is minified and says what each chunk holds; the others' wrapper is measured alone.
      const wrapper = alone[framework] ?? chunked;
      console.log(
        `wrappers ${framework}: paidia ${Math.round(own)} B (wrapper ${Math.round(wrapper)} B), the framework and the page ${Math.round(script - own)} B, ${script} B in all`,
      );
      // Angular's chunks hold the components the page imports, nothing else.
      const ceiling = WRAPPER_MODULE[framework] ?? WRAPPER_DEFAULT;
      if (alone[framework] === undefined) {
        if (Math.round(wrapper) > ceiling) tooBig.push(`${framework} ${Math.round(wrapper)} B`);
      } else {
        const components = alone[`${framework}-components`] ?? Number.POSITIVE_INFINITY;
        if (Math.round(wrapper) > (WRAPPER_WITH_VIEWS[framework] ?? ceiling))
          tooBig.push(`${framework} ${Math.round(wrapper)} B with the views`);
        if (Math.round(components) > ceiling)
          tooBig.push(`${framework} ${Math.round(components)} B for components alone`);
        console.log(`wrappers ${framework}: components alone ${Math.round(components)} B`);
      }
      found[framework] = phases;
      paidia.push(own);
    }
    expect(tooBig, `wrapper modules above their ceilings`).toEqual([]);
    golden("wrappers", browserName, found);
    budget("wrappers", paidia.map(Math.round));
  });
});
