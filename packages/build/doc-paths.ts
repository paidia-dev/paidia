/**
 * The documents name real files (docs/plan.md D144). In `AGENTS.md`, `README.md`,
 * `CONTRIBUTING.md`, `SECURITY.md`, `docs/*.md` and `.claude/rules/*.md`:
 *
 * - every path in backticks is a tracked one, or is in `ELSEWHERE`;
 * - every relative link (`[x](path)`, `[x](path#anchor)`, `[x](#anchor)`, an image, a reference's
 *   definition) leads to a tracked file or directory, and its anchor, in a Markdown file, is one
 *   that GitHub gives a heading of that file.
 *
 * Two documents are left out: `docs/plan.md` (printed from the decisions, which keep the names of
 * their day) and `docs/migrating.md` (it names what was removed).
 *
 *   node packages/build/doc-paths.ts <root>
 *
 * `<root>` holds the tracked files alone: `checks.doc-paths` gives it the flake's source. In a
 * checkout, a wrong name may be a file of `node_modules` or of a build.
 *
 * A word in backticks is a path when it ends in an extension of `FILE` or in `/`, or starts with
 * one of the root's directories. A name alone (`kit.ts`) must be some file's name; a name with a
 * directory (`conformance/kit.ts`) must be the end of a tracked path.
 *
 * Not checked:
 * - blocks of code;
 * - a pattern (`<id>.json`, `*.ts`) and a URL;
 * - a word that starts with `/`: the path of a URL (`/paidia/`), of a server (`/tmp`) or of an
 *   entry of an npm package (`/static.css`);
 * - an entry of a package by its full name (`@paidia/astro`, `@paidia/vue/types`), and one of
 *   the names before D148 (`paidia/astro`), which docs/migrating.md maps to the new ones;
 * - a dot and letters alone: an extension (`.ts`) or a file such as `.npmrc`;
 * - a link with a scheme (`https:`, `mailto:`), one from the root (`/docs`), and the links of
 *   raw HTML (`<a href>`, `<img src>`);
 * - the anchor of a file that is not Markdown (`#L10`), and an anchor that raw HTML sets
 *   (`<a id>`). An anchor must match the heading's, case included.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, posix, relative } from "node:path";
import type { Definition, Heading, Image, InlineCode, Link, Nodes } from "mdast";
import remarkParse from "remark-parse";
import { unified } from "unified";

/** Names that no tracked file has, and what each is. */
export const ELSEWHERE: Readonly<Record<string, string>> = {
  "index.json": "a built directory's index (packages/build/site.ts)",
  "manifest.json": "a language package's manifest (packages/build/assemble.ts)",
  "remote.json": "an engine's description (packages/build/engines.ts)",
  "chunks.json": "the elements' chunk table (packages/element/embed-build.ts)",
  "define.js": "an entry of the elements (packages/element/build.ts)",
  "highlight.js": "an entry of the elements (packages/element/build.ts)",
  "highlight-build.js": "an entry of the elements (packages/element/build.ts)",
  "controls.js": "an entry of the elements (packages/element/build.ts)",
  "items.js": "an entry of the elements (packages/element/build.ts)",
  "index.js": "an entry of the elements (packages/element/build.ts)",
  "element/define.js": "the same in a built directory (packages/build/site.ts)",
  "element/sandbox.js": "the page's script of a directory with a sandbox (packages/build/site.ts)",
  "element/playground.css": "the default sheet in a built directory (packages/element/build.ts)",
  "embed.js": "the one-script embed (packages/element/embed-build.ts)",
  "embed-frame.js": "the framed embed's client (packages/element/embed-build.ts, D101)",
  "embed-page.js": "the framed embed's page script (packages/element/embed-build.ts, D101)",
  "pack.js":
    "the script of a pack (packages/build/pack.ts), or the code it begins with among the CDN's files (packages/element/embed-build.ts, D251)",
  "embed/": "the framed embed's page in a built directory (packages/build/site.ts, D101)",
  "embed/index.html": "the same, its document",
  "embed/page.js": "the same, its script",
  "cdn/embed-frame.js": "the framed embed's client among the CDN's files (D101)",
  "cdn/embed-page.js": "the framed embed's page script among them (D101)",
  "cdn/pack.js": "a pack's code among them (D251)",
  "handout/": "a pack that a reader makes (docs/offline.md, D251)",
  "handout/index.html": "its page",
  "planets.html": "a page that a reader packs (docs/offline.md)",
  "lesson.html": "the same (docs/examples.md)",
  "to-take-home.html": "the one file that it becomes",
  "../paidia/pack.js": "a pack's script in another folder of a reader's (docs/offline.md)",
  "src/main.js": "the start of a reader's own script, for a bundler (docs/offline.md)",
  "main.js": "what the bundler makes of it",
  "main.css": "the same",
  "dist/index.html": "the page of a reader's app after its build (docs/offline.md)",
  "src/pages/index.md": "a page of a reader's Astro site (docs/frameworks.md)",
  "play/index.html": "a page of a reader's built site (docs/hosts.md)",
  "public/": "the directory that a reader's site serves (docs/sites.md)",
  "public/index.html": "a page in it",
  "public/paidia/headers/": "a built directory's headers in it (packages/build/site.ts)",
  "wwwroot/": "the same directory in ASP.NET Core (docs/server-frameworks.md)",
  "priv/static/": "the same in Phoenix (docs/server-frameworks.md)",
  "manage.py": "the command of a reader's Django site (docs/server-frameworks.md)",
  "astro.config.mjs": "the configuration of a reader's Astro site (docs/course.md)",
  "result/": "what `nix build` links in a reader's project (docs/guide.md)",
  "headers/nginx.conf": "a built directory's headers for nginx (packages/build/site.ts)",
  "vercel.json": "the settings of a reader's site on Vercel (docs/hosts.md, D254)",
  "vercel.ts": "the same as a program, which Vercel runs",
  "vercel.toml": "the same as TOML",
  "firebase.json": "the same on Firebase Hosting",
  "fixed-names.txt": "a built directory's files whose name stays (packages/build/fixed-names.ts)",
  "licenses.txt": "a built directory's list of licences (packages/build/site-licences.ts)",
  "licenses.md": "the notices of what the elements bundle, beside it (packages/element/notices.ts)",
  "LICENSE-MIT.txt": "the framework's own text beside it (packages/element/notices.ts)",
  "LICENSE-APACHE.txt": "the same",
  "files.json": "a built directory's files with their hashes (packages/build/built-files.ts)",
  "themes/all.css": "the theme presets in the npm package (packages/build/npm.ts)",
  "settings.local.json": "a person's own settings of Claude Code, not committed",
  "a/": "no path: a file's name that is refused, since it ends as a directory's (docs/protocol.md)",
  "blobs/": "a built directory's worker files (packages/build/site.ts)",
  "cdn/": "the CDN's files in the npm packages (packages/build/npm.ts, npm-language.ts)",
  "element/":
    "the elements' files with a name that stays, in a built directory (packages/element/build.ts)",
  "chunks/": "their files with a hash in the name, beside it (packages/element/build.ts, D218)",
  "cdn/element/": "the elements among them, for a page's own origin (packages/element/build.ts)",
  "cdn/chunks/": "their files with a hash in the name (packages/element/build.ts, D218)",
  "cdn/mapped/":
    "the same for a page that loads them from a CDN (packages/build/npm-mapped.ts, D151)",
  "cdn/element/define.js": "the elements' entry among them",
  "cdn/embed.js": "the one-script embed among them, pinned by hand (D88)",
  "cdn/element/chunks.json": "the elements' chunk list among them (D88)",
  "cdn/mapped/loader.js": "the loader among them (packages/build/npm-mapped.ts, D151)",
  "cdn/mapped/chunks.json": "the loader's chunk list among them, pinned by hand (D88, D151)",
  "cdn/element/static.css": "the static view's sheet among them, pinned by hand (D88)",
  "dist/": "the npm package's tree for a bundler (packages/build/npm-dist.ts)",
  "frame/renderers/wasm/":
    "the frame for renderers that compile WebAssembly (packages/sandbox/renderers/build.ts)",
  "frame/network/": "the frames for a list of origins (packages/sandbox/network/build.ts)",
  "frame/threads/": "the isolated frames (packages/sandbox/threads/build.ts)",
  "_astro/": "Astro's own output",
  "paidia-images/": "the precomputed images of pixels in a built site (packages/build/pages.ts)",
  "paidia-states/":
    "what each step of a proof shows, beside a site's pages (packages/build/precompute.ts)",
  "node_modules/solid-js/CHEATSHEET.md": "a file of a dependency",
  "print.html": "mdBook's page of all chapters (docs/generators.md)",
  "mkdocs.yml": "the settings of a reader's MkDocs site (docs/generators.md)",
  "overrides/main.html": "a template of a reader's MkDocs theme (docs/generators.md)",
  "site/": "what `mkdocs build` writes (docs/generators.md)",
  "main.html": "a template of a reader's MkDocs theme (docs/examples.md)",
  "baseof.html": "the base template of a reader's Hugo theme (docs/examples.md)",
  "_layouts/default.html": "the layout of a reader's Jekyll theme (docs/examples.md)",
  "_templates/layout.html": "a template of a reader's Sphinx site (docs/examples.md)",
  "slider.js": "a file beside the page of an example (docs/examples.md)",
  "layouts/_default/_markup/render-codeblock.html":
    "Hugo's render hook in a site (docs/generators.md)",
  "private/": "notes that are not committed",
  "changes/release.md": "the opening of the next release, which that release takes (D82)",
  "playground/v2/": "the methods of a second version of the protocol, not a path",
};

