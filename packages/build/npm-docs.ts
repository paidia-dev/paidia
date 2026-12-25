/**
 * Adds the documents to a finished npm package (docs/plan.md D150), so that its reader, a person or
 * an agent, has those of the version that is installed:
 *
 *   node packages/build/npm-docs.ts core|worker <package-dir>
 *
 * - `@paidia/core`: `docs/`, the pages for a site's author (the table at the top of `docs/sites.md`), and
 *   `llms.txt`, the index;
 * - `@paidia/worker`: `skills/new-language/SKILL.md`, the procedure for a coding agent.
 *
 * A link between two pages that are packed stays relative. Any other names the file in the
 * repository at the version's tag. A step of its own (`modules/npm.nix`), and what a site of this
 * flake installs comes before it: a change to a page builds and tests no site again.
 */
import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, posix } from "node:path";
import type { Definition, Image, Link } from "mdast";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { nodesOf } from "./doc-paths.ts";
import { PROJECT, pinned, readRepo, root, tagOf } from "./npm-common.ts";

/** The pages for a site's author: `docs/sites.md`, and those that the table at its top names. */
export function sitePages(sites: string): string[] {
  const [top = ""] = sites.split("\n## ", 1);
  const named = [...top.matchAll(/^\| \[([a-z-]+\.md)\]\(\1\) \|/gm)].map((m) => `docs/${m[1]}`);
  return ["docs/sites.md", ...named];
}

/**
 * The document at `path` as a package holds it with the files `packed`: a relative link to another
 * file of the repository is its address at `tag`, and so is an address on `main`.
 */
export function packedText(
  text: string,
  path: string,
  packed: readonly string[],
  tag: string,
): string {
  const tree = unified().use(remarkParse).parse(text);
  let out = text;
  // The last first, so that the offsets of the others hold.
  for (const { url, position } of nodesOf<Link | Image | Definition>(tree, [
    "link",
    "image",
    "definition",
  ]).reverse()) {
    if (/^[a-z][\w+.-]*:|^[/#]/i.test(url)) continue;
    const [target = "", anchor] = url.split("#", 2);
    const file = posix.normalize(posix.join(posix.dirname(path), target));
    if (packed.includes(file)) continue;
    const start = position?.start.offset ?? 0;
    const end = position?.end.offset ?? 0;
    const at = out.lastIndexOf(url, end);
    if (at < start)
      throw new Error(`${path}: the link ${url} is written another way than it reads`);
    const kind = /\.\w+$/.test(file) ? "blob" : "tree";
    const address = `${PROJECT}/${kind}/main/${file}${anchor === undefined ? "" : `#${anchor}`}`;
    out = out.slice(0, at) + address + out.slice(at + url.length);
  }
  return pinned(out, tag);
}

/** The repository's `llms.txt` as the package's index: a page that is packed by its path there. */
export function packedIndex(text: string, packed: readonly string[], tag: string): string {
  const local = text.replace(
    /https:\/\/raw\.githubusercontent\.com\/paidia-dev\/paidia\/main\/([\w./-]+)/g,
    (address, file: string) => (packed.includes(file) ? file : address),
  );
  return pinned(local, tag);
}

/** The core's README with the paragraph on its documents, before the licence. */
export function withDocuments(readme: string): string {
  const [before, licence, ...more] = readme.split("\n## Licence\n");
  if (licence === undefined || more.length > 0)
    throw new Error("the README of @paidia/core has no one part `## Licence`");
  return `${before}
## Documents

\`docs/\` holds the documents of this version for whoever puts playgrounds on a site:
start with \`docs/sites.md\`. \`llms.txt\` is their index, also for an agent.

## Licence
${licence}`;
}

if (import.meta.main) {
  const [id, dir] = process.argv.slice(2);
  if ((id !== "core" && id !== "worker") || !dir) {
    console.error("usage: npm-docs.ts core|worker <package-dir>");
    process.exit(2);
  }
  const tag = tagOf(await readRepo(), id);
  const read = (file: string) => readFile(join(root, file), "utf8");
  const write = async (file: string, text: string) => {
    await mkdir(dirname(join(dir, file)), { recursive: true });
    await writeFile(join(dir, file), text);
  };
  if (id === "core") {
    const pages = sitePages(await read("docs/sites.md"));
    for (const page of pages) await write(page, packedText(await read(page), page, pages, tag));
    await write("llms.txt", packedIndex(await read("llms.txt"), pages, tag));
    const readme = await readFile(join(dir, "README.md"), "utf8");
    await writeFile(join(dir, "README.md"), withDocuments(readme));
  } else {
    const skill = ".claude/skills/new-language/SKILL.md";
    const to = "skills/new-language/SKILL.md";
    await write(to, packedText(await read(skill), skill, [], tag));
    await appendFile(
      join(dir, "README.md"),
      `
\`${to}\` is the way from a language to a package, as a procedure for a coding agent:
copy its directory to where your agent looks for skills.
`,
    );
  }
}
