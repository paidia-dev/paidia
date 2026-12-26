/**
 * Release notes from the change fragments in `changes/` (docs/plan.md D82, D102): each
 * `changes/<slug>.md` has front matter `audience: sites | languages | operators` and
 * `kind: breaking | feature | fix`, then the text.
 *
 *   node packages/build/release-notes.ts <version> [--fold] [--sizes-since <label>=<sizes.md>]
 *   node packages/build/release-notes.ts --text <tag> <tarballs-dir>
 *
 * The first form prints the notes, grouped by audience and, in each, breaking changes first (a
 * breaking change links to `docs/migrating.md`), then the size report: the bytes of each tested
 * configuration at parse and in total from `docs/sizes.md`, against D108's targets, and against
 * an earlier `docs/sizes.md` with `--sizes-since`. `--fold` also prepends the notes to
 * `CHANGES.md`, removes the fragments, and takes the sentences that are true only until the first
 * release out of the documents (`withoutUnpublished`): the release commit does that. `--text` prints the text of
 * the release on GitHub (`releaseText`), which the workflow gives its draft and `npm-staged.ts`
 * compares that draft with. It fails if `CHANGES.md` has no section for the tag's version.
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { sri } from "../element/chunks.ts";
import { names, packageOfTarball, PROJECT, root } from "./npm-common.ts";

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

/** The bytes of one tested configuration, from `docs/sizes.md`. */
export interface Size {
  parse: number | undefined;
  total: number | undefined;
}

/** The table of tested configurations in a `docs/sizes.md`, by configuration. */
export function parseSizes(markdown: string): Map<string, Size> {
  const out = new Map<string, Size>();
  const section = markdown.split(/^## /m).find((s) => s.startsWith("Tested configurations"));
  for (const line of (section ?? "").split("\n")) {
    const cells = line.split("|").map((c) => c.trim());
    const name = /^`([a-z-]+)`$/.exec(cells[1] ?? "")?.[1];
    if (name === undefined) continue;
    const number = (cell: string | undefined) => (cell && /^\d+$/.test(cell) ? +cell : undefined);
    out.set(name, { parse: number(cells[2]), total: number(cells[6]) });
  }
  return out;
}

/** D108's targets for each tested configuration: guidance, never a gate (D131). */
const TARGETS: Readonly<Record<string, string>> = {
  static: "0",
  "below-fold": "6 kB until near",
  upgrade: "21 kB until near",
  run: "48 kB",
  parts: "`run` + 1 kB",
  "readonly-none": "`run` until Edit",
  plain: "51 kB",
  basic: "172 kB (157 kB with a precompiled grammar)",
  full: "196 kB",
  headless: "34 kB",
  embed: "`basic` + 4 kB",
  wrappers: "`full` + 2 kB of wrapper",
};

const kB = (n: number | undefined) => (n === undefined ? "–" : `${(n / 1000).toFixed(1)} kB`);

/** The size report: each configuration at parse and in total, its target, and its growth. */
export function renderSizes(
  now: ReadonlyMap<string, Size>,
  since?: { label: string; sizes: ReadonlyMap<string, Size> },
): string {
  const head = ["Configuration", "at parse", "in total", "D108's target"];
  if (since) head.push(`in total, ${since.label}`, "change");
  const out = [
    "### Sizes",
    "",
    "What a page downloads of the elements, in brotli bytes with the package `echo`, from " +
      "`docs/sizes.md`: a report, not a gate (docs/plan.md D131). `headless` and `wrappers` are " +
      "bundled by the site; the `configurations` test prints their bytes.",
    "",
    `| ${head.join(" | ")} |`,
    `|---|${head
      .slice(1)
      .map(() => "---:")
      .join("|")}|`,
  ];
  for (const [name, size] of now) {
    const cells = [`\`${name}\``, kB(size.parse), kB(size.total), TARGETS[name] ?? "–"];
    if (since) {
      const before = since.sizes.get(name)?.total;
      cells.push(kB(before));
      const change =
        before && size.total !== undefined ? ((size.total - before) / before) * 100 : undefined;
      cells.push(change === undefined ? "–" : `${change >= 0 ? "+" : ""}${change.toFixed(1)} %`);
    }
    out.push(`| ${cells.join(" | ")} |`);
  }
  return out.join("\n");
}

/** The notes of a release, as Markdown, with the size report when there is one. */
export function renderNotes(version: string, fragments: Fragment[], sizes?: string): string {
  const out = [`## ${version}`];
  for (const audience of audiences) {
    const mine = fragments.filter((f) => f.audience === audience);
    if (mine.length === 0) continue;
    out.push("", `### ${titles[audience]}`);
    for (const kind of kinds) {
      const these = mine
        .filter((f) => f.kind === kind)
        .sort((a, b) => a.slug.localeCompare(b.slug));
      if (these.length === 0) continue;
      out.push("", `#### ${headings[kind]}`, "");
      for (const f of these) {
        const link = kind === "breaking" ? " ([migrating](docs/migrating.md))" : "";
        out.push(`- ${f.text.replace(/\n+/g, " ")}${link}`);
      }
    }
  }
  if (out.length === 1) out.push("", "No changes for users of the packages.");
  if (sizes !== undefined) out.push("", sizes);
  return `${out.join("\n")}\n`;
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

/** The documents that may have one: every Markdown file but the decisions, installed and hidden ones. */
export async function documentsBelow(root: string, dir = root): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!/^\.|^(?:node_modules|private|decisions)$/.test(entry.name))
        found.push(...(await documentsBelow(root, path)));
    } else if (entry.name.endsWith(".md")) found.push(relative(root, path));
  }
  return found;
}

