/**
 * A package's titles in the language of a playground (docs/plan.md D205): its manifest with the texts
 * that a reader sees taken from the site's own titles (`configure({ titles })`), then from the
 * package's `l10n` files, then as the manifest has them. A connection hands out this manifest and no
 * other (`PackageFacts.manifest`), so whoever reads a title from it reads the page's.
 *
 * This part is in every page. It only finds out whether there is anything to say: a package with
 * no file for the language, for which the site has no title, costs no request and no more code. The
 * rest is `titles-read.ts`.
 */
import { filesThatSpeak } from "../data/locale-chain.ts";
import type { Manifest } from "../protocol/index.ts";
import type { PackageEntry } from "./package-index.ts";
import { siteTitles } from "./config.ts";

/** Where the titles of one language are. */
export interface TitlesFile {
  readonly $lang: string;
  readonly path: string;
  readonly url: URL;
  readonly hash: string | undefined;
}

/** What `titles-read.ts` reads and applies. */
export interface TitleSources {
  readonly lang: string;
  /** The package's files that speak the language. */
  readonly files: readonly TitlesFile[];
  /** The site's titles for the package, in every language it gave, the later call first. */
  readonly site: ReturnType<typeof siteTitles>;
}

const reader = { load: () => import("./titles-read.ts") };

/**
 * The files of a package that speak `lang`: of those that its directory lists (`paidia site --titles`
 * lays the site's titles over the package's and lists what it wrote), else of the manifest's own.
 */
function filesOf({ manifest, index, root, base }: PackageEntry, lang: string): TitlesFile[] {
  const built = index.packages.find((one) => one.id === manifest.id)?.l10n;
  const files = filesThatSpeak(built ?? manifest.l10n ?? {}, lang).map(({ $lang, path, hash }) => ({
    $lang,
    path,
    hash,
    url: new URL(path, built ? root : base),
  }));
  // The build laid what the directory has for a language into its one file.
  return built ? files.slice(0, 1) : files;
}

/**
 * The manifest of `entry` with its titles in `lang`; with no `lang`, the package's own. A foreign
 * package's go through `oneLine`, whatever language they are in, and the site's titles are never
 * for one: its id says nothing about whose it is (D109 row 9, D115).
 */
export async function titled(entry: PackageEntry, lang: string | undefined): Promise<Manifest> {
  const { manifest } = entry;
  const foreign = entry.provenance === "foreign";
  const files = lang === undefined ? [] : filesOf(entry, lang);
  const site = lang === undefined || foreign ? [] : siteTitles(manifest);
  if (!foreign && files.length === 0 && site.length === 0) return manifest;
  const { titledManifest } = await reader.load();
  return titledManifest(entry, { lang: lang ?? "en", files, site });
}
