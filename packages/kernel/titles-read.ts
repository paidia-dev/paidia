/**
 * Reads a package's titles in a language and puts them into its manifest (docs/plan.md D205): a chunk
 * of its own, for a package that has a file for the page's language or a site that gives titles of its
 * own, and for a foreign package, whose titles are cleaned.
 *
 * A file is data: fetched, checked against its hash, parsed as JSON and validated, never run. One that
 * fails is named in the console, and what it would have said is the manifest's.
 */
import { oneLine } from "../data/one-line.ts";
import { filesFor, strayTitles, titledBy } from "../data/titles.ts";
import { freeze } from "../protocol/freeze.ts";
import {
  formatIssues,
  type L10nFile,
  l10nFile,
  type Manifest,
  validate,
} from "../protocol/index.ts";
import type { PackageEntry } from "./package-index.ts";
import { pinOf } from "./config.ts";
import { checkHash, httpError } from "./hash.ts";
import type { TitleSources, TitlesFile } from "./titles.ts";

/** The files read, by package and URL. */
const kept = new WeakMap<Manifest, Map<string, Promise<L10nFile | undefined>>>();

const warn = (name: string, message: string): void =>
  console.warn(`paidia: titles of ${name}: ${message}`);

async function read(entry: PackageEntry, file: TitlesFile): Promise<L10nFile> {
  const response = await fetch(file.url);
  if (!response.ok) throw httpError(file.url, response.status);
  const bytes = await response.arrayBuffer();
  await checkHash(bytes, file.hash, file.path, pinOf(entry.root) !== undefined);
  const result = validate(l10nFile, await new Response(bytes).json());
  if (!result.ok) throw new Error(`${file.path}: ${formatIssues(result.issues)}`);
  return result.value;
}

/** A file's titles, read once; none when it failed, and then the next ask tries again. */
function titlesAt(entry: PackageEntry, file: TitlesFile): Promise<L10nFile | undefined> {
  const { manifest } = entry;
  const files = kept.get(manifest) ?? new Map<string, Promise<L10nFile | undefined>>();
  kept.set(manifest, files);
  const { href } = file.url;
  const found =
    files.get(href) ??
    read(entry, file).catch((error: unknown) => {
      files.delete(href);
      warn(manifest.id, error instanceof Error ? error.message : String(error));
      return undefined;
    });
  files.set(href, found);
  return found;
}

/** The site's titles that the console was told of. */
const told = new WeakSet<L10nFile>();

export async function titledManifest(
  entry: PackageEntry,
  { lang, files, site }: TitleSources,
): Promise<Manifest> {
  const { manifest } = entry;
  for (const [, titles] of site) {
    if (told.has(titles)) continue;
    told.add(titles);
    for (const problem of strayTitles(manifest, titles)) warn(manifest.id, problem);
  }
  const own = await Promise.all(
    files.map(async (file) => [file.$lang, await titlesAt(entry, file)] as const),
  );
  const sound = own.flatMap(([tag, titles]) => (titles ? [[tag, titles] as const] : []));
  const clean = entry.provenance === "foreign" ? oneLine : undefined;
  // Frozen to its leaves, as the package index's own is.
  return freeze(titledBy(manifest, filesFor([site, sound], lang), clean));
}
