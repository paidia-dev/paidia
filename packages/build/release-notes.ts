/**
 * Release notes from the change fragments in `changes/` (docs/plan.md D82, D102): each
 * `changes/<slug>.md` has front matter `audience: sites | languages | operators` and
 * `kind: breaking | feature | fix`, then the text. `changes/release.md`, where there is one, has
 * none: it is the text for people that opens the section of the release.
 *
 *   node packages/build/release-notes.ts <version> [--fold]
 *   node packages/build/release-notes.ts --text <tag> <tarballs-dir>
 *
 * The first form prints the version's section: the opening, then the notes, grouped by audience and,
 * in each, breaking changes first (a breaking change links to `docs/migrating.md`). Each link leads to
 * the file as it was at the version's tag. `--fold` also prepends the section to `CHANGES.md`, removes
 * the fragments, and takes the sentences that are true only until the first release out of the documents
 * (`withoutUnpublished`): the release commit does that. A candidate leaves `changes/release.md` in
 * place, and the release takes it. `--text` prints the text of
 * the release on GitHub (`releaseText`), which the workflow gives its draft and `npm-staged.ts`
 * compares that draft with. It fails if `CHANGES.md` has no section for the tag's version.
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { parseArgs } from "node:util";
import { sri } from "../element/chunks.ts";
import { names, PROJECT, packageOfTarball, type Repo, root } from "./npm-common.ts";

export const audiences = ["sites", "languages", "operators"] as const;
export const kinds = ["breaking", "feature", "fix"] as const;

export interface Fragment {
  slug: string;
  audience: (typeof audiences)[number];
  kind: (typeof kinds)[number];
  text: string;
}

const titles = { sites: "Sites", languages: "Language packages", operators: "Operators" };
const headings = { breaking: "Breaking", feature: "Features", fix: "Fixes" };

/** One fragment's front matter and text; throws on a missing or unknown field. */
export function parseFragment(slug: string, source: string): Fragment {
  const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(source);
  if (!match) throw new Error(`${slug}: no front matter`);
  const fields = Object.fromEntries(
    (match[1] ?? "").split("\n").map((line) => {
      const [key, ...rest] = line.split(":");
      return [key?.trim(), rest.join(":").trim()];
    }),
  ) as Record<string, string | undefined>;
  const audience = audiences.find((a) => a === fields["audience"]);
  const kind = kinds.find((k) => k === fields["kind"]);
  if (!audience) throw new Error(`${slug}: audience must be one of ${audiences.join(", ")}`);
  if (!kind) throw new Error(`${slug}: kind must be one of ${kinds.join(", ")}`);
  const text = (match[2] ?? "").trim();
  if (!text) throw new Error(`${slug}: no text`);
  return { slug, audience, kind, text };
}

/** The page with the old names and the new. `1.0.0` empties it, so a note links to it at its own tag. */
const MIGRATING = "docs/migrating.md";

/** A note as one line. The page of old names is a link where the text names it, else after a breaking change. */
function line(f: Fragment): string {
  const text = f.text
    .replace(/\n+/g, " ")
    .replace(new RegExp(`(?<!\\[)\`${MIGRATING}\``, "g"), `[\`${MIGRATING}\`](${MIGRATING})`);
  const link = f.kind === "breaking" && !text.includes(`](${MIGRATING}`);
  return `- ${text}${link ? ` ([migrating](${MIGRATING}))` : ""}`;
}

/** The section of a release, as Markdown: `opening`, the text for people, then the notes. */
export function renderNotes(version: string, fragments: Fragment[], opening?: string): string {
  const out = [`## ${version}`];
  if (opening !== undefined) out.push("", opening);
  for (const audience of audiences) {
    const mine = fragments.filter((f) => f.audience === audience);
    if (mine.length === 0) continue;
    out.push("", `### ${titles[audience]}`);
    for (const kind of kinds) {
      const these = mine
        .filter((f) => f.kind === kind)
        .sort((a, b) => a.slug.localeCompare(b.slug));
      if (these.length === 0) continue;
      out.push("", `#### ${headings[kind]}`, "", ...these.map(line));
    }
  }
  if (out.length === 1) out.push("", "No changes for users of the packages.");
  return `${out.join("\n")}\n`;
}

/** The file of the opening, in `changes/`. */
const OPENING = "release.md";

/**
 * The opening of `version`, from the source of `changes/release.md`. What stands between `<!-- candidate -->` and
 * `<!-- /candidate -->`, each on a line of its own, is for a version with a prerelease part alone.
 */