export async function readFragments(dir: string): Promise<Fragment[]> {
  if (!existsSync(dir)) return [];
  const files = (await readdir(dir)).filter((f) => f.endsWith(".md") && f !== "README.md");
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

/**
 * The text of a release on GitHub: the section of `changes` (`CHANGES.md`) for the tag's version, its
 * relative links made absolute at the tag, and for the framework train the integrity of each file that
 * a page pins by hand, from the core's tarball in `tarballs`: the one place a site takes them from
 * (docs/sites.md). Where that is longer than GitHub takes, a link to `CHANGES.md` stands for the section.
 */
export async function releaseText(changes: string, tag: string, tarballs: string): Promise<string> {
  const [, protocol, version = ""] = /^(protocol-)?v(.*)$/.exec(tag) ?? [];
  const section = sectionOf(changes, version);
  if (section === undefined)
    throw new Error(`CHANGES.md has no section for ${tag}: the release commit folds it`);
  const files = `${PROJECT}/blob/${tag}/`;
  const integrity = protocol ? "" : `\n${renderIntegrity(await integrityOf(tarballs))}`;
  const text = absoluteLinks(section, files) + integrity;
  if (Buffer.byteLength(text) <= GITHUB_TEXT_LIMIT) return text;
  return `## ${version}\n\nThe notes are longer than a release on GitHub may be: they are in [CHANGES.md](${files}CHANGES.md).\n${integrity}`;
}

/** The command line of the notes: the version, `--fold` and the value of `--sizes-since`. */
export function parseArgs(args: readonly string[]) {
  const at = args.indexOf("--sizes-since");
  return {
    version: args.find((a, i) => !a.startsWith("--") && (at < 0 || i !== at + 1)),
    since: at < 0 ? undefined : args[at + 1],
    fold: args.includes("--fold"),
  };
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const { version, since: sinceArg, fold: folding } = parseArgs(args);
  const [, tag, tarballs] = args[0] === "--text" ? args : [];
  if (args[0] === "--text" ? !tag || !tarballs : !version) {
    console.error(
      "usage: release-notes.ts <version> [--fold] [--sizes-since <label>=<sizes.md>] | --text <tag> <tarballs-dir>",
    );
    process.exit(2);
  }
  const changesFile = join(root, "CHANGES.md");
  if (tag && tarballs)
    process.stdout.write(await releaseText(await readFile(changesFile, "utf8"), tag, tarballs));
  else if (version) {
    const dir = join(root, "changes");
    const fragments = await readFragments(dir);
    let since: { label: string; sizes: Map<string, Size> } | undefined;
    if (sinceArg !== undefined) {
      const eq = sinceArg.indexOf("=");
      const sizes = parseSizes(await readFile(sinceArg.slice(eq + 1), "utf8"));
      since = { label: sinceArg.slice(0, eq), sizes };
    }
    const sizesFile = join(root, "docs", "sizes.md");
    const sizes = existsSync(sizesFile)
      ? renderSizes(parseSizes(await readFile(sizesFile, "utf8")), since)
      : undefined;
    const notes = renderNotes(version, fragments, sizes);
    process.stdout.write(notes);
    if (folding) {
      const before = existsSync(changesFile) ? await readFile(changesFile, "utf8") : undefined;
      await writeFile(changesFile, fold(before, notes));
      for (const f of fragments) await rm(join(dir, `${f.slug}.md`));
      for (const path of await documentsBelow(root)) {
        const text = await readFile(join(root, path), "utf8");
        if (hasUnpublished(text)) await writeFile(join(root, path), withoutUnpublished(text));
      }
    }
  }
}