const DOCUMENTS =
  /^(AGENTS|README|CONTRIBUTING|SECURITY)\.md$|^docs\/(?!plan\.md|migrating\.md)[^/]+\.md$|^\.claude\/rules\/[^/]+\.md$/;
const FILE =
  /[^/]\.(astro|c|cjs|conf|css|grit|html|js|json|lock|md|mjs|nix|po|py|rs|sh|svelte|svg|toml|tsx?|txt|vue|ya?ml)$/;
const WORD = /^(?![/@]|paidia\/|\.[\w.]+$)[\w./@+-]+$/;

/** `kernel/{peer,router}.ts` as the two names it stands for. */
function expand(word: string): string[] {
  const braces = /\{([^{}]*)\}/.exec(word);
  if (!braces) return [word];
  const rest = word.slice(braces.index + braces[0].length);
  return (braces[1] ?? "")
    .split(",")
    .flatMap((part) => expand(word.slice(0, braces.index) + part + rest));
}

/** The code spans under `node`. */
function codeSpans(node: Nodes): InlineCode[] {
  if (node.type === "inlineCode") return [node];
  return "children" in node ? node.children.flatMap(codeSpans) : [];
}

/** The words of `text`'s code spans, a span that runs over a line end included, with their lines. */
function wordsInCode(text: string): { line: number; word: string }[] {
  return codeSpans(unified().use(remarkParse).parse(text)).flatMap(({ position }) => {
    if (!position) throw new Error("a code span with no position");
    return text
      .slice(position.start.offset, position.end.offset)
      .split("\n")
      .flatMap((part, index) =>
        part.split(/[\s`]+/).map((word) => ({ line: position.start.line + index, word })),
      );
  });
}

/** The paths `text` names in backticks that are neither in `tracked` nor in `ELSEWHERE`. */
export function unknownPaths(
  text: string,
  tracked: readonly string[],
): { line: number; name: string }[] {
  const directories = new Set(
    tracked.flatMap((file) => [...file.matchAll(/\//g)].map((slash) => file.slice(0, slash.index))),
  );
  const paths = [...tracked, ...directories, ...[...directories].map((path) => `${path}/`)];
  const isPath = (word: string): boolean =>
    WORD.test(word) &&
    (FILE.test(word) ||
      /\w\/$/.test(word) ||
      (word.includes("/") && directories.has(word.split("/", 1)[0] ?? "")));
  const isKnown = (name: string): boolean =>
    Object.hasOwn(ELSEWHERE, name) || paths.some((path) => `/${path}`.endsWith(`/${name}`));
  return wordsInCode(text).flatMap(({ line, word }) =>
    expand(word.replace(/^\.\//, ""))
      .filter((name) => isPath(name) && !isKnown(name))
      .map((name) => ({ line, name })),
  );
}

/** The text of a node, as a heading's anchor reads it. */
function plain(node: Nodes): string {
  if ("value" in node && node.type !== "html") return node.value;
  return "children" in node ? node.children.map(plain).join("") : "";
}

/** The nodes of `node` that are of one of `types`. */
export function nodesOf<T extends Nodes>(node: Nodes, types: readonly T["type"][]): T[] {
  const own = types.includes(node.type) ? [node as T] : [];
  return "children" in node
    ? [...own, ...node.children.flatMap((child) => nodesOf(child, types))]
    : own;
}

/**
 * The anchors GitHub gives the headings of `text`: the heading's text in lower case, without the
 * characters that are no letter, mark, number, `_`, `-` or space, each space a `-`; a second
 * heading with the same anchor takes `-1`, a third `-2` (as `github-slugger` does).
 */
export function anchors(text: string): Set<string> {
  const seen = new Set<string>();
  for (const heading of nodesOf<Heading>(unified().use(remarkParse).parse(text), ["heading"])) {
    const slug = plain(heading)
      .toLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, "")
      .replaceAll(" ", "-");
    let anchor = slug;
    for (let n = 1; seen.has(anchor); n++) anchor = `${slug}-${n}`;
    seen.add(anchor);
  }
  return seen;
}

/** The anchors of each text that a link led to: many links lead to the same few, and each text is parsed once. */
const anchorsOf = new Map<string, Set<string>>();

/**
 * The relative links of `text`, the document at `path`, that lead to no tracked file or
 * directory, or to an anchor that is no heading of the Markdown file they name. `read` gives a
 * tracked file's text.
 */
export function brokenLinks(
  text: string,
  path: string,
  tracked: readonly string[],
  read: (file: string) => string,
): { line: number; link: string }[] {
  const known = (target: string) => {
    const found = anchorsOf.get(target) ?? anchors(target);
    anchorsOf.set(target, found);
    return found;
  };
  const files = new Set(tracked);
  const directories = new Set(
    tracked.flatMap((file) => [...file.matchAll(/\//g)].map((slash) => file.slice(0, slash.index))),
  );
  const tree = unified().use(remarkParse).parse(text);
  return nodesOf<Link | Image | Definition>(tree, ["link", "image", "definition"]).flatMap(
    ({ url, position }) => {
      if (/^[a-z][\w+.-]*:|^\//i.test(url)) return [];
      const [target = "", anchor] = url.split("#", 2);
      const file = target
        ? posix.normalize(posix.join(posix.dirname(path), decodeURIComponent(target)))
        : path;
      const name = file.replace(/\/$/, "");
      const found = files.has(name) || directories.has(name);
      const good =
        found &&
        (anchor === undefined ||
          !files.has(name) ||
          !name.endsWith(".md") ||
          known(read(name)).has(decodeURIComponent(anchor)));
      return good ? [] : [{ line: position?.start.line ?? 0, link: url }];
    },
  );
}

if (import.meta.main) {
  const [root] = process.argv.slice(2);
  if (!root) {
    console.error("usage: doc-paths.ts <directory of the tracked files>");
    process.exit(2);
  }
  const tracked = readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => !entry.isDirectory())
    .map((entry) => relative(root, join(entry.parentPath, entry.name)));
  const read = (file: string) => readFileSync(join(root, file), "utf8");
  let names = false;
  for (const document of tracked.filter((file) => DOCUMENTS.test(file))) {
    const text = read(document);
    for (const { line, name } of unknownPaths(text, tracked)) {
      console.error(`${document}:${line}: \`${name}\` is no tracked path`);
      names = true;
      process.exitCode = 1;
    }
    for (const { line, link } of brokenLinks(text, document, tracked, read)) {
      console.error(
        `${document}:${line}: the link \`${link}\` leads to no tracked file or heading`,
      );
      process.exitCode = 1;
    }
  }
  if (names)
    console.error(
      "Correct each name, or say in ELSEWHERE (packages/build/doc-paths.ts) what it is.",
    );
}