export function parseOpening(source: string, version: string): string {
  // `## ` cuts the section also in a block of code; `# ` is a shell's comment there.
  const prose = source.replace(/^```[\s\S]*?^```/gm, "");
  if (/^#{2,3} /m.test(source) || /^# /m.test(prose))
    throw new Error(`${OPENING}: a heading begins with ####, below those of the section`);
  const plain = source.replace(/^<!-- candidate -->\n[\s\S]*?^<!-- \/candidate -->\n\n?/gm, "");
  if (/<!--\s*\/?candidate\b/.test(plain))
    throw new Error(`${OPENING}: a marker of the candidate has no partner, or no line of its own`);
  const text = version.includes("-") ? source.replace(/^<!-- \/?candidate -->\n/gm, "") : plain;
  if (!text.trim()) throw new Error(`${OPENING}: no text`);
  return text.trim();
}

/** The opening of a section of `CHANGES.md`: what stands before its first audience. */
function openingOf(section: string): string {
  const end = section.search(new RegExp(`^### (?:${Object.values(titles).join("|")})$`, "m"));
  return section.slice(section.indexOf("\n"), end < 0 ? undefined : end).trim();
}

/** `CHANGES.md` with the notes of a release prepended below its title. */
export function fold(changes: string | undefined, notes: string): string {
  const [title = "# Changes", ...rest] = (changes ?? "# Changes\n").split("\n");
  return `${title}\n\n${notes}${rest.join("\n")}`;
}

/** The section of `CHANGES.md` for a version, up to the next version's heading. */
export function sectionOf(changes: string, version: string): string | undefined {
  const lines = changes.split("\n");
  const start = lines.indexOf(`## ${version}`);
  if (start < 0) return undefined;
  const rest = lines.slice(start);
  const end = rest.findIndex((l, i) => i > 0 && l.startsWith("## "));
  return `${(end < 0 ? rest : rest.slice(0, end)).join("\n").trimEnd()}\n`;
}

/**
 * The version of `main` before the first release. A document's sentence that is true only until then (that
 * npm has no such package yet) stands between `<!-- unpublished -->` and `<!-- /unpublished -->`.
 */
export const UNPUBLISHED = "1.0.0-rc.0";

/** Whether a text still has a marker of such a sentence. */
export const hasUnpublished = (text: string): boolean => /<!--\s*\/?unpublished\b/.test(text);

/** A document without those sentences: a paragraph goes with its empty line, a sentence with its space. */
export const withoutUnpublished = (text: string): string =>
  text
    .replace(/^<!-- unpublished -->\n[\s\S]*?^<!-- \/unpublished -->\n\n?/gm, "")
    .replace(/ *<!-- unpublished -->[\s\S]*?<!-- \/unpublished -->/g, "");

/** The documents that may have one: `llms.txt`, and every Markdown file but the decisions, installed and hidden ones. */
export async function documentsBelow(root: string, dir = root): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!/^\.|^(?:node_modules|private|decisions)$/.test(entry.name))
        found.push(...(await documentsBelow(root, path)));
    } else if (entry.name.endsWith(".md") || entry.name === "llms.txt")
      found.push(relative(root, path));
  }
  return found;
}

export async function readFragments(dir: string): Promise<Fragment[]> {
  if (!existsSync(dir)) return [];
  const files = (await readdir(dir)).filter(
    (f) => f.endsWith(".md") && f !== "README.md" && f !== OPENING,
  );
  return Promise.all(
    files.map(async (f) => parseFragment(f.slice(0, -3), await readFile(join(dir, f), "utf8"))),
  );
}

/**
 * Each relative link of Markdown text made absolute under `base` (the repository's files at a tag,
 * `https://github.com/<owner>/<repo>/blob/<tag>/`): a release's text is read outside the tree.
 */
export function absoluteLinks(text: string, base: string): string {
  return text.replace(/\]\(([^)\s]+)\)/g, (all, target: string) =>
    /^(?:[a-z][a-z0-9+.-]*:|#|\/)/i.test(target) ? all : `](${base}${target})`,
  );
}

/** The files of `@paidia/core` that a page pins by hand, with the integrity attribute (D88). */
export const PINNED = [
  "cdn/embed.js",
  "cdn/mapped/chunks.json",
  "cdn/element/static.css",
  "cdn/embed-frame.js",
] as const;

