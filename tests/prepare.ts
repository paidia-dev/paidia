/**
 * Builds what the e2e tests serve, into `.cache/e2e` (or the given
 * directory): a playgrounds directory at its root (`site.ts`: the frame
 * documents, the element, the test packages and their blobs, `index.json`,
 * `headers.json`), and the harness page with its bundled script.
 *
 * `chat/paidia/` is a second playgrounds directory, assembled by
 * `site.ts` under that nested base, compact and precompressed, with the echo package
 * (`nested.html`). `host.html` has the element's script and an empty main,
 * for tests that make elements themselves. `shared.html` is the page of
 * `shared.spec.ts` (tests/pages/shared.ts), with its bundled script.
 *
 * Built language packages (from Nix, with their manifests) come from
 * `PLAYGROUND_PACKAGES`: a directory whose every subdirectory is a package,
 * listed in `index.json`. In the dev shell:
 *
 *   PLAYGROUND_PACKAGES=$(nix build .#e2e-packages --no-link --print-out-paths) e2e
 *
 *   node tests/prepare.ts [out]
 *
 * PLAYGROUND_PACKAGES, if set, is a directory of built language packages
 * (one subdirectory each, named by id), copied beside the test packages.
 *
 * Beside the directory it writes one build per switch lowered (docs/plan.md D119), each with
 * the harness page and pages whose elements load `element/sandbox.js`, served on ports of
 * their own:
 *
 * - `<out>-network`: a sandbox (D105) that lists the CORS test server's origin
 *   (tests/sites.ts, tests/cors-server.ts), with built-in renderers; `network.html`;
 * - `<out>-renderers`: the packages' own renderers run (D109 row 12), no network;
 *   `renderers.html`, `escape-renderer.html`, `page.html`, `page-around.html`, `links.html`;
 * - `<out>-autorun`: every `autorun` mark refused (D123); `autorun.html`;
 * - `<out>-markup`: a server's Markdown shown as text (D122); `markup.html`, which the default
 *   directory has too, for the contrast. `tests/markup.spec.ts` serves it on a port of its own.
 */
import { execFileSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { annotatePage } from "../packages/build/annotate.ts";
import { assemble, type ManifestSource } from "../packages/build/assemble.ts";
import { buildPages } from "../packages/build/pages.ts";
import { assembleSite } from "../packages/build/site.ts";
import { runPage } from "../packages/build/precompute.ts";
import { renderStatic, type StaticAttributes } from "../packages/static/index.ts";
import { pseudoLatin, pseudoRtl } from "../packages/core/testing-locales.ts";
import { buildElement } from "../packages/element/build.ts";
import { buildFrames } from "../packages/frame/build.ts";
import { buildThemeBuilder } from "../packages/themes/builder/build.ts";
import { customValues, themeCss } from "../packages/themes/theme.ts";
import { ROWS } from "./markup-rows.ts";
import { writePacked } from "./packed.ts";
import { buildHarness, buildShared } from "./pages/build.ts";
import { LISTED, NETWORK, NETWORK_FULL, UNLISTED } from "./sites.ts";

const root = join(import.meta.dirname, "..");
const out = process.argv[2] ?? join(root, ".cache", "e2e");

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
// What the directory is assembled from: the frame documents, the element, each package.
const parts = await mkdtemp(join(tmpdir(), "e2e-parts-"));
const frames = join(parts, "frames");
await buildFrames(frames);
const element = join(parts, "element");
await buildElement(element);

const packages: Record<string, string> = {
  echo: join(root, "packages", "conformance", "fixtures", "echo"),
  escape: join(root, "tests", "packages", "escape"),
  "escape-renderer": join(root, "tests", "packages", "escape-renderer"),
  checker: join(root, "tests", "packages", "checker"),
  links: join(root, "tests", "packages", "links"),
  roles: join(root, "tests", "packages", "roles"),
  degrade: join(root, "tests", "packages", "degrade"),
  lazy: join(root, "tests", "packages", "lazy"),
  page: join(root, "tests", "packages", "page"),
  parts: join(root, "tests", "packages", "parts"),
  steps: join(root, "tests", "packages", "steps"),
  "wasm-restart": join(root, "tests", "packages", "wasm-restart"),
  "remote-only": join(root, "tests", "packages", "remote-only"),
};
const dirs: string[] = [];
for (const [id, dir] of Object.entries(packages)) {
  const target = join(parts, "packages", id);
  await cp(dir, target, { recursive: true });
  const source = JSON.parse(await readFile(join(target, "source.json"), "utf8")) as ManifestSource;
  await assemble(target, source);
  dirs.push(target);
}
// A language whose Run keeps a session (D98): the echo package with its `session` output alone, run
// on Run (notebook.html), and a diagnostic for a line "!" of the text it was sent.
{
  const target = join(parts, "packages", "notebook");
  await cp(packages["echo"] as string, target, { recursive: true });
  const source = JSON.parse(await readFile(join(target, "source.json"), "utf8")) as ManifestSource;
  const outputs = source.outputs
    .filter((o) => o.id === "session")
    .map((o) => ({ ...o, triggers: ["run" as const] }));
  const server = join(target, "server.js");
  const said = '[{ kind: "text/plain", data: said.join("\\n") }]';
  const places = `text.split("\\n").flatMap(function (l, n) {
        return l === "!" ? [{ kind: "application/vnd.playground.diagnostics+json", data: [{ range: { start: { line: n, character: 0 }, end: { line: n, character: 1 } }, message: "no" }] }] : [];
      })`;
  const worker = await readFile(server, "utf8");
  if (!worker.includes(said)) throw new Error("the echo package's session output changed");
  await writeFile(
    server,
    worker.replace(said, () => `${said}.concat(${places})`),
  );
  await assemble(target, { ...source, id: "notebook", name: "Notebook", outputs });
  dirs.push(target);
}
// A language that only checks, with an output for a place in the code (D157): the echo package's graph
// alone, which does not follow the cursor.
{
  const target = join(parts, "packages", "places");
  await cp(packages["echo"] as string, target, { recursive: true });
  const source = JSON.parse(await readFile(join(target, "source.json"), "utf8")) as ManifestSource;
  const outputs = source.outputs
    .filter((o) => o.id === "graph")
    .map(({ follow: _, ...output }) => output);
  await assemble(target, { ...source, id: "places", name: "Places", outputs });
  dirs.push(target);
}
// A language with symbols typed by name (D260) and no line numbers (D259): the echo package with a table of them,
// and an arrow that its grammar knows (D170).
{
  const target = join(parts, "packages", "symbols");
  await cp(packages["echo"] as string, target, { recursive: true });
  const source = JSON.parse(await readFile(join(target, "source.json"), "utf8")) as ManifestSource;
  const alpha = { symbol: "α", title: "Greek letter" };
  const table = { to: "→", top: "𝕋", r: "→", alpha, "()": "⦅$0⦆" };
  await writeFile(join(target, "symbols.json"), JSON.stringify(table));
  const grammar = JSON.parse(await readFile(join(target, "echo.tmLanguage.json"), "utf8"));
  grammar.patterns.push({ match: "->", name: "keyword.operator.arrow" });
  await writeFile(join(target, "echo.tmLanguage.json"), JSON.stringify(grammar));
  const editor = {
    ...source.editor,
    abbreviations: { path: "symbols.json" },
    lineNumbers: false,
  };
  await assemble(target, { ...source, id: "symbols", name: "Symbols", editor });
  dirs.push(target);
}
// A package with files stored as brotli (D19).
{
  const target = join(parts, "packages", "packed");
  await writePacked(target);
  dirs.push(target);
}
// The steps package as one that runs on a remote only (D162): no browser variant, its features
// named by the remote. A site with no remote shows a proof of it from the states of its build.
{
  const target = join(parts, "packages", "steps-remote");
  await cp(packages["steps"] as string, target, { recursive: true });
  const source = JSON.parse(await readFile(join(target, "source.json"), "utf8")) as ManifestSource;
  await rm(join(target, "worker.js"));
  const [worker] = source.workers;
  if (!worker) throw new Error("the steps package has no worker");
  const features = worker.variants[0]?.features ?? [];
  await assemble(target, {
    ...source,
    id: "steps-remote",
    name: "Steps on a remote",
    workers: [{ ...worker, variants: [], remote: { build: "0".repeat(64), features } }],
  });
  dirs.push(target);
}
// Built language packages: each subdirectory of PLAYGROUND_PACKAGES is one,
// named by its id (Nix's `e2e-packages'). Without it, their specs skip.
const built = process.env["PLAYGROUND_PACKAGES"];
if (built) {
  for (const id of await readdir(built)) {
    const target = join(parts, "packages", id);
    await cp(join(built, id), target, { recursive: true, dereference: true });
    // Store files are read-only; a later prepare removes this directory.
    execFileSync("chmod", ["-R", "u+w", target]);
    dirs.push(target);
  }
}
// The directory at the root, as `lib.mkPlaygrounds pkgs { packages; }` builds it: no base.
// Message catalogues for the translation tests (D81, D103): every shipped one, which the directory
// holds by default, and the two generated pseudo-locales, en-XA (accents, 40 % longer) and ar-XB
// (right to left), as a site adds its own; and one word of a site's for Austria (D204), over the German.
const shipped = (await readdir(join(root, "locales")))
  .filter((f) => f.endsWith(".json") && !f.includes(".notes.") && f !== "en.json")
  .map((f) => f.slice(0, -".json".length));
const catalogues = join(parts, "messages");
await mkdir(catalogues, { recursive: true });
for (const catalogue of [pseudoLatin(), pseudoRtl()])
  await writeFile(join(catalogues, `${catalogue.$lang}.json`), JSON.stringify(catalogue));
await writeFile(join(catalogues, "de-AT.json"), JSON.stringify({ outputsLabel: "Ergebnisse" }));
await assembleSite({ out, frames, element, packages: dirs, messages: catalogues });
await writeFile(
  join(out, "element.html"),
  [
    "<!doctype html>",
    '<html lang="en">',
    '<head><meta charset="utf-8"><title>Playgrounds element test</title>',
    '<script type="module" src="/element/define.js"></script></head>',
    "<body><main>",
    '<paidia-playground id="first" share language="echo" base="/">',
    '  echo "one"',
    "  Shout",
    "</paidia-playground>",
    '<paidia-playground id="second" share language="echo" base="/" storage="indexeddb">',
    '  echo "two"',
    "  !wrong",
    "</paidia-playground>",
    '<paidia-playground id="third" language="checker" base="/">',
    "  done",
    "  TODO later",
    "</paidia-playground>",
    "</main></body>",
    "</html>",
    "",
  ].join("\n"),
);

// The reader's action (D115): a foreign document (a share link) runs only on a trusted press of
// a control that names the act. Two playgrounds, a neutral button and a site's own command button.
await writeFile(
  join(out, "reader.html"),
  [
    "<!doctype html>",
    '<html lang="en">',
    '<head><meta charset="utf-8"><title>Playgrounds reader test</title>',
    '<script type="module" src="/element/define.js"></script></head>',
    "<body><main>",
    '<paidia-playground id="a" share language="echo" base="/">',
    '  echo "a"',
    "</paidia-playground>",
    '<paidia-playground id="b" share language="echo" base="/">',
    '  echo "b"',
    "</paidia-playground>",
    '<paidia-playground id="c" share language="echo" base="/" editor="basic">',
    '  echo "c"',
    "</paidia-playground>",
    '<paidia-playground id="d" depends-on="a" language="echo" base="/" editor="none">',
    '  echo "d"',
    "</paidia-playground>",
    '<button id="neutral" type="button">Neutral</button>',
    '<button id="site-run" type="button" commandfor="a" command="--run">Site run</button>',
    // Content that wraps a playground in the act's attribute, in a button that names it, or in a
    // label (D157): none of them names an act for a press inside the playground.
    '<div id="wrap" data-pg-act="run">',
    '<paidia-playground id="w" share language="echo" base="/">',
    '  echo "w"',
    "</paidia-playground>",
    "</div>",
    '<button id="bwrap" type="button" data-pg-act="run">',
    '<paidia-playground id="x" share language="echo" base="/">',
    '  echo "x"',
    "</paidia-playground>",
    "</button>",
    '<label id="lwrap">',
    '<paidia-playground id="y" share language="echo" base="/">',
    '  echo "y"',
    "</paidia-playground>",
    "</label>",
    // The site's own Run buttons for `a`, and content's labels for them (D157).
    '<button id="site-act" type="button" data-pg-act="run">Site act</button>',
    '<paidia-control id="site-ctl" for="a" name="run" load="eager"><button id="site-ctl-button" type="button">Site control</button></paidia-control>',
    '<label id="for-act" for="site-act" accesskey="j">A label for the site&#39;s button</label>',
    '<label id="for-run" for="site-run">A label for the site&#39;s command</label>',
    '<label id="for-ctl" for="site-ctl-button">A label for the site&#39;s control</label>',
    // A Run button that submits the site's form, with the site's own access key, and content's
    // field of that form; content's link to the site's button (D157).
    '<form id="site-form"><button id="site-submit" data-pg-act="run" accesskey="q">Site submit</button></form>',
    '<input id="for-form" form="site-form" aria-label="A field of the site&#39;s form">',
    '<a id="to-act" href="#site-act">A link to the site&#39;s button</a>',
    "</main></body>",
    "</html>",
    "",
  ].join("\n"),
);

// The keyboard, screen readers, a start on the first edit, localStorage (D61).
await writeFile(
  join(out, "access.html"),
  [
    "<!doctype html>",
    '<html lang="en">',
    '<head><meta charset="utf-8"><title>Playgrounds access test</title>',
    '<script type="module" src="/element/define.js"></script></head>',
    "<body><main>",
    '<paidia-playground id="keys" language="echo" base="/" start="edit" storage="local">',
    '  echo "keys"',
    "</paidia-playground>",
    '<button id="after" type="button">After</button>',
    "</main></body>",
    "</html>",
    "",
  ].join("\n"),
);

// Languages: the page's `lang`, an ancestor's, a catalogue from the built directory, and
// right to left (D81).
await writeFile(
  join(out, "i18n.html"),
  [
    "<!doctype html>",
    '<html lang="en">',
    '<head><meta charset="utf-8"><title>Playgrounds language test</title>',
    '<script type="module" src="/element/define.js"></script></head>',
    "<body><main>",
    '<paidia-playground id="page" language="echo" base="/">',
    '  echo "page"',
    "</paidia-playground>",
    '<div lang="de"><paidia-playground id="de" language="echo" base="/">',
    '  echo "de"',
    "</paidia-playground></div>",
    '<div lang="ar-XB" dir="rtl"><paidia-playground id="ar" language="echo" base="/">',
    '  echo "ar"',
    "</paidia-playground></div>",
    '<paidia-playground id="own" lang="qaa" language="echo" base="/">',
    '  echo "own"',
    "</paidia-playground>",
    // Every toolbar item, in each pseudo-locale (the layout test).
    ...["en-XA", "ar-XB"].map((lang) =>
      [
        `<div lang="${lang}"${lang === "ar-XB" ? ' dir="rtl"' : ""}>`,
        `<paidia-playground id="${lang.toLowerCase()}" toolbar="run stop reset examples keymap" language="echo" base="/">`,
        '  <template data-example data-label="One">echo "1"</template>',
        '  <template data-example data-label="Two">echo "2"</template>',
        '  echo "pseudo"',
        "</paidia-playground></div>",
      ].join("\n"),
    ),
    "</main></body>",
    "</html>",
    "",
  ].join("\n"),
);

// Each shipped catalogue on a page of its own, in its direction: every toolbar item of Run,
// stepping and the language server (the layout test, D103).
for (const tag of shipped) {
  const { "@dir": dir } = JSON.parse(
    await readFile(join(root, "locales", `${tag}.json`), "utf8"),
  ) as { "@dir"?: string };
  await writeFile(
    join(out, `fit-${tag}.html`),
    [
      "<!doctype html>",
      `<html lang="${tag}" dir="${dir ?? "ltr"}">`,
      '<head><meta charset="utf-8"><title>Playgrounds layout test</title>',
      '<script type="module" src="/element/define.js"></script></head>',
      "<body><main>",
      '<paidia-playground id="fit" toolbar="run stop reset examples keymap copy download" language="echo" base="/">',
      '  <template data-example data-label="One">echo "1"</template>',
      '  echo "fit"',
      "</paidia-playground>",
      '<paidia-playground id="fit-steps" toolbar="step-back step step-to" language="steps" base="/">',
      "  intro n.",
      "</paidia-playground>",
      '<paidia-playground id="fit-server" toolbar="format rename code-actions" language="checker" base="/" start="focus">',
      "  let foo = 1",
      "</paidia-playground>",
      "</main></body>",
      "</html>",
      "",
    ].join("\n"),
  );
}

// Scopes: playgrounds share an engine only within one (D63).
await writeFile(
  join(out, "scope.html"),
  [
    "<!doctype html>",
    '<html lang="en">',
    '<head><meta charset="utf-8"><title>Playgrounds scope test</title>',
    '<script type="module" src="/element/define.js"></script></head>',
    "<body><main>",
    '<paidia-playground id="a" language="echo" base="/" scope="a">',
    '  echo "a"',
    "</paidia-playground>",
    '<paidia-playground id="b" language="echo" base="/" scope="b">',
    '  echo "b"',
    "</paidia-playground>",
    '<paidia-playground id="c" language="echo" base="/" scope="a">',
    '  echo "c"',
    "</paidia-playground>",
    "</main></body>",
    "</html>",
    "",
  ].join("\n"),
);

// Engines on a remote the site operates (D93): the site's script names the remote (its URL and
// ticket come from the test), the page's playgrounds name it or not. `b` names a URL, which is
// the error `remote-unknown`; `c` names nothing and runs here.
await writeFile(
  join(out, "remote.js"),
  [
    'import { configure } from "/element/define.js";',
    "const test = window.__remoteTest;",
    "configure({",
    "  remotes: {",
    '    run: { url: test.url, ticket: () => window.__remoteTicket(), prefer: "remote" },',
    // One role on the remote (D125): the language server there, Run's worker in the page.
    '    split: { url: test.url, ticket: () => window.__remoteTicket(), roles: ["lsp"] },',
    "  },",
    '  sandbox: { consent: test.consent ?? "ask" },',
    "});",
    "",
  ].join("\n"),
);
await writeFile(
  join(out, "remote.html"),
  [
    "<!doctype html>",
    '<html lang="en">',
    '<head><meta charset="utf-8"><title>Playgrounds remote test</title>',
    '<script type="module" src="/remote.js"></script>',
    '<script type="module" src="/element/define.js"></script></head>',
    "<body><main>",
    '<paidia-playground id="a" language="echo" base="/" remote="run">',
    '  echo "a"',
    "</paidia-playground>",
    '<paidia-playground id="b" language="echo" base="/" remote="wss://evil.example/">',
    '  echo "b"',
    "</paidia-playground>",
    '<paidia-playground id="c" language="echo" base="/">',
    '  echo "c"',
    "</paidia-playground>",
    // The `roles` package's language server on the remote, its outputs worker in the page (D125).
    '<paidia-playground id="d" language="roles" base="/" remote="split">',
    "  !one",
    "</paidia-playground>",
    // Two controls for `a`: the framework's own Run, and a site's button inside the element (D118).
    '<paidia-control id="drawn" for="a" name="run"></paidia-control>',
    '<paidia-control id="wrapped" for="a" name="run"><button type="button">Send it</button></paidia-control>',
    "</main></body>",
    "</html>",
    "",
  ].join("\n"),
);
// Whose text goes to the remote (D249): five playgrounds of one engine that the reader turns to in
// different ways or not at all, one that builds on the fifth, and two with the language server there.
await writeFile(
  join(out, "remote-turn.html"),
  [
    "<!doctype html>",
    '<html lang="en">',
    '<head><meta charset="utf-8"><title>Playgrounds remote turn test</title>',
    '<script type="module" src="/remote.js"></script>',
    '<script type="module" src="/element/define.js"></script></head>',
    "<body><main>",
    ...["first", "tab", "key", "tap", "part", "builds"].map(
      (id) =>
        `<paidia-playground id="${id}" language="echo" base="/" remote="run" load="eager"${id === "builds" ? ' depends-on="part"' : ""}>echo "text of ${id}"</paidia-playground>`,
    ),
    // A label in the page's content, for a site's own button.
    '<label id="label" for="run-key">Read more</label>',
    '<button id="run-key" type="button" command="--run" commandfor="key">Run it</button>',
    ...["one", "two"].map(
      (id) =>
        `<paidia-playground id="${id}" language="roles" base="/" remote="split" load="eager">!${id}</paidia-playground>`,
    ),
    "</main></body>",
    "</html>",
    "",
  ].join("\n"),
);
// The pages with a remote are written here and not fulfilled by the spec: Chromium takes such a page for a public one,
// and opens no socket from it to this machine.
// Panes in the page for the outputs of one playground on the remote, one of them in a `<details>`.
const remotePane = (id: string, output: string): string =>
  `<paidia-output id="${id}" for="p" output="${output}" controls></paidia-output>`;
await writeFile(
  join(out, "remote-panes.html"),
  [
    "<!doctype html>",
    '<html lang="en"><head><meta charset="utf-8"><title>panes on a remote</title>',
    '<script type="module" src="/remote.js"></script>',
    '<script type="module" src="/element/define.js"></script></head><body><main>',
    `<details open>${remotePane("closed", "run")}</details>`,
    '<paidia-playground id="p" language="echo" base="/" remote="run"><pre><code>echo "p"</code></pre></paidia-playground>',
    remotePane("run", "run"),
    remotePane("graph", "graph"),
    "</main></body></html>",
    "",
  ].join("\n"),
);
// A static playground on the remote, which keeps what the reader writes.
const remoteStill = renderStatic(
  { language: "echo", code: 'echo "seen"' },
  {
    base: "/",
    attributes: {
      id: "p",
      load: "click",
      editor: "plain",
      remote: "run",
      storage: "local",
      "storage-key": "still",
    },
  },
);
await writeFile(
  join(out, "remote-still.html"),
  [
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>still</title>',
    '<link rel="stylesheet" href="/element/static.css">',
    '<script type="module" src="/remote.js"></script>',
    '<script type="module" src="/element/define.js"></script></head>',
    `<body><main>${remoteStill}</main></body></html>`,
    "",
  ].join("\n"),
);
// A language that only checks (D125), with its server on the remote.
await writeFile(
  join(out, "remote-checker.html"),
  [
    "<!doctype html>",
    '<html lang="en"><head><meta charset="utf-8"><title>a checker on a remote</title>',
    '<script type="module" src="/remote.js"></script>',
    '<script type="module" src="/element/define.js"></script></head><body><main>',
    ...["split", "run"].map(
      (id) =>
        `<paidia-playground id="${id}" language="checker" base="/" remote="${id}"><pre><code>TODO later</code></pre></paidia-playground>`,
    ),
    "</main></body></html>",
    "",
  ].join("\n"),
);
// Marked playgrounds on the remote (D123): the page's own text near the viewport, a second one on
// the same engine, a share link and a stored program beside them, and one far below in a scope of
// its own, so that it would open a socket of its own; it loads at once, so only the switch's rule
// keeps it waiting. Further below, one with input fields, which the reader fills while it waits,
// and one whose program asks the reader for a line while it runs (the `degrade` package).
await writeFile(
  join(out, "remote-autorun.html"),
  [
    "<!doctype html>",
    '<html lang="en">',
    '<head><meta charset="utf-8"><title>Playgrounds remote autorun test</title>',
    '<link rel="stylesheet" href="/autorun.css">',
    '<script type="module" src="/remote.js"></script>',
    '<script type="module" src="/element/define.js"></script></head>',
    "<body><main>",
    '<paidia-playground id="near" language="echo" base="/" remote="run" autorun>echo "near"</paidia-playground>',
    '<paidia-playground id="second" language="echo" base="/" remote="run" autorun>echo "second"</paidia-playground>',
    '<paidia-playground id="shared" language="echo" base="/" remote="run" autorun share>echo "page text"</paidia-playground>',
    '<paidia-playground id="kept" language="echo" base="/" remote="run" autorun storage="local" storage-key="remote-kept">echo "page text"</paidia-playground>',
    '<div class="spacer"></div>',
    '<paidia-playground id="far" language="echo" base="/" remote="run" scope="far" load="eager" autorun>echo "far"</paidia-playground>',
    '<div class="spacer"></div>',
    '<paidia-playground id="typed" language="echo" base="/" remote="run" scope="typed" load="eager" inputs autorun argv="page-arg">echo "typed"</paidia-playground>',
    '<div class="spacer"></div>',
    '<paidia-playground id="line" language="degrade" base="/" remote="run" scope="line" load="eager" autorun>Name?</paidia-playground>',
    "</main></body>",
    "</html>",
    "",
  ].join("\n"),
);

// A chat's block (D65, D66): the editor alone, items drawn outside, highlight(), stop(),
// and an element never shown whose language server the page asks.
await writeFile(
  join(out, "chat.html"),
  [
    "<!doctype html>",
    '<html lang="en">',
    '<head><meta charset="utf-8"><title>Playgrounds chat test</title>',
    '<link rel="stylesheet" href="/element/playground.css">',
    '<script type="module" src="/element/define.js"></script></head>',
    "<body><main>",
    '<paidia-playground id="echo" language="echo" base="/" chrome="none" scope="chat">',
    '  echo "chat"',
    "</paidia-playground>",
    // Never shown: the page asks its language server through the element (D66).
    '<paidia-playground id="hidden" language="echo" base="/" chrome="none" scope="analysis" hidden>',
    "keys here",
    "!bang",
    "</paidia-playground>",
    '<pre id="static" class="pg-code"></pre>',
    "</main></body>",
    "</html>",
    "",
  ].join("\n"),
);

// The status indicator and nothing shifting the code (D106): one playground drawn from plain
// text, one from a wrapped `<pre>` (the static view), and a playground whose package never loads.
await writeFile(
  join(out, "indicator.html"),
  [
    "<!doctype html>",
    '<html lang="en">',
    '<head><meta charset="utf-8"><title>Playgrounds indicator test</title>',
    '<link rel="stylesheet" href="/element/static.css">',
    '<script type="module" src="/element/define.js"></script></head>',
    "<body><main>",
    '<paidia-playground id="a" language="echo" base="/" scope="a">',
    '  echo "indicator"',
    "</paidia-playground>",
    '<paidia-playground id="wrapped" language="echo" base="/" scope="wrapped" tabs="none">',
    '<pre><code class="language-echo">echo "wrapped"</code></pre>',
    "</paidia-playground>",
    '<paidia-output id="pane" for="a" output="run" controls></paidia-output>',
    '<p id="after">After</p>',
    "</main></body>",
    "</html>",
    "",
  ].join("\n"),
);

// The recipe of docs/styling.md: icon-only buttons, the site's colours, its own indicator (D106).
await cp(join(root, "tests", "pages", "recipe.css"), join(out, "recipe.css"));
await writeFile(
  join(out, "recipe.html"),
  [
    "<!doctype html>",
    '<html lang="en">',
    '<head><meta charset="utf-8"><title>Playgrounds recipe test</title>',
    '<link rel="stylesheet" href="/recipe.css">',
    '<script type="module" src="/element/define.js"></script></head>',
    "<body><main>",
    '<paidia-playground id="site" language="echo" base="/" scope="site">',
    '  <svg slot="run-icon" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4 2l10 6-10 6z" fill="currentColor"/></svg>',
    '  <svg slot="reset-icon" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M3 8a5 5 0 1 0 2-4M3 2v3h3" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>',
    '  echo "recipe"',
    "</paidia-playground>",
    "</main></body>",
    "</html>",
    "",
  ].join("\n"),
);

// Theme presets (D83): the builder page, and a page that switches
// presets with `data-pg-theme`, for all of it and for a part.
await buildThemeBuilder(join(out, "theme-builder"));
await writeFile(
  join(out, "themes.css"),
  'html[data-scheme="dark"] {\n  color-scheme: dark;\n}\nhtml[data-scheme="light"] {\n  color-scheme: light;\n}\n',
);
await writeFile(
  join(out, "themes.html"),
  [
    "<!doctype html>",
    '<html lang="en" data-scheme="light" data-pg-theme="nord">',
    '<head><meta charset="utf-8"><title>Playgrounds theme test</title>',
    '<link rel="stylesheet" href="/themes.css">',
    '<link rel="stylesheet" href="/element/themes/all.css">',
    '<script type="module" src="/element/define.js"></script></head>',
    "<body><main>",
    '<paidia-playground id="themed" language="echo" base="/" start="focus">',
    '  echo "themed"',
    "  Shout",
    "</paidia-playground>",
    '<paidia-control id="control" for="themed" name="run"></paidia-control>',
    '<div id="scoped" data-pg-theme="gruvbox">',
    '<paidia-playground id="inner" language="echo" base="/">',
    '  echo "inner"',
    "</paidia-playground>",
    "</div>",
    "</main></body>",
    "</html>",
    "",
  ].join("\n"),
);

// A page with a reset: unlayered rules that beat the default look's layer (D76). The
// static code a build writes beside the element sits in the page's own DOM.
await writeFile(
  join(out, "reset.css"),
  "pre,\ncode {\n  white-space: pre;\n  overflow: visible;\n}\n",
);
await writeFile(
  join(out, "reset.html"),
  [
    "<!doctype html>",
    '<html lang="en">',
    '<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">',
    "<title>Playgrounds on a page with a reset</title>",
    '<link rel="stylesheet" href="/element/playground.css">',
    '<link rel="stylesheet" href="/reset.css">',
    '<script type="module" src="/element/define.js"></script></head>',
    "<body><main>",
    '<paidia-playground id="echo" language="echo" base="/">',
    `<pre class="pg-static"><code>echo "${"unbroken".repeat(30)}"</code></pre>`,
    "</paidia-playground>",
    "</main></body>",
    "</html>",
    "",
  ].join("\n"),
);

// Outputs that link to the document (D39).

// Outputs as panes of their own (D40): one before its playground, one with
// controls, and a playground whose tabs show only some outputs.
await writeFile(
  join(out, "panes.html"),
  [
    "<!doctype html>",
    '<html lang="en">',
    '<head><meta charset="utf-8"><title>Playgrounds output panes test</title>',
    '<script type="module" src="/element/define.js"></script></head>',
    "<body><main>",
    '<paidia-output id="lines" for="p" output="lines"></paidia-output>',
    '<paidia-playground id="p" language="echo" base="/" tabs="none">',
    '  echo "pane"',
    "</paidia-playground>",
    '<paidia-output id="out" for="p" output="run" controls></paidia-output>',
    '<paidia-playground id="q" language="echo" base="/" tabs="run graph">',
    '  echo "q"',
    "</paidia-playground>",
    "</main></body>",
    "</html>",
    "",
  ].join("\n"),
);

// The editor knows what earlier cells of a session define (D201): `know w` is an error where the
// document has no `def w`. The echo package's `session` output keeps a session.
await writeFile(
  join(out, "session-reads.html"),
  [
    "<!doctype html>",
    '<html lang="en">',
    '<head><meta charset="utf-8"><title>Playgrounds session reads test</title>',
    '<script type="module" src="/element/define.js"></script></head>',
    "<body><main>",
    '<paidia-playground id="a" language="echo" base="/" session="nb" tabs="run">',
    "  def w",
    "</paidia-playground>",
    '<paidia-playground id="f" language="echo" base="/" session="nb" share tabs="run">',
    "  def y",
    "</paidia-playground>",
    '<paidia-playground id="b" language="echo" base="/" session="nb" tabs="run">',
    "  know w",
    "  know y",
    "  know z",
    "</paidia-playground>",
    '<paidia-playground id="c" language="echo" base="/" tabs="run">',
    "  know w",
    "</paidia-playground>",
    '<paidia-playground id="d" language="echo" base="/" session="nb" tabs="run">',
    "  def z",
    "</paidia-playground>",
    "</main></body>",
    "</html>",
    "",
  ].join("\n"),
);

// Sessions kept between runs (D98): two playgrounds of one session, one without a session, one
// with a share name, whose link's code is foreign, and a chain of two more with share names (D157);
// a press that names the reader's act runs it.
await writeFile(
  join(out, "sessions.html"),
  [
    "<!doctype html>",
    '<html lang="en">',
    '<head><meta charset="utf-8"><title>Playgrounds sessions test</title>',
    '<script type="module" src="/element/define.js"></script></head>',
    "<body><main>",
    '<paidia-playground id="a" language="echo" base="/" session="nb" tabs="run">',
    "  def w",
    "</paidia-playground>",
    '<paidia-playground id="b" language="echo" base="/" session="nb" tabs="run">',
    "  use w",
    "</paidia-playground>",
    '<paidia-playground id="c" language="echo" base="/" tabs="run">',
    "  use w",
    "</paidia-playground>",
    '<paidia-playground id="f" language="echo" base="/" session="nb" share tabs="run">',
    "  use w",
    "</paidia-playground>",
    '<paidia-playground id="g" language="echo" base="/" session="nb" share tabs="run">',
    "  def v",
    "</paidia-playground>",
    '<paidia-playground id="h" language="echo" base="/" session="nb" share depends-on="g" tabs="run">',
    "  use v",
    "</paidia-playground>",
    '<button id="press" type="button" data-pg-act="run">Run</button>',
    "</main></body>",
    "</html>",
    "",
  ].join("\n"),
);

// A playground written by `renderStatic` (D86): its code, and an output computed in advance in
// a slotted copy the element keeps showing. A paragraph after it, for the layout test.
await writeFile(
  join(out, "static-outputs.html"),
  [
    "<!doctype html>",
    '<html lang="en">',
    '<head><meta charset="utf-8"><title>Playgrounds static outputs test</title>',
    '<link rel="stylesheet" href="/element/static.css">',
    '<script type="module" src="/element/define.js"></script></head>',
    "<body><main>",
    renderStatic(
      {
        language: "echo",
        code: 'echo "ahead"\necho "two"',
        markers: "{2}",
        outputs: [
          {
            snapshot: 1,
            output: "run",
            language: "echo",
            status: "ok",
            items: [{ kind: "text/plain", data: "static ahead" }],
          },
        ],
        attributes: { id: "built" },
      },
      { base: "/" },
    ),
    '<p id="after-built">after the playground</p>',
    // The build step's own copy (`paidia pages`, D41): the same box.
    await runPage(
      renderStatic(
        { language: "echo", code: 'echo "pre"', attributes: { id: "filled", precompute: true } },
        { base: "/" },
      ),
      {
        run: async (language) => ({
          outputs: [
            {
              snapshot: 1,
              output: "run",
              language,
              status: "ok",
              // A word and a table wider than the page, whose boxes are the pane's too (D188).
              items: [
                { kind: "text/plain", data: `filled ahead\n${"wide".repeat(200)}` },
                {
                  kind: "application/vnd.playground.table+json",
                  data: {
                    columns: ["step", ...Array.from({ length: 60 }, (_, i) => `r${i}`)],
                    rows: [["one", ...Array.from({ length: 60 }, (_, i) => i)]],
                  },
                },
                { kind: "text/plain", data: "and an item more" },
              ],
            },
          ],
          ended: [],
        }),
        session: async () => [],
      },
    ),
    '<p id="after-filled">after the precomputed one</p>',
    // Longer than the pane gets (D224).
    renderStatic(
      {
        language: "echo",
        code: 'echo "long"',
        outputs: [
          {
            snapshot: 1,
            output: "run",
            language: "echo",
            status: "ok",
            items: [
              { kind: "text/plain", data: Array.from({ length: 60 }, (_, i) => `${i}`).join("\n") },
            ],
          },
        ],
        attributes: { id: "long" },
      },
      { base: "/" },
    ),
    '<p id="after-long">after the long one</p>',
    ...["ltr", "rtl"].flatMap((dir) => [
      `<div dir="${dir}">`,
      renderStatic(
        {
          language: "echo",
          code: 'echo "tests"',
          outputs: [
            {
              snapshot: 1,
              output: "run",
              language: "echo",
              status: "ok",
              items: [
                {
                  kind: "application/vnd.playground.verdicts+json",
                  data: [
                    { name: "adds", ok: true },
                    { name: "sorts", ok: false, message: "not in order:\n  2, 1" },
                    { name: "sums", ok: false, expected: "4", got: "0" },
                  ],
                },
              ],
            },
          ],
          attributes: { id: `tests-${dir}` },
        },
        { base: "/" },
      ),
      `</div><p id="after-tests-${dir}">after the tests</p>`,
    ]),
    // Of a package that shows a group first: the group's copy, its sections (D174).
    await runPage(
      renderStatic(
        { language: "parts", code: "out hi", attributes: { id: "grouped", precompute: true } },
        { base: "/" },
      ),
      {
        run: async (language) => ({
          outputs: [
            {
              snapshot: 1,
              output: "check",
              language,
              status: "ok",
              items: [{ kind: "text/plain", data: "checked ahead" }],
            },
            {
              snapshot: 1,
              output: "run",
              language,
              status: "ok",
              items: [{ kind: "text/x-ansi", data: { stream: "stdout", text: "ran ahead" } }],
            },
          ],
          ended: [],
        }),
        session: async () => [],
        declared: async () =>
          JSON.parse(await readFile(join(root, "tests/packages/parts/source.json"), "utf8")),
      },
    ),
    '<p id="after-grouped">after the group</p>',
    "</main></body>",
    "</html>",
    "",
  ].join("\n"),
);

// What has a place before its script (D80, D86): an output that is not the package's first, one that was not
// computed, one that the page shows nowhere, pictures, the files beside the code, the heights that a site sets (the
// input fields' among them), and an output on its own.
const place = (
  id: string,
  outputs: Record<string, unknown[]>,
  attributes: StaticAttributes = {},
  code = `echo "${id}"`,
  language: keyof typeof declares = "echo",
) =>
  `${renderStatic(
    {
      language,
      code,
      outputs: Object.entries(outputs).map(([output, items]) => ({
        snapshot: 1,
        output,
        language,
        status: "ok",
        items,
      })),
      attributes: { id, ...attributes },
    },
    { base: "/", notes: { comment: "//" }, declared: () => declares[language] },
  )}<p id="after-${id}">after ${id}</p>`;
const declaresOf = async (dir: string) =>
  JSON.parse(await readFile(join(root, dir, "source.json"), "utf8"));
const declares = {
  echo: await declaresOf("packages/conformance/fixtures/echo"),
  parts: await declaresOf("tests/packages/parts"),
};
const words = (data: string) => [{ kind: "text/plain", data }];
const drawing = (size: string) => ({
  kind: "image/svg+xml",
  data: `<svg xmlns="http://www.w3.org/2000/svg" ${size}><title>a drawing</title><rect width="9" height="9"/></svg>`,
});
const apart = (id: string, attributes: string) =>
  `<div><paidia-output id="${id}" ${attributes}></paidia-output></div><p id="after-${id}">after ${id}</p>`;
const pageOfPlaces = (name: string, ...places: string[]) =>
  writeFile(
    join(out, `${name}.html`),
    `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Playgrounds static places test</title>
<link rel="stylesheet" href="/static-places.css">
<link rel="stylesheet" href="/element/static.css">
<script type="module" src="/element/define.js"></script></head>
<body><main>
${places.join("\n")}
</main></body>
</html>
`,
  );
await pageOfPlaces(
  "static-places",
  place(
    "second",
    { run: words("one line"), lines: words("three\nlines\nhere") },
    { tabs: "lines" },
  ),
  place("uncomputed", { run: words("three\nlines\nhere") }, { tabs: "lines" }),
  place("nowhere", { run: words("shown nowhere") }, { tabs: "none" }),
  place("pictures", {
    run: [drawing('width="90pt" height="60pt"'), drawing('viewBox="0 0 20 1"')],
  }),
  place(
    "filed",
    {},
    {},
    ["// @filename: a.echo", "a", "// @filename: b.echo", "b", "// @filename: main.echo", "c"].join(
      "\n",
    ),
  ),
  place("high", { run: words("one line") }),
  place("high-empty", {}),
  place("high-group", {}, {}, "out hi", "parts"),
  place("fields", {}, { inputs: "" }),
  apart("apart", 'for="high-empty"'),
  apart("apart-controls", 'for="high-empty" controls'),
);
// Where an output on its own has a place before its script, and where none (D106).
await pageOfPlaces(
  "static-apart",
  place("drawn", {}),
  apart("apart", 'for="drawn"'),
  apart("apart-none", 'for="drawn" controls chrome="none"'),
  apart("apart-unstyled", 'for="drawn" controls unstyled'),
  apart("apart-compare", 'for="drawn" controls compare="pinned"'),
  apart("apart-hidden", 'for="drawn" controls hidden'),
  apart("apart-given", "controls"),
  apart("apart-lost", 'for="nobody" controls'),
);
// Sizes that the static view cannot know: those that a site's own rules for the parts give, and a graph's.
await pageOfPlaces(
  "static-parts",
  place("parts", { run: words("one line") }),
  place("parts-one", { run: words("one line") }, { tabs: "run" }),
  place("parts-empty", {}, { tabs: "run" }),
  place(
    "graphed",
    {
      graph: [
        {
          kind: "application/vnd.playground.graph+json",
          data: {
            nodes: ["a", "b"].map((id) => ({ id, label: id })),
            edges: [{ from: "a", to: "b" }],
          },
        },
      ],
    },
    { tabs: "graph" },
  ),
);
await writeFile(
  join(out, "static-places.css"),
  `main { max-width: 40rem }
#high, #high-empty { --pg-tab-height: 3.5rem; --pg-output-min-height: 6rem; --pg-line-height: 1.6 }
#high-group { --pg-output-min-height: 16rem }
#fields { --pg-input-min-height: 10rem }
#apart-controls { --pg-output-min-height: 14rem; --pg-border-width: 3px }
#parts::part(tab) { min-height: 4rem }
:is(#parts-one, #parts-empty)::part(caption) { display: none }
:is(#parts, #parts-one, #parts-empty)::part(tabs) { border-bottom: 0 }
:is(#parts, #parts-one, #parts-empty)::part(output) { min-height: 7rem }
:is(#parts, #parts-one, #parts-empty)::part(outdated) { min-height: 3rem }
`,
);

// A playground with notes (D96), written by `renderStatic` and answered as `paidia pages`
// answers, here by a stand-in whose hover is markup: the box shows it as text.
await writeFile(
  join(out, "static-notes.html"),
  [
    "<!doctype html>",
    '<html lang="en">',
    '<head><meta charset="utf-8"><title>Playgrounds static notes test</title>',
    '<link rel="stylesheet" href="/element/static.css">',
    '<script type="module" src="/element/define.js"></script></head>',
    "<body><main>",
    await annotatePage(
      renderStatic(
        {
          language: "echo",
          code: [
            "// @filename: lib.echo",
            "lib",
            "// @filename: main.echo",
            "echo one",
            "//   ^?",
            "// ---cut-start---",
            "echo hidden",
            "// ---cut-end---",
            "echo two",
            "// ---cut-after---",
            "echo after",
          ].join("\n"),
          attributes: { id: "noted" },
        },
        { base: "/", notes: { comment: "//" } },
      ),
      async (_, __, notes) =>
        notes.map((n) => (n.kind === "hover" ? { ...n, text: '<b id="injected">bold</b>' } : n)),
    ),
    '<p id="after-noted">after the playground</p>',
    "</main></body>",
    "</html>",
    "",
  ].join("\n"),
);

// Notes in the editors (D96): one block on each rung (the language server runs on `full`), answered as `paidia pages` answers, here
// by a stand-in, so that the language server's own answer is seen to replace the build's; and a
// block with a file beside its code.
const notedCode = [
  "alpha",
  "// ^?",
  "beta e",
  "//    ^|",
  "// ^^^",
  "// ---cut-start---",
  "hidden",
  "// ---cut-end---",
  "gamma",
  "// ---cut-after---",
  "tail",
].join("\n");
const notedBlock = (
  id: string,
  code: string,
  attributes: StaticAttributes = {},
  answer = "built answer",
) =>
  annotatePage(
    renderStatic(
      { language: "echo", code, attributes: { id, ...attributes } },
      { base: "/", notes: { comment: "//" } },
    ),
    async (_, __, notes) =>
      notes.map((n) =>
        n.kind === "hover"
          ? { ...n, text: answer }
          : n.kind === "completion"
            ? { ...n, items: ["echo-back", "echo-twice"] }
            : n,
      ),
  );
await writeFile(
  join(out, "notes.html"),
  [
    "<!doctype html>",
    '<html lang="en">',
    '<head><meta charset="utf-8"><title>Playgrounds notes test</title>',
    '<link rel="stylesheet" href="/element/static.css">',
    '<script type="module" src="/element/define.js"></script></head>',
    "<body><main>",
    await notedBlock("noted-basic", notedCode, { editor: "basic" }),
    await notedBlock("noted-plain", notedCode, { editor: "plain" }),
    await notedBlock("noted-none", notedCode, { editor: "none" }),
    await notedBlock("noted-full", notedCode),
    await notedBlock(
      "noted-files",
      ["// @filename: lib.echo", "lib line", "// @filename: main.echo", "main line"].join("\n"),
      { editor: "basic" },
    ),
    // A note wider than the box: two rows.
    await notedBlock(
      "noted-long",
      "alpha\n// ^?\nbeta",
      { editor: "basic" },
      "a long answer ".repeat(14).trim(),
    ),
    "</main></body>",
    "</html>",
    "",
  ].join("\n"),
);

// Heights with scripts off against heights once mounted (D80, D106): a code line wider than the
// box on each rung, an item that is only a line feed, two precomputed outputs, a labelled line, and
// a toolbar in a narrow column.
const outputRun = (items: unknown[]) => ({
  snapshot: 1,
  output: "run",
  language: "echo",
  status: "ok",
  items,
});
// The outputs of one are as high with scripts as they are without (D224): their heights are compared.
await writeFile(join(out, "static-height.css"), "#items { --pg-output-max-height: none }\n");
await writeFile(
  join(out, "static-height.html"),
  [
    "<!doctype html>",
    '<html lang="en">',
    '<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">',
    "<title>Playgrounds static height test</title>",
    "<style>body { margin: 0 }</style>",
    '<link rel="stylesheet" href="/static-height.css">',
    '<link rel="stylesheet" href="/element/static.css">',
    '<script type="module" src="/element/define.js"></script></head>',
    "<body><main>",
    `<paidia-playground id="long" language="echo" base="/" tabs="none"><pre><code>echo "${"wide ".repeat(60)}"\n</code></pre></paidia-playground>`,
    `<paidia-playground id="long-plain" editor="plain" language="echo" base="/" tabs="none"><pre><code>echo "${"wide ".repeat(60)}"\n</code></pre></paidia-playground>`,
    `<paidia-playground id="long-basic" editor="basic" language="echo" base="/" tabs="none"><pre><code>echo "${"wide ".repeat(60)}"\n</code></pre></paidia-playground>`,
    `<paidia-playground id="long-none" editor="none" language="echo" base="/" tabs="none"><pre><code>echo "${"wide ".repeat(60)}"\n</code></pre></paidia-playground>`,
    renderStatic(
      {
        language: "echo",
        code: 'echo "feed"',
        outputs: [
          outputRun([
            { kind: "text/x-ansi", data: { stream: "stdout", text: "Hello" } },
            { kind: "text/x-ansi", data: { stream: "stdout", text: "\n" } },
          ]),
        ],
        attributes: { id: "feed" },
      },
      { base: "/" },
    ),
    renderStatic(
      {
        language: "echo",
        code: 'echo "two"',
        outputs: [
          outputRun([{ kind: "text/plain", data: "first output" }]),
          {
            snapshot: 1,
            output: "lines",
            language: "echo",
            status: "ok",
            items: [{ kind: "text/plain", data: "second output" }],
          },
        ],
        attributes: { id: "two" },
      },
      { base: "/" },
    ),
    '<paidia-playground id="bar" language="echo" base="/" tabs="none"><pre><code>echo "bar"</code></pre></paidia-playground>',
    '<paidia-playground id="tabs" language="echo" base="/"><pre><code>echo "tabs"</code></pre></paidia-playground>',
    renderStatic(
      {
        language: "echo",
        code: 'echo "marked"',
        markers: '{"Look":1}',
        attributes: { id: "marked", tabs: "none" },
      },
      { base: "/" },
    ),
    // The steps of a run: the row, the first step and where they end, whatever their number (D198).
    renderStatic(
      {
        language: "echo",
        code: 'echo "trace"',
        outputs: [
          outputRun([
            {
              kind: "application/vnd.playground.trace+json",
              data: {
                steps: Array.from({ length: 150 }, (_, i) => ({
                  title: `step ${i}`,
                  items: [
                    {
                      kind: "application/vnd.playground.table+json",
                      data: {
                        columns: ["name", "value"],
                        rows: [
                          ["i", i],
                          ["j", 2 * i],
                        ],
                      },
                    },
                  ],
                })),
                more: true,
              },
            },
          ]),
        ],
        attributes: { id: "trace" },
      },
      { base: "/" },
    ),
    // The last, for its height: a table of more than a page, a file and a formula (D194).
    renderStatic(
      {
        language: "echo",
        code: 'echo "items"',
        outputs: [
          outputRun([
            {
              kind: "application/vnd.playground.table+json",
              data: { columns: ["n"], rows: Array.from({ length: 101 }, (_, i) => [i]) },
            },
            {
              kind: "application/vnd.playground.file+json",
              data: { name: "ahead.csv", base64: "" },
            },
            {
              kind: "application/mathml+xml",
              data: {
                mathml: "<math><mfrac><mi>a</mi><mi>b</mi></mfrac></math>",
                alt: "a over b",
              },
            },
          ]),
        ],
        attributes: { id: "items" },
      },
      { base: "/", declared: () => declares.echo },
    ),
    // Nothing computed: the tabs alone, by what the package declares.
    renderStatic(
      { language: "echo", code: 'echo "rows"', attributes: { id: "rows" } },
      { base: "/", declared: () => declares.echo },
    ),
    // A folded prelude, whose toggle comes with the editor.
    renderStatic(
      {
        language: "echo",
        code: 'echo "after it"',
        parts: { prelude: 'echo "given"' },
        attributes: { id: "prelude", tabs: "none" },
      },
      { base: "/" },
    ),
    "</main></body>",
    "</html>",
    "",
  ].join("\n"),
);
// Each kind of item that a copy draws with rules of its own (D230): the copy and the pane look the same.
await writeFile(
  join(out, "static-items.html"),
  [
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Playgrounds static items</title>',
    "<style>body { margin: 0 } #kinds { --pg-output-max-height: none }</style>",
    '<link rel="stylesheet" href="/element/static.css">',
    '<script type="module" src="/element/define.js"></script></head><body><main>',
    renderStatic(
      {
        language: "echo",
        code: 'echo "kinds"',
        outputs: [
          outputRun([
            { kind: "text/plain", data: "plainly" },
            {
              kind: "text/x-ansi",
              data: {
                stream: "stdout",
                text: "\u001b[1mboldly\u001b[0m \u001b[31mredly\u001b[0m \u001b[2mdimly\u001b[0m \u001b[3mslanted\u001b[0m\n",
              },
            },
            { kind: "text/x-ansi", data: { stream: "stderr", text: "complained\n" } },
            {
              kind: "application/vnd.playground.diagnostics+json",
              data: [1, 2].map((severity) => ({
                range: { start: { line: 0, character: 0 }, end: { line: 0, character: 4 } },
                severity,
                message: severity === 1 ? "mistaken" : "doubtful",
              })),
            },
            {
              kind: "application/vnd.playground.verdicts+json",
              data: [
                { name: "holding", ok: true },
                {
                  name: "breaking",
                  ok: false,
                  message: "because",
                  expected: "wanted",
                  got: "gotten",
                },
                { name: "enduring", ok: true },
              ],
            },
            {
              kind: "application/vnd.playground.tree+json",
              data: {
                label: "rooted",
                children: [{ label: "branched", children: [{ label: "leafed" }] }],
              },
            },
            {
              kind: "application/vnd.playground.table+json",
              data: { columns: ["headed"], rows: [["celled"]] },
            },
            {
              kind: "application/vnd.playground.code+json",
              data: { language: "echo", text: "coded" },
            },
            {
              kind: "application/vnd.playground.code+json",
              data: {
                language: "echo",
                text: "mapped\nonward",
                mappings: [0, 1].map((line) => {
                  const whole = { start: { line, character: 0 }, end: { line, character: 6 } };
                  return { from: whole, to: whole };
                }),
              },
            },
            {
              kind: "application/vnd.playground.state+json",
              data: {
                groups: ["r", "an address with a label r"].map((name, i) => ({
                  title: ["shortly", "lengthy"][i],
                  cells: [1, 2, 3].map((n) => ({
                    name: `${name}${n}`,
                    value: `${"ab"[i]}valued${n}`,
                  })),
                })),
              },
            },
            {
              kind: "application/vnd.playground.trace+json",
              data: {
                steps: [{ title: "titled", items: [{ kind: "text/plain", data: "stepped" }] }],
                more: true,
              },
            },
            {
              kind: "application/vnd.playground.file+json",
              data: { name: "filed.csv", base64: "" },
            },
            {
              kind: "audio/wav",
              data: {
                // Four samples of silence, 8000 a second.
                base64: "UklGRiwAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQgAAAAAAAAAAAAAAA==",
                alt: "hummed",
                cues: [
                  { startMs: 0, text: "spoken " },
                  { startMs: 0, text: "sung" },
                ],
              },
            },
            { kind: "text/plain", data: "lastly" },
          ]),
        ],
        attributes: { id: "kinds" },
      },
      { base: "/" },
    ),
    "</main></body></html>",
  ].join("\n"),
);
// What a reader without scripts has of a build's playground (D230), as a Markdown fence is written.
const offOf = (id: string, attributes: Record<string, string> = {}) =>
  renderStatic(
    {
      language: "echo",
      code: 'echo "off"',
      parts: { prelude: 'echo "given"' },
      outputs: [outputRun([{ kind: "text/plain", data: "off" }])],
      attributes: { id },
    },
    {
      base: "/",
      highlight: (_, text) => [{ from: 0, to: text.indexOf(" "), classes: "pg-t-keyword" }],
      attributes: { "data-pg-name": "Echo", ...attributes },
      words: { prelude: "Before it" },
    },
  );
await writeFile(
  join(out, "static-off.html"),
  [
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Playgrounds without scripts</title>',
    // As a reset has it: what of the still picture is there is not for it to say.
    "<style>details { display: block } button { display: inline-block }</style>",
    '<link rel="stylesheet" href="/element/static.css">',
    '<script type="module" src="/element/define.js"></script></head><body><main>',
    offOf("off"),
    offOf("off-bare", { chrome: "none" }),
    offOf("off-titled", { title: "Area of a circle" }),
    offOf("off-run", { load: "click" }),
    // As a build before this one wrote it, or a page by hand: its copy is not drawn.
    '<paidia-playground id="off-hand" language="echo" base="/" chrome="none"><pre><code>x</code></pre><div slot="output-run" class="pg-static-output">ahead</div></paidia-playground>',
    "</main></body></html>",
  ].join("\n"),
);

// The same, on a page that links `playground.css` (for `highlight()`'s colours) beside
// `static.css`: the build's `<pre class="pg-static">` on each rung, and a cell that builds on
// another, whose reserved line static.css keeps.
const sheetsBlock = (
  id: string,
  code: string,
  more: { editor?: string; "depends-on"?: string } = {},
) =>
  renderStatic(
    { language: "echo", code, attributes: { id, tabs: "none", ...more } },
    { base: "/" },
  );
await writeFile(
  join(out, "static-sheets.html"),
  [
    "<!doctype html>",
    '<html lang="en">',
    '<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">',
    "<title>Playgrounds static sheets test</title>",
    "<style>body { margin: 0 }</style>",
    '<link rel="stylesheet" href="/element/playground.css">',
    '<link rel="stylesheet" href="/element/static.css">',
    '<script type="module" src="/element/define.js"></script></head>',
    "<body><main>",
    sheetsBlock("sheets-full", `echo "${"wide ".repeat(60)}"`),
    sheetsBlock("sheets-plain", `echo "${"wide ".repeat(60)}"`, { editor: "plain" }),
    sheetsBlock("sheets-none", `echo "${"wide ".repeat(60)}"`, { editor: "none" }),
    sheetsBlock("sheets-first", 'echo "first"'),
    sheetsBlock("sheets-uses", 'echo "uses"', { "depends-on": "sheets-first" }),
    "</main></body>",
    "</html>",
    "",
  ].join("\n"),
);

// Wrapped code (D170), where it can break: after spaces at a line's start, between words, within a
// word wider than the box and beside a tab; two of its lines are marked. In both forms: on `full` and
// `basic`, a cell with a hidden prelude, a site's code without line numbers; `plain`, which wraps in
// its own way; code with a note wider than the box and a hidden line; and code that scrolls.
const wrapCode = [
  "echo first",
  `        indented ${"several words ".repeat(12)}`,
  `word ${"unbroken".repeat(24)} end`,
  `\ttab\tand ${"a tab ".repeat(20)}`,
  "last",
].join("\n");
const wrapBlock = (id: string, more: StaticAttributes = {}, attributes = {}, language = "echo") =>
  renderStatic(
    {
      language,
      code: wrapCode,
      markers: "{2} ins={3}",
      attributes: { id, tabs: "none", ...more },
    },
    { base: "/", attributes },
  );
/** Coloured code with an arrow at each place of a row, so that one meets its end, however wide the box is (D170). */
const wrapArrows = (id: string, more: StaticAttributes = {}) =>
  renderStatic(
    {
      language: "symbols",
      code: Array.from({ length: 7 }, (_, i) => "a".repeat(i) + "abc -> ".repeat(15)).join("\n"),
      attributes: { id, tabs: "none", wrap: true, ...more },
    },
    {
      base: "/",
      attributes: { "data-pg-numbers": "none" },
      highlight: (_, text) =>
        [...text.matchAll(/->/g)].map(({ index }) => ({
          from: index,
          to: index + 2,
          classes: "pg-t-keyword",
        })),
    },
  );
/** The same code with a note after its first line and a hidden line after its second. */
const wrapNoted = () => {
  const [first = "", second = "", ...rest] = wrapCode.split("\n");
  const cut = ["// ---cut-start---", `hidden ${"several words ".repeat(12)}`, "// ---cut-end---"];
  return notedBlock(
    "wrap-noted",
    [first, "//   ^?", second, ...cut, ...rest].join("\n"),
    { wrap: true, tabs: "none" },
    "a long answer ".repeat(14).trim(),
  );
};
await writeFile(
  join(out, "static-wrap.html"),
  [
    "<!doctype html>",
    '<html lang="en">',
    '<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">',
    "<title>Playgrounds wrapped code test</title>",
    '<link rel="stylesheet" href="/static-wrap.css">',
    '<link rel="stylesheet" href="/element/static.css">',
    '<script type="module" src="/element/define.js"></script></head>',
    "<body><main>",
    wrapBlock("wrap-full", { wrap: true }),
    wrapBlock("wrap-basic", { wrap: true, editor: "basic" }),
    wrapBlock("wrap-cell", { wrap: true, "depends-on": "wrap-full" }),
    wrapBlock("wrap-unnumbered", { wrap: true }),
    wrapBlock("wrap-gutterless", { wrap: true }, { disable: "line-numbers" }),
    wrapBlock("wrap-by-language", { wrap: true }, { "data-pg-numbers": "none" }, "symbols"),
    wrapArrows("wrap-arrows"),
    wrapArrows("arrows-plain", { editor: "plain" }),
    wrapBlock("wrap-plain", { wrap: true, editor: "plain" }),
    await wrapNoted(),
    wrapBlock("scrolls"),
    wrapBlock("scrolls-unnumbered"),
    "</main></body>",
    "</html>",
    "",
  ].join("\n"),
);
await writeFile(
  join(out, "static-wrap.css"),
  "body { margin: 0; }\n#wrap-unnumbered, #scrolls-unnumbered { --pg-editor-gutters: none; --pg-editor-padding-inline: 1em 0; }\n",
);

// A precomputed output under a site's own interface tokens (D80): another size, font, line height
// and spacing than the defaults, on a page with its own body text size and line height.
await writeFile(
  join(out, "static-tokens.css"),
  "body { margin: 0; font: 18px/1.6 Georgia, serif }\npaidia-playground { --pg-font: Georgia, serif; --pg-font-size-ui: 0.8em; --pg-space-3: 16px; --pg-space-6: 28px; --pg-line-height: 1.8 }\n#tok13 { --pg-line-height: 1.3 }\n#tok12 { --pg-line-height: 1.2 }\n#tok20 { --pg-line-height: 2 }\n",
);
await writeFile(
  join(out, "static-tokens.html"),
  [
    "<!doctype html>",
    '<html lang="en">',
    '<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">',
    "<title>Playgrounds static tokens test</title>",
    '<link rel="stylesheet" href="/static-tokens.css">',
    '<link rel="stylesheet" href="/element/static.css">',
    '<script type="module" src="/element/define.js"></script></head>',
    "<body><main>",
    renderStatic(
      {
        language: "echo",
        code: 'echo "tokens"',
        outputs: [outputRun([{ kind: "text/plain", data: "one line" }])],
        attributes: { id: "tok" },
      },
      { base: "/" },
    ),
    renderStatic(
      {
        language: "echo",
        code: 'echo "tokens"\necho "two lines"',
        outputs: [outputRun([{ kind: "text/plain", data: "one line" }])],
        attributes: { id: "tok13" },
      },
      { base: "/" },
    ),
    ...["tok12", "tok20"].map((id) =>
      renderStatic(
        {
          language: "echo",
          code: 'echo "tokens"\necho "two lines"\necho "three lines"',
          outputs: [outputRun([{ kind: "text/plain", data: "one line" }])],
          attributes: { id },
        },
        { base: "/" },
      ),
    ),
    renderStatic(
      { language: "echo", code: 'echo "tokens"', attributes: { id: "tok-tabs" } },
      { base: "/" },
    ),
    "</main></body>",
    "</html>",
    "",
  ].join("\n"),
);

// A preset on the static code (D80, D83): `nord` with another code font, as `paidia theme` writes
// it, over the build's code on two rungs.
await writeFile(
  join(out, "static-theme.css"),
  themeCss(customValues("nord", { "font-mono": "Courier, monospace" })),
);
await writeFile(
  join(out, "static-theme.html"),
  [
    "<!doctype html>",
    '<html lang="en">',
    '<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">',
    "<title>Playgrounds static theme test</title>",
    "<style>body { margin: 0 }</style>",
    '<link rel="stylesheet" href="/static-theme.css">',
    '<link rel="stylesheet" href="/element/static.css">',
    '<script type="module" src="/element/define.js"></script></head>',
    "<body><main>",
    renderStatic(
      {
        language: "echo",
        code: 'echo "themed"',
        outputs: [outputRun([{ kind: "text/plain", data: "themed output" }])],
        attributes: { id: "theme-full" },
      },
      { base: "/", highlight: () => [{ from: 0, to: 4, classes: "pg-t-keyword" }] },
    ),
    sheetsBlock("theme-plain", 'echo "themed plain"', { editor: "plain" }),
    "</main></body>",
    "</html>",
    "",
  ].join("\n"),
);

// Outputs computed at build time (D41), by the build step itself.
await writeFile(
  join(out, "precomputed.html"),
  [
    "<!doctype html>",
    '<html lang="en">',
    '<head><meta charset="utf-8"><title>Playgrounds precomputed test</title>',
    '<link rel="stylesheet" href="/element/static.css">',
    '<script type="module" src="/element/define.js"></script></head>',
    "<body><main>",
    '<paidia-playground id="pre" language="echo" base="/" precompute>',
    '  echo "ahead"',
    "</paidia-playground>",
    // The step writes the image as a file of the site (D168); the code's own block, as a build writes it.
    '<paidia-playground id="picture" language="echo" base="/" precompute><pre class="pg-static"><code>image a blue box</code></pre></paidia-playground>',
    '<p id="after-picture">after the picture</p>',
    "</main></body>",
    "</html>",
    "",
  ].join("\n"),
);
// Cells that build on earlier cells (D92): the echo package prints its whole document, so the
// output shows what each cell was run with.
await writeFile(
  join(out, "cells.html"),
  [
    "<!doctype html>",
    '<html lang="en">',
    '<head><meta charset="utf-8"><title>Playgrounds cells test</title>',
    '<script type="module" src="/element/define.js"></script></head>',
    "<body><main>",
    '<paidia-playground id="first" language="echo" base="/" label="First cell" chrome="none">',
    '  <template data-setup>echo "setup of first"</template>',
    '  echo "first"',
    "</paidia-playground>",
    '<paidia-playground id="second" language="echo" base="/" label="Second cell" depends-on="first">',
    '  echo "second"',
    "</paidia-playground>",
    '<paidia-playground id="third" language="echo" base="/" depends-on="second first">',
    '  <template data-prelude>echo "prelude of third"</template>',
    '  echo "third"',
    "</paidia-playground>",
    '<paidia-playground id="loop-a" language="echo" base="/" depends-on="loop-b">',
    '  echo "a"',
    "</paidia-playground>",
    '<paidia-playground id="loop-b" language="echo" base="/" depends-on="loop-a">',
    '  echo "b"',
    "</paidia-playground>",
    '<paidia-playground id="lost" language="echo" base="/" depends-on="nowhere">',
    '  echo "lost"',
    "</paidia-playground>",
    "</main></body>",
    "</html>",
    "",
  ].join("\n"),
);
// A session's cells (D98) with their results from the build (D176): `one` defines a word and is not
// marked, `two` uses it.
await writeFile(
  join(out, "notebook.html"),
  [
    "<!doctype html>",
    '<html lang="en">',
    '<head><meta charset="utf-8"><title>Playgrounds notebook test</title>',
    '<script type="module" src="/element/define.js"></script></head>',
    "<body><main>",
    '<paidia-playground id="one" language="notebook" base="/" session="nb">',
    "  def w",
    "</paidia-playground>",
    '<paidia-playground id="two" language="notebook" base="/" session="nb" depends-on="one" precompute>',
    "  use w",
    "</paidia-playground>",
    // Cells written in the other ways the element reads: the code in a `<pre>` whose class
    // names the language, in a template with hidden text after it, and a `<pre>` to the letter.
    '<!-- <paidia-playground language="notebook" base="/" session="read">def x</paidia-playground> -->',
    '<paidia-playground id="classed" base="/" session="read"><pre><code class="language-notebook">def w\ndef again\n</code></pre></paidia-playground>',
    '<paidia-playground id="templated" language="notebook" base="/" session="read" notes>',
    "  <template data-code>\n    def v\n  </template><template data-after>def u</template>",
    "</paidia-playground>",
    '<paidia-playground id="exact" base="/" session="read" depends-on="classed templated" precompute>' +
      '<pre><code class="language-notebook">\nuse w\nuse v\nuse x\n!\n\n</code></pre></paidia-playground>',
    // Nothing named in `depends-on`: the build ran the cell before, the reader's Run does not.
    '<paidia-playground id="unnamed" language="notebook" base="/" session="read" precompute>',
    "  use w",
    "</paidia-playground>",
    '<paidia-playground id="alone" language="notebook" base="/" precompute><!-- no code --><i slot="run-icon">R</i>use <b>w<!--[--></b></paidia-playground>',
    // A result with no hash of its document: it is shown, and says nothing of being stale.
    '<paidia-playground id="older" language="notebook" base="/" precompute>',
    "  use w",
    '<template data-outputs>[{"snapshot":1,"output":"session","language":"notebook","items":[{"kind":"text/plain","data":"from a build without a hash"}],"status":"ok"}]</template>',
    "</paidia-playground>",
    "</main></body>",
    "</html>",
    "",
  ].join("\n"),
);
await buildPages(out, { playgrounds: out, only: ["outputs"], timeoutMs: 20_000 });

// A proof whose states the build wrote (D199): a site of its own, `goals/`, with its file of states
// beside the page.
await mkdir(join(out, "goals"), { recursive: true });
await writeFile(
  join(out, "goals", "index.html"),
  [
    "<!doctype html>",
    '<html lang="en">',
    '<head><meta charset="utf-8"><title>Playgrounds proof states test</title>',
    '<script type="module" src="/element/define.js"></script></head>',
    "<body><main>",
    '<paidia-playground id="g" language="steps" base="/" toolbar="step-back step step-to" data-build="states">',
    "  <pre><code>intro n.\nintro m.\nsimpl.\n</code></pre>",
    "</paidia-playground>",
    "</main></body>",
    "</html>",
    "",
  ].join("\n"),
);
await buildPages(join(out, "goals"), { playgrounds: out, only: ["states"], timeoutMs: 20_000 });
// The same page and file for the package that runs on a remote only: the build above ran the worker
// of `steps`; the page of `steps-remote` shows what it gave, for a site that operates no remote.
{
  const page = await readFile(join(out, "goals", "index.html"), "utf8");
  const [name] = await readdir(join(out, "goals", "paidia-states"));
  const states = await readFile(join(out, "goals", "paidia-states", name ?? ""), "utf8");
  await mkdir(join(out, "goals-remote", "paidia-states"), { recursive: true });
  await writeFile(
    join(out, "goals-remote", "index.html"),
    page.replace('language="steps"', 'language="steps-remote"'),
  );
  await writeFile(
    join(out, "goals-remote", "paidia-states", name ?? ""),
    states.replace('"language":"steps"', '"language":"steps-remote"'),
  );
}

// Code before the reader's (D49): a setup and a prelude as child templates.
await writeFile(
  join(out, "prelude.html"),
  [
    "<!doctype html>",
    '<html lang="en">',
    '<head><meta charset="utf-8"><title>Playgrounds prelude test</title>',
    '<script type="module" src="/element/define.js"></script></head>',
    "<body><main>",
    '<paidia-playground id="pre" language="echo" base="/">',
    '  <template data-setup>echo "from the setup"</template>',
    "  <template data-prelude>",
    '    echo "from the prelude"',
    "    !prelude",
    "  </template>",
    '  echo "code"',
    "  !wrong",
    "</paidia-playground>",
    "</main></body>",
    "</html>",
    "",
  ].join("\n"),
);

// Code the page fixes beside the reader's (D197): the prelude and the text after the code, shown,
// on every rung, written by `renderStatic`; and the same page without the script, which is all a
// reader with no script has.
const fixedBlock = (
  id: string,
  editor: string,
  more: StaticAttributes = {},
  code = 'echo "yours"\n!wrong',
  setup: string | undefined = 'echo "setup"',
) =>
  renderStatic(
    {
      language: "echo",
      code,
      attributes: { id, editor, tabs: "none", ...more },
      parts: {
        ...(setup ? { setup } : {}),
        prelude: 'echo "head"\n!bad',
        after: 'echo "tail"\n!worse',
      },
      shown: ["prelude", "after"],
    },
    { base: "/" },
  );
const fixedPage = (title: string, script: boolean, blocks: string[]) =>
  [
    "<!doctype html>",
    '<html lang="en">',
    `<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title>`,
    '<link rel="stylesheet" href="/element/static.css">',
    script ? '<script type="module" src="/element/define.js"></script>' : "",
    "</head>",
    "<body><main>",
    ...blocks,
    "</main></body>",
    "</html>",
    "",
  ].join("\n");
const fixedRungs = ["full", "basic", "plain", "none"];
await writeFile(
  join(out, "fixed.html"),
  fixedPage(
    "Playgrounds fixed code test",
    true,
    fixedRungs.map((rung) => fixedBlock(rung, rung)),
  ),
);
// An author's notes on lines (D206), per rung: on the prelude and the text after the code too, on a
// line wider than a phone, on one that fills its row, and one of several lines; and the same page
// without the script. The text after it asks for nothing: no language server answers these.
const lineNotes = [
  'echo "yours"',
  "// @note: Where it **starts**: see [the docs](https://example.com/start).",
  'echo "plain"',
  `echo "${"wide ".repeat(16).trim()}"`,
  "// @note: Too `wide` for a phone.",
  "// @note:",
  "// @note: A second paragraph, with <b>markup</b>.",
].join("\n");
const lineNotesBlock = (rung: string) =>
  renderStatic(
    {
      language: "echo",
      code: lineNotes,
      attributes: { id: rung, editor: rung, tabs: "none" },
      parts: {
        prelude: 'echo "head"\n// @note: Given, before yours.\necho "neck"',
        after: 'echo "tail"\n// @note: Given, after yours.',
      },
      shown: ["prelude", "after"],
    },
    { base: "/", notes: { comment: "//" } },
  );
for (const [name, script] of [
  ["line-notes.html", true],
  ["line-notes-static.html", false],
] as const)
  await writeFile(
    join(out, name),
    fixedPage("Playgrounds line notes test", script, fixedRungs.map(lineNotesBlock)),
  );

// Where the editor takes over from the drawn code, each followed by a paragraph that must not move:
// the line numbers' width (9 and 10, 99 and 100 lines in all, the two fixed parts four of them), a
// line that wraps and one that scrolls sideways.
const lines = (n: number) => Array.from({ length: n }, (_, i) => `echo "line ${i + 1}"`).join("\n");
const longLine = `echo "${"a long line of words ".repeat(12)}"`;
const sized: [string, string, StaticAttributes][] = [
  ["n9", lines(5), {}],
  ["n10", lines(6), {}],
  ["n99", lines(95), {}],
  ["n100", lines(96), {}],
  ["wrapped", longLine, { wrap: true }],
  ["wrapped100", `${lines(94)}\n${longLine}`, { wrap: true }],
  ["wide", longLine, {}],
];
await writeFile(
  join(out, "fixed-sizes.html"),
  fixedPage(
    "Playgrounds fixed code, sizes",
    true,
    sized.flatMap(([id, code, more]) => [
      fixedBlock(id, "full", more, code, ""),
      `<p id="after-${id}">after ${id}</p>`,
    ]),
  ),
);
// With no setup, the document's first line is the prelude's: a definition goes there.
await writeFile(
  join(out, "fixed-definition.html"),
  fixedPage("Playgrounds fixed code, definition", true, [
    fixedBlock("full", "full", {}, 'echo "yours"\n!wrong', ""),
  ]),
);
// A prelude that comes after the editor is made, and changes, and goes.
await writeFile(
  join(out, "fixed-later.html"),
  fixedPage("Playgrounds fixed code, a prelude that comes later", true, [
    // The wish is the site's own attribute: with no prelude there is no template to flag.
    renderStatic(
      {
        language: "echo",
        code: 'echo "yours"',
        attributes: { id: "later", editor: "basic", tabs: "none" },
      },
      { base: "/" },
    ).replace("<paidia-playground ", '<paidia-playground shown="prelude" '),
  ]),
);
// What content may run beside the reader's code (D197, D139): `<template data-after>` is read only
// where the text stands on the page. Per rung: a template with no flag (and no `notes`), one with
// `data-shown`, and two templates, the flag on the second, which is not the one the element reads.
const contentBlock = (id: string, editor: string, templates: string) =>
  `<paidia-playground language="echo" base="/" id="${id}" editor="${editor}"><pre class="pg-static"><code>echo "mine"\n</code></pre>${templates}</paidia-playground>`;
await writeFile(
  join(out, "fixed-content.html"),
  fixedPage(
    "Playgrounds fixed code from content",
    true,
    ["full", "plain", "none"].flatMap((rung) => [
      contentBlock(`hidden-${rung}`, rung, '<template data-after>echo "SECRET"</template>'),
      contentBlock(
        `shown-${rung}`,
        rung,
        '<template data-after data-shown>echo "VISIBLE"</template>',
      ),
      contentBlock(
        `two-${rung}`,
        rung,
        '<template data-after>echo "FIRST"</template><template data-after data-shown>echo "SECOND"</template>',
      ),
    ]),
  ),
);
await writeFile(
  join(out, "fixed-static.html"),
  fixedPage("Playgrounds fixed code, no script", false, [fixedBlock("full", "full")]),
);

// A host page: the script, and elements the tests make.
await writeFile(
  join(out, "host.html"),
  [
    "<!doctype html>",
    '<html lang="en">',
    '<head><meta charset="utf-8"><title>Playgrounds host test</title>',
    '<script type="module" src="/element/define.js"></script></head>',
    "<body><main></main></body>",
    "</html>",
    "",
  ].join("\n"),
);

// Under a nested base, as `lib.mkPlaygrounds pkgs { base; compact = true; precompress = true; }` builds it, with a
// package whose worker loads a `.wasm` file: `compact` stores it as a gzip stream (D257).
const nested = "/chat/paidia/";
await assembleSite({
  out: join(out, nested),
  base: nested,
  frames,
  element,
  packages: dirs.filter((dir) => ["echo", "lambda-template-rust"].includes(basename(dir))),
  compact: true,
  precompress: true,
});
await writeFile(
  join(out, "nested.html"),
  [
    "<!doctype html>",
    '<html lang="en">',
    '<head><meta charset="utf-8"><title>Playgrounds under a nested base</title>',
    `<script type="module" src="${nested}element/define.js"></script></head>`,
    "<body><main>",
    `<paidia-playground id="nested" language="echo" base="${nested}">`,
    '  echo "nested"',
    "</paidia-playground>",
    ...(built
      ? [
          `<paidia-playground id="compact" language="lambda-template-rust" base="${nested}">`,
          "  id = \\x. x;",
          "  id id",
          "</paidia-playground>",
        ]
      : []),
    "</main></body>",
    "</html>",
    "",
  ].join("\n"),
);

// A phone's page: a viewport meta, and the λ-calculus's five outputs beside the echo's.
await writeFile(
  join(out, "narrow.html"),
  [
    "<!doctype html>",
    '<html lang="en">',
    '<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">',
    "<title>Playgrounds on a narrow screen</title>",
    '<script type="module" src="/element/define.js"></script></head>',
    "<body><main>",
    '<paidia-playground id="echo" language="echo" base="/">',
    '  echo "one"',
    "</paidia-playground>",
    '<paidia-playground id="lambda" language="lambda-template" base="/">',
    "  two = \\f. \\x. f (f x);",
    "  two two",
    "</paidia-playground>",
    '<paidia-playground id="checker" language="checker" base="/">',
    "  done",
    "</paidia-playground>",
    "</main></body>",
    "</html>",
    "",
  ].join("\n"),
);

// The site colours the code outside `static.html`'s playgrounds in a layer before the framework's.
await writeFile(
  join(out, "static-site.css"),
  "@layer site { .pg-t-keyword { color: rgb(9, 9, 9) } }\n",
);
// The static view (D80): a page's own `<pre><code>`, drawn by static.css before and without
// scripts. Each is followed by a paragraph whose position the tests watch. The classed one, whose
// `<code>` names the language, shows its outputs.
// The bare ones have no frame, toolbar or tabs.
// The last block is the page's other code.
await writeFile(
  join(out, "static.html"),
  [
    "<!doctype html>",
    '<html lang="en">',
    '<head><meta charset="utf-8"><title>Playgrounds static view test</title>',
    '<link rel="stylesheet" href="/static-site.css">',
    '<link rel="stylesheet" href="/element/static.css">',
    '<script type="module" src="/element/define.js"></script></head>',
    "<body><main>",
    '<paidia-playground id="wrap" language="echo" base="/" tabs="none">',
    '<pre><code>echo "static one"\nShout\n</code></pre>',
    "</paidia-playground>",
    '<p id="after-wrap">after the wrap</p>',
    '<paidia-playground id="classed" base="/">',
    '<pre><code class="language-echo"><span class="pg-t-keyword">echo</span> "static three"</code></pre>',
    "</paidia-playground>",
    '<p id="after-classed">after the class</p>',
    '<paidia-playground id="bare" language="echo" base="/" chrome="none">',
    '<pre><code>echo "static four"</code></pre>',
    "</paidia-playground>",
    '<p id="after-bare">after the bare one</p>',
    // What a generator writes for the code "echo trail" and an empty line after it.
    '<paidia-playground id="trail" language="echo" base="/" tabs="none">',
    '<pre><code>echo "trail"\n\n</code></pre>',
    "</paidia-playground>",
    '<p id="after-trail">after the trailing line</p>',
    // Wrapped (D170): a word wider than the box after spaces at the line's start.
    '<paidia-playground id="long" wrap language="echo" base="/" tabs="none">',
    `<pre><code>echo "long"\n        ${"long".repeat(60)} end</code></pre>`,
    "</paidia-playground>",
    '<p id="after-long">after the wrapped code</p>',
    '<pre id="site-pre"><code><span class="pg-t-keyword">echo</span> "no playground"</code></pre>',
    "</main></body>",
    "</html>",
    "",
  ].join("\n"),
);

// `data-upgrade` on the script (D80): a block's `data-pg-*` the allowlist knows, ones it
// does not, a language the index lacks, and a block that is no playground's.
await writeFile(
  join(out, "upgrade.html"),
  [
    "<!doctype html>",
    '<html lang="en">',
    '<head><meta charset="utf-8"><title>Playgrounds upgrade test</title>',
    '<link rel="stylesheet" href="/element/static.css">',
    '<script type="module" src="/element/define.js" data-upgrade></script></head>',
    "<body><main>",
    '<pre id="plain-pre" data-pg-label="Plain pre" data-pg-tabs="none"><code id="plain" class="language-echo" data-pg-id="up-one" data-pg-depends-on="up-zero other" data-pg-markers=\'{1} /\\d+/ "echo" ins={2} del=/x/\' data-pg-argv="--fast" data-pg-title="A title" data-pg-src="/evil.js" data-pg-integrity="sha384-x" data-pg-remote="wss://evil.example/" data-pg-base="/evil/" data-pg-scope="s" data-pg-storage="local" data-pg-storage-key="k" data-pg-share="x" data-pg-load="eager" data-pg-onclick="alert(1)">echo "upgraded"\nShout\n</code></pre>',
    '<pre id="unknown"><code class="language-nosuchlanguage">print(1)</code></pre>',
    '<pre id="no-class"><code>no language</code></pre>',
    '<pre id="taken"><code class="language-echo" data-pg-id="location" data-pg-tabs="none">echo "id taken"</code></pre>',
    "</main></body>",
    "</html>",
    "",
  ].join("\n"),
);

// `data-upgrade` on a script in the body: read from the one tag in <head> only, as embed.js reads
// its data-* (D88), so it wraps nothing.
await writeFile(
  join(out, "upgrade-body.html"),
  [
    "<!doctype html>",
    '<html lang="en">',
    '<head><meta charset="utf-8"><title>Playgrounds upgrade in the body</title></head>',
    "<body><main>",
    '<pre id="plain-pre"><code id="plain" class="language-echo">echo "stays"</code></pre>',
    '<script type="module" src="/element/define.js" data-upgrade></script>',
    "</main></body>",
    "</html>",
    "",
  ].join("\n"),
);

// A page that morphs its content (D128): idiomorph, the algorithm of htmx 4 and Turbo 8, is the
// page's own `morph(html)`; `data-upgrade` observes, so a plain block the morph brings is upgraded.
await cp(join("node_modules", "idiomorph", "dist", "idiomorph.esm.js"), join(out, "idiomorph.js"));
await writeFile(
  join(out, "morph.js"),
  'import { Idiomorph } from "/idiomorph.js";\nwindow.morph = (html) => Idiomorph.morph(document.getElementById("app"), html, { morphStyle: "innerHTML" });\n',
);
await writeFile(
  join(out, "morph.html"),
  [
    "<!doctype html>",
    '<html lang="en">',
    '<head><meta charset="utf-8"><title>Playgrounds morph test</title>',
    '<script type="module" src="/element/define.js" data-upgrade></script>',
    '<script type="module" src="/morph.js"></script></head>',
    '<body><main id="app">',
    '<paidia-playground id="m1" language="echo" base="/" tabs="none"><pre><code>echo "one"</code></pre></paidia-playground>',
    "</main></body>",
    "</html>",
    "",
  ].join("\n"),
);

// Provenance (D115): a package nobody listed, and a cell that builds on a foreign cell.
await writeFile(
  join(out, "provenance.html"),
  [
    "<!doctype html>",
    '<html lang="en">',
    '<head><meta charset="utf-8"><title>Playgrounds provenance test</title>',
    '<script type="module" src="/element/define.js"></script></head>',
    "<body><main>",
    // A package from a directory the page did not list (`/chat/paidia/`), a cell of the site's
    // own, a cell a share link fills in, and a cell of the site's that builds on that one.
    '<paidia-playground id="alt" language="echo" base="/chat/paidia/">',
    '  echo "alt"',
    "</paidia-playground>",
    '<paidia-playground id="own" language="echo" base="/">',
    '  echo "own"',
    "</paidia-playground>",
    '<paidia-playground id="fc" language="echo" base="/" share>',
    '  echo "fc"',
    "</paidia-playground>",
    '<paidia-playground id="pc" language="echo" base="/" depends-on="fc">',
    '  echo "pc"',
    "</paidia-playground>",
    // A playground a share link fills in that keeps the reader's edits.
    '<paidia-playground id="kept" language="echo" base="/" share storage="local" storage-key="provenance-kept">',
    '  echo "kept"',
    "</paidia-playground>",
    "</main></body>",
    "</html>",
    "",
  ].join("\n"),
);

// Marked playgrounds (D123): what runs by itself, and what does not. A read-only playground takes
// no share link or stored program (D117), so those two have an editor. The spacer is a stylesheet's,
// since a page's policy allows no `style` attribute.
await writeFile(join(out, "autorun.css"), ".spacer { height: 300vh; }\n");
const marked = (id: string, attributes: string, code: string) =>
  `<paidia-playground id="${id}" language="echo" base="/"${attributes}>${code}</paidia-playground>`;
const autorunPage = (script: string) =>
  [
    "<!doctype html>",
    '<html lang="en">',
    '<head><meta charset="utf-8"><title>Playgrounds autorun test</title>',
    '<link rel="stylesheet" href="/autorun.css">',
    `<script type="module" src="${script}"></script></head>`,
    "<body><main>",
    marked("first", ' editor="none" autorun', 'echo "first"'),
    marked("second", ' editor="none" autorun', 'echo "second"'),
    marked("plain", ' editor="none"', 'echo "plain"'),
    // A script's later write, a share link and a stored program: not the page's markup.
    marked("late", ' editor="none" autorun', 'echo "markup"'),
    marked("shared", " autorun share", 'echo "page text"'),
    marked("kept", ' autorun storage="local" storage-key="autorun-kept"', 'echo "page text"'),
    // A package from a directory the site did not list: its page code never runs by itself.
    '<paidia-playground id="alien" language="echo" base="/chat/paidia/" editor="none" autorun>echo "alien"</paidia-playground>',
    marked("last", ' editor="none" autorun', 'echo "last"'),
    '<div class="spacer"></div>',
    marked("far", ' editor="none" autorun', 'echo "far"'),
    // Changed by a script before its chunk loads, which is near the viewport: not the markup's text.
    marked("edited", ' editor="none" autorun', 'echo "markup"'),
    // A feature puts a stranger's file beside it before it is near.
    marked("beside", ' editor="none" autorun', 'echo "beside"'),
    "</main></body>",
    "</html>",
    "",
  ].join("\n");
await writeFile(join(out, "autorun.html"), autorunPage("/element/define.js"));

// A server's Markdown (D122): one playground of the `roles` package per row of the markup
// switch's table, whose language server answers a hover with the row's text as Markdown.
const markupPage = (script: string) =>
  [
    "<!doctype html>",
    '<html lang="en">',
    '<head><meta charset="utf-8"><title>Playgrounds markup test</title>',
    `<script type="module" src="${script}"></script></head>`,
    "<body><main>",
    ...Object.values(ROWS).map(
      (markdown, i) =>
        `<paidia-playground id="row${i}" language="roles" base="/">md:${markdown
          .replaceAll("&", "&amp;")
          .replaceAll("<", "&lt;")}</paidia-playground>`,
    ),
    "</main></body>",
    "</html>",
    "",
  ].join("\n");
await writeFile(join(out, "markup.html"), markupPage("/element/define.js"));

await buildHarness(out);
await buildShared(out);

// The same packages, built for a network list (D105): one switch lowered, the renderers the
// default's built-in ones (D119; the renderers have a build of their own below).
const networkOut = `${out}-network`;
await rm(networkOut, { recursive: true, force: true });
await mkdir(networkOut, { recursive: true });
await assembleSite({
  out: networkOut,
  frames,
  element,
  packages: dirs,
  network: NETWORK,
});
// `sandbox.js` is the page's script: it loads `define.js` and configures the same values.
// The escape package reads its origins from its program's text (tests/packages/escape/worker.js).
const origins = `site=${NETWORK_FULL} listed=${LISTED} unlisted=${UNLISTED}`;
await writeFile(
  join(networkOut, "network.html"),
  [
    "<!doctype html>",
    '<html lang="en">',
    '<head><meta charset="utf-8"><title>Playgrounds network test</title>',
    '<script type="module" src="/element/sandbox.js"></script></head>',
    "<body><main>",
    // The page's own program, and one a share link fills in.
    `<paidia-playground id="own" language="escape" base="/">${origins}</paidia-playground>`,
    `<paidia-playground id="linked" language="escape" base="/" share>${origins}</paidia-playground>`,
    "</main></body>",
    "</html>",
    "",
  ].join("\n"),
);
// The unlisted package directory and the provenance page, on the network site too.
await assembleSite({
  out: join(networkOut, nested),
  base: nested,
  frames,
  element,
  packages: [join(parts, "packages", "echo")],
  network: NETWORK,
});
await writeFile(
  join(networkOut, "provenance.html"),
  [
    "<!doctype html>",
    '<html lang="en">',
    '<head><meta charset="utf-8"><title>Playgrounds provenance test</title>',
    '<script type="module" src="/element/sandbox.js"></script></head>',
    "<body><main>",
    // A package from a directory the page did not list (`/chat/paidia/`), a cell of the site's
    // own, a cell a share link fills in, and a cell of the site's that builds on that one.
    '<paidia-playground id="alt" language="echo" base="/chat/paidia/">',
    '  echo "alt"',
    "</paidia-playground>",
    '<paidia-playground id="own" language="echo" base="/">',
    '  echo "own"',
    "</paidia-playground>",
    '<paidia-playground id="fc" language="echo" base="/" share>',
    '  echo "fc"',
    "</paidia-playground>",
    '<paidia-playground id="pc" language="echo" base="/" depends-on="fc">',
    '  echo "pc"',
    "</paidia-playground>",
    "</main></body>",
    "</html>",
    "",
  ].join("\n"),
);

await buildHarness(networkOut);

// The same packages, built for package renderers (D109 row 12, D119): one switch lowered, no
// network. The hostile renderer and the linked outputs need renderers that run.
const renderersOut = `${out}-renderers`;
await rm(renderersOut, { recursive: true, force: true });
await mkdir(renderersOut, { recursive: true });
await assembleSite({ out: renderersOut, frames, element, packages: dirs, renderers: "package" });
await writeFile(
  join(renderersOut, "renderers.html"),
  [
    "<!doctype html>",
    '<html lang="en">',
    '<head><meta charset="utf-8"><title>Playgrounds renderers test</title>',
    '<script type="module" src="/element/sandbox.js"></script></head>',
    "<body><main>",
    // A package's own kind of output, and an HTML one, drawn by the package renderers the build allows.
    '<paidia-playground id="rich" language="echo" base="/" scope="rich" share>',
    '  echo "rich"',
    "</paidia-playground>",
    // The hostile package's program a share link fills in: foreign code, at the default.
    `<paidia-playground id="linked" language="escape" base="/" share>${origins}</paidia-playground>`,
    "</main></body>",
    "</html>",
    "",
  ].join("\n"),
);
// A hostile renderer in its frame (D105): the probe's ports are the program's text.
await writeFile(
  join(renderersOut, "escape-renderer.html"),
  [
    "<!doctype html>",
    '<html lang="en">',
    '<head><meta charset="utf-8"><title>Playgrounds renderer escape test</title>',
    '<script type="module" src="/element/sandbox.js"></script></head>',
    "<body><main>",
    '<paidia-playground id="p" language="escape-renderer" base="/">',
    "  udp=0 tcp=0",
    "</paidia-playground>",
    "</main></body>",
    "</html>",
    "",
  ].join("\n"),
);

// A drawn web page (D13), by the framework and by a renderer of the package's own.
await writeFile(
  join(renderersOut, "page.html"),
  [
    "<!doctype html>",
    '<html lang="en">',
    '<head><meta charset="utf-8"><title>Playgrounds page test</title>',
    '<script type="module" src="/element/sandbox.js"></script></head>',
    "<body><main>",
    '<paidia-playground id="p" language="page" base="/">&lt;p>one&lt;/p></paidia-playground>',
    "</main></body>",
    "</html>",
    "",
  ].join("\n"),
);

// The same, where the site's page goes around the reader's part.
await writeFile(
  join(renderersOut, "page-around.html"),
  [
    "<!doctype html>",
    '<html lang="en">',
    '<head><meta charset="utf-8"><title>Playgrounds page test</title>',
    '<script type="module" src="/element/sandbox.js"></script></head>',
    "<body><main>",
    '<paidia-playground id="p" language="page" base="/" notes>',
    "<template data-setup>&lt;!doctype html>&lt;html lang=nl>&lt;style>.card p { color: rgb(1, 2, 3) }",
    "&lt;/style>&lt;main class=card></template>",
    "<pre><code>&lt;p>one&lt;/p></code></pre>",
    "<template data-after>&lt;/main>&lt;footer>the site's&lt;/footer></template>",
    "</paidia-playground>",
    "</main></body>",
    "</html>",
    "",
  ].join("\n"),
);

// Outputs that link to the document (D39).
await writeFile(
  join(renderersOut, "links.html"),
  [
    "<!doctype html>",
    '<html lang="en">',
    '<head><meta charset="utf-8"><title>Playgrounds links test</title>',
    '<script type="module" src="/element/sandbox.js"></script></head>',
    "<body><main>",
    '<paidia-playground id="links" language="links" base="/">',
    "  alpha",
    "  beta",
    "  gamma",
    "</paidia-playground>",
    "</main></body>",
    "</html>",
    "",
  ].join("\n"),
);

// Marks, bands, a diff fence and a compare (D90). The first block is also written for scripts off.
await writeFile(
  join(renderersOut, "marks.html"),
  [
    "<!doctype html>",
    '<html lang="en">',
    '<head><meta charset="utf-8"><title>Playgrounds marks test</title>',
    '<link rel="stylesheet" href="/element/static.css">',
    '<script type="module" src="/element/sandbox.js"></script></head>',
    "<body><main>",
    '<paidia-playground id="mk" language="links" base="/" bands toolbar="run pin" markers="{1} ins={3} &quot;beta&quot;">',
    '  <pre class="pg-static"><code><mark class="pg-line-mark">alpha',
    "</mark>beta",
    '<ins class="pg-line-ins">gamma</ins></code></pre>',
    "</paidia-playground>",
    '<paidia-output id="cmp" for="mk" output="run" compare="pinned"></paidia-output>',
    '<paidia-playground id="df" language="links" base="/" diff><pre class="pg-static"><code> alpha',
    "-beta",
    "+BETAX",
    " gamma</code></pre></paidia-playground>",
    '<p id="after">after</p>',
    '<paidia-playground id="no" language="links" base="/" editor="none" diff><pre class="pg-static"><code> alpha',
    "-beta",
    "+BETAX",
    " gamma</code></pre></paidia-playground>",
    "</main></body>",
    "</html>",
    "",
  ].join("\n"),
);

await buildHarness(renderersOut);

// The same packages, built to refuse every `autorun` mark (D123): one switch lowered.
const autorunOut = `${out}-autorun`;
await rm(autorunOut, { recursive: true, force: true });
await mkdir(autorunOut, { recursive: true });
await assembleSite({ out: autorunOut, frames, element, packages: dirs, autorun: "off" });
await writeFile(join(autorunOut, "autorun.css"), ".spacer { height: 300vh; }\n");
await writeFile(join(autorunOut, "autorun.html"), autorunPage("/element/sandbox.js"));

// The same packages, built to show a server's Markdown as text (D122): one switch lowered.
const markupOut = `${out}-markup`;
await rm(markupOut, { recursive: true, force: true });
await mkdir(markupOut, { recursive: true });
await assembleSite({ out: markupOut, frames, element, packages: dirs, markup: "text" });
await writeFile(join(markupOut, "markup.html"), markupPage("/element/sandbox.js"));
console.log(`prepared ${out}, ${networkOut}, ${renderersOut}, ${autorunOut} and ${markupOut}`);
