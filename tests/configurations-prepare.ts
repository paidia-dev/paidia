/**
 * Builds what `tests/configurations.spec.ts` serves (docs/plan.md D108), into
 * `.cache/configurations` (or the given directory):
 *
 *   site/    a playgrounds directory (the frame documents, the element, the echo fixture
 *            and, from PLAYGROUND_PACKAGES, the built templates) with a page per
 *            configuration; `headless/`, a script bundled by Vite from
 *            `configurations-headless.ts`, and its page
 *   embed/   the CDN layout `tests/embed-prepare.ts` writes: `embed.js`, the elements,
 *            the echo fixture as an npm package
 *
 *   node tests/configurations-prepare.ts [out]
 *
 * PLAYGROUND_PACKAGES, if set, is a directory of built language packages (one
 * subdirectory each, named by id), as for tests/prepare.ts.
 */
import { execFileSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "vite";
import { assemble, type ManifestSource } from "../packages/build/assemble.ts";
import { hasSideEffects } from "../packages/element/side-effects.ts";
import { assembleSite } from "../packages/build/site.ts";
import { buildElement } from "../packages/element/build.ts";
import { buildFrames } from "../packages/frame/build.ts";
import { load } from "../packages/markdown/fences.ts";
import { renderStatic } from "../packages/static/index.ts";

const root = join(import.meta.dirname, "..");
const out = process.argv[2] ?? join(root, ".cache", "configurations");
const site = join(out, "site");

/** The code each language's pages show, and a line its Run prints. */
const CODE: Record<string, { code: string; prints: string }> = {
  echo: { code: 'echo "configured"\nShout', prints: 'echo "configured"' },
  "lambda-template": { code: "id = \\x. x;\nid id", prints: "λx. x" },
  "lambda-template-rust": { code: "id = \\x. x;\nid id", prints: "λx. x" },
  // Two workers, one per role (D113): Run and `basic` must not fetch the language server's.
  roles: { code: "one", prints: "from roles: one" },
};

await rm(out, { recursive: true, force: true });
await mkdir(site, { recursive: true });
const parts = await mkdtemp(join(tmpdir(), "configurations-parts-"));
const frames = join(parts, "frames");
await buildFrames(frames);
const element = join(parts, "element");
await buildElement(element);

const dirs: string[] = [];
const echo = join(parts, "packages", "echo");
await cp(join(root, "packages", "conformance", "fixtures", "echo"), echo, { recursive: true });
await assemble(
  echo,
  JSON.parse(await readFile(join(echo, "source.json"), "utf8")) as ManifestSource,
);
dirs.push(echo);
const roles = join(parts, "packages", "roles");
await cp(join(root, "tests", "packages", "roles"), roles, { recursive: true });
await assemble(
  roles,
  JSON.parse(await readFile(join(roles, "source.json"), "utf8")) as ManifestSource,
);
dirs.push(roles);
const built = process.env["PLAYGROUND_PACKAGES"];
const languages = ["echo", "roles"];
if (built)
  for (const id of await readdir(built)) {
    if (!(id in CODE)) continue;
    const target = join(parts, "packages", id);
    await cp(join(built, id), target, { recursive: true, dereference: true });
    // Store files are read-only; a later prepare removes this directory.
    execFileSync("chmod", ["-R", "u+w", target]);
    dirs.push(target);
    languages.push(id);
  }
await assembleSite({ out: site, frames, element, packages: dirs });

/** A page of the site: the head's extra lines, the body. */
const page = (title: string, head: string[], body: string[]) =>
  [
    "<!doctype html>",
    '<html lang="en">',
    `<head><meta charset="utf-8"><title>${title}</title>`,
    '<link rel="stylesheet" href="/element/static.css">',
    '<link rel="stylesheet" href="/configurations.css">',
    ...head,
    "</head>",
    "<body><main>",
    ...body,
    "</main></body>",
    "</html>",
    "",
  ].join("\n");
const define = '<script type="module" src="/element/define.js"></script>';
const escapeHtml = (text: string) =>
  text.replace(/[&<>]/g, (c) => (c === "&" ? "&amp;" : c === "<" ? "&lt;" : "&gt;"));
/** A playground with its code as the static view. */
const playground = (language: string, attributes = "") =>
  `<paidia-playground id="p" language="${language}" base="/"${attributes}><pre><code>${escapeHtml(CODE[language]?.code ?? "")}</code></pre></paidia-playground>`;

// The spacer puts a playground three viewports below the top; a page's CSP allows no `style` attribute.
await writeFile(join(site, "configurations.css"), ".spacer { height: 300vh; }\n");
await writeFile(
  join(site, "static.html"),
  page("static", [], [playground("echo"), '<p id="after">after the playground</p>']),
);
await writeFile(
  join(site, "below-fold.html"),
  page(
    "below-fold",
    [define],
    [
      '<div class="spacer"></div>',
      playground("echo"),
      `<paidia-playground id="q" language="echo" base="/"><pre><code>echo "second"</code></pre></paidia-playground>`,
    ],
  ),
);
await writeFile(
  join(site, "upgrade.html"),
  page(
    "upgrade",
    ['<script type="module" src="/element/define.js" data-upgrade></script>'],
    [
      '<div class="spacer"></div>',
      `<pre id="first"><code class="language-echo" data-pg-id="p">${escapeHtml(CODE["echo"]?.code ?? "")}</code></pre>`,
      '<pre id="second"><code class="language-echo">echo "second"</code></pre>',
    ],
  ),
);
const highlighted = load(site);
for (const language of languages) {
  const tokens = (code: string) => {
    const l = highlighted.get(language);
    return l?.highlighter.tokenize(l.grammar, code);
  };
  await writeFile(
    join(site, `run-${language}.html`),
    page(
      `run ${language}`,
      [define],
      [
        renderStatic(
          { language, code: CODE[language]?.code ?? "" },
          {
            base: "/",
            highlight: (_, code) => tokens(code),
            attributes: { id: "p", editor: "none" },
          },
        ),
      ],
    ),
  );
  // `run` that loads with its first press, of the Run the build drew (D230).
  await writeFile(
    join(site, `run-click-${language}.html`),
    page(
      `run-click ${language}`,
      [define],
      [
        renderStatic(
          { language, code: CODE[language]?.code ?? "" },
          {
            base: "/",
            highlight: (_, code) => tokens(code),
            attributes: { id: "p", editor: "none", load: "click" },
          },
        ),
      ],
    ),
  );
  // `run` and an Edit control (D114, D118): the control clears `readonly` and raises the rung.
  await writeFile(
    join(site, `readonly-none-${language}.html`),
    page(
      `readonly-none ${language}`,
      [define],
      [
        renderStatic(
          { language, code: CODE[language]?.code ?? "" },
          {
            base: "/",
            highlight: (_, code) => tokens(code),
            attributes: { id: "p", editor: "none", readonly: "" },
          },
        ),
        '<paidia-control id="edit" for="p" name="edit"></paidia-control>',
      ],
    ),
  );
  // `run` and a Run control beside the playground (D118): one more chunk, the control's.
  await writeFile(
    join(site, `parts-${language}.html`),
    page(
      `parts ${language}`,
      [define],
      [
        renderStatic(
          { language, code: CODE[language]?.code ?? "" },
          {
            base: "/",
            highlight: (_, code) => tokens(code),
            attributes: { id: "p", editor: "none" },
          },
        ),
        '<paidia-control id="go" for="p" name="run"></paidia-control>',
      ],
    ),
  );
  // The `plain` rung (D120): the browser's own field, the code coloured by the build, no highlighter.
  await writeFile(
    join(site, `plain-${language}.html`),
    page(
      `plain ${language}`,
      [define],
      [
        renderStatic(
          { language, code: CODE[language]?.code ?? "" },
          {
            base: "/",
            highlight: (_, code) => tokens(code),
            attributes: { id: "p", editor: "plain" },
          },
        ),
      ],
    ),
  );
  await writeFile(
    join(site, `basic-${language}.html`),
    page(`basic ${language}`, [define], [playground(language, ' editor="basic"')]),
  );
  await writeFile(
    join(site, `full-${language}.html`),
    page(`full ${language}`, [define], [playground(language)]),
  );
}

// `createPlayground` and one run, bundled the way a site's build would (Vite, minified).
await build({
  configFile: false,
  logLevel: "warn",
  resolve: { preserveSymlinks: true },
  build: {
    outDir: join(site, "headless"),
    emptyOutDir: true,
    target: "es2022",
    lib: {
      entry: join(import.meta.dirname, "configurations-headless.ts"),
      formats: ["es"],
      fileName: () => "headless.js",
    },
    rolldownOptions: {
      // It reads the sources: what the package's `sideEffects` says of them, a site's build knows.
      treeshake: { moduleSideEffects: hasSideEffects },
      // A site's app build removes whitespace; library mode alone would keep it.
      output: { chunkFileNames: "[name]-[hash].js", minify: true },
    },
  },
});
await writeFile(
  join(site, "headless.html"),
  page(
    "headless",
    ['<script type="module" src="/headless/headless.js"></script>'],
    ['<output id="result"></output>'],
  ),
);

// The one-script embed from a second origin: the CDN layout of the embed's own tests.
execFileSync(
  process.execPath,
  [join(import.meta.dirname, "embed-prepare.ts"), join(out, "embed")],
  {
    stdio: "inherit",
  },
);
// The languages built, with their code and what Run prints: the spec reads them.
await writeFile(
  join(out, "languages.json"),
  `${JSON.stringify(Object.fromEntries(languages.map((l) => [l, CODE[l]])), null, 1)}\n`,
);
console.log(`prepared ${out}`);
