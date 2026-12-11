/**
 * The documents name real files (docs/plan.md D144): every path in backticks in `AGENTS.md`,
 * `README.md`, `CONTRIBUTING.md`, `docs/*.md` and `.claude/rules/*.md` is a tracked one, or is in
 * `ELSEWHERE`. Two documents are left out: `docs/plan.md` (printed from the decisions, which keep
 * the names of their day) and `docs/migrating.md` (it names what was removed).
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
 *   entry of an npm package (`/types/vue`);
 * - an entry of a package by its full name (`paidia/astro`, `@paidia/worker`);
 * - a dot and letters alone: an extension (`.ts`) or a file such as `.npmrc`.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import type { InlineCode, Nodes } from "mdast";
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
  "embed.html": "the framed embed, decided and not built (D78)",
  "headers/nginx.conf": "a built directory's headers for nginx (packages/build/site.ts)",
  "messages/de.js": "a message catalogue in a built directory (packages/build/site.ts)",
  "themes/all.css": "the theme presets in the npm package (packages/build/npm.ts)",
  "settings.local.json": "a person's own settings of Claude Code, not committed",
  "blobs/": "a built directory's worker files (packages/build/site.ts)",
  "cdn/": "the CDN's files in the npm packages (packages/build/npm.ts, npm-language.ts)",
  "cdn/element/define.js": "the elements' entry among them",
  "dist/": "the npm package's tree for a bundler (packages/build/npm-dist.ts)",
  "frame/network/": "the frames for a list of origins (packages/sandbox/network/build.ts)",
  "_astro/": "Astro's own output",
  "node_modules/solid-js/CHEATSHEET.md": "a file of a dependency",
  "private/": "notes that are not committed",
  "playground/v2/": "the methods of a second version of the protocol, not a path",
};

const DOCUMENTS =
  /^(AGENTS|README|CONTRIBUTING)\.md$|^docs\/(?!plan\.md|migrating\.md)[^/]+\.md$|^\.claude\/rules\/[^/]+\.md$/;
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

if (import.meta.main) {
  const [root] = process.argv.slice(2);
  if (!root) {
    console.error("usage: doc-paths.ts <directory of the tracked files>");
    process.exit(2);
  }
  const tracked = readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => !entry.isDirectory())
    .map((entry) => relative(root, join(entry.parentPath, entry.name)));
  for (const document of tracked.filter((file) => DOCUMENTS.test(file)))
    for (const { line, name } of unknownPaths(
      readFileSync(join(root, document), "utf8"),
      tracked,
    )) {
      console.error(`${document}:${line}: \`${name}\` is no tracked path`);
      process.exitCode = 1;
    }
  if (process.exitCode)
    console.error(
      "Correct each name, or say in ELSEWHERE (packages/build/doc-paths.ts) what it is.",
    );
}