/** The integrity section of a release's text: each pinned file and its SHA-384. */
export function renderIntegrity(integrity: Readonly<Record<string, string>>): string {
  return [
    "### Integrity",
    "",
    `The SHA-384 of each file of \`${names.core}\` that a page pins by hand (\`integrity\` of the script and the style sheet, \`defineFrom\`'s option, the import map's for \`embed-frame.js\`):`,
    "",
    "| File | `integrity` |",
    "|---|---|",
    ...Object.entries(integrity).map(([file, value]) => `| \`${file}\` | \`${value}\` |`),
    "",
  ].join("\n");
}

/** The longest text that GitHub takes for a release. It counts characters; bytes are never fewer. */
export const GITHUB_TEXT_LIMIT = 125_000;

/** The integrity of each pinned file, read from the core's tarball in `dir`. */
export async function integrityOf(dir: string): Promise<Record<string, string>> {
  const tarball = (await readdir(dir)).find((f) => packageOfTarball(f) === "core");
  if (tarball === undefined) throw new Error(`no tarball of ${names.core} in ${dir}`);
  return Object.fromEntries(
    PINNED.map((file) => {
      const read = spawnSync("tar", ["-xzOf", join(dir, tarball), `package/${file}`], {
        maxBuffer: 1 << 28,
      });
      if (read.status !== 0) throw new Error(`${tarball} has no ${file}`);
      return [file, sri(new Uint8Array(read.stdout))];
    }),
  );
}

/** The repository's files as they were at a tag. */
const filesAt = (tag: string) => `${PROJECT}/blob/${tag}/`;

/**
 * The text of a release on GitHub: the section of `changes` (`CHANGES.md`) for the tag's version, and
 * for the framework train the integrity of each file that a page pins by hand, from the core's tarball in
 * `tarballs`: the one place a site takes them from (docs/cdn.md). Where that is longer than GitHub takes,
 * the opening of the section stays, and a link to `CHANGES.md` stands for the notes.
 */
export async function releaseText(changes: string, tag: string, tarballs: string): Promise<string> {
  const [, protocol, version = ""] = /^(protocol-)?v(.*)$/.exec(tag) ?? [];
  const section = sectionOf(changes, version);
  if (section === undefined)
    throw new Error(`CHANGES.md has no section for ${tag}: the release commit folds it`);
  const integrity = protocol ? "" : `\n${renderIntegrity(await integrityOf(tarballs))}`;
  if (Buffer.byteLength(section + integrity) <= GITHUB_TEXT_LIMIT) return section + integrity;
  const opening = openingOf(section);
  return `## ${version}\n\n${opening && `${opening}\n\n`}The changes are too many to list here: they are in [CHANGES.md](${filesAt(tag)}CHANGES.md).\n${integrity}`;
}

/**
 * The section of `version` for the repository in `dir`. With `folding` it also goes into `CHANGES.md`, and
 * the repository changes as the release commit has it (the file's header).
 */
export async function release(dir: string, version: string, folding: boolean): Promise<string> {
  const fragmentsDir = join(dir, "changes");
  const fragments = await readFragments(fragmentsDir);
  const openingFile = join(fragmentsDir, OPENING);
  const opening = existsSync(openingFile)
    ? parseOpening(await readFile(openingFile, "utf8"), version)
    : undefined;
  const { paidia } = JSON.parse(await readFile(join(dir, "package.json"), "utf8")) as Repo;
  const train = paidia.protocolVersion === version && paidia.version !== version ? "protocol-" : "";
  const section = absoluteLinks(
    renderNotes(version, fragments, opening),
    filesAt(`${train}v${version}`),
  );
  if (!folding) return section;
  const changesFile = join(dir, "CHANGES.md");
  const before = existsSync(changesFile) ? await readFile(changesFile, "utf8") : undefined;
  await writeFile(changesFile, fold(before, section));
  for (const f of fragments) await rm(join(fragmentsDir, `${f.slug}.md`));
  if (!version.includes("-")) await rm(openingFile, { force: true });
  for (const path of await documentsBelow(dir)) {
    const text = await readFile(join(dir, path), "utf8");
    if (hasUnpublished(text)) await writeFile(join(dir, path), withoutUnpublished(text));
  }
  return section;
}

if (import.meta.main) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { fold: { type: "boolean" }, text: { type: "boolean" } },
  });
  const [first, tarballs] = positionals;
  if (!first || positionals.length !== (values.text ? 2 : 1)) {
    console.error("usage: release-notes.ts <version> [--fold] | --text <tag> <tarballs-dir>");
    process.exit(2);
  }
  if (tarballs) {
    const changes = await readFile(join(root, "CHANGES.md"), "utf8");
    process.stdout.write(await releaseText(changes, first, tarballs));
  } else process.stdout.write(await release(root, first, values.fold === true));
}
