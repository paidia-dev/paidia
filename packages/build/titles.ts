/**
 * A site's own titles for what its language packages declare (docs/plan.md D205), laid over the
 * packages' own when `paidia site` builds the directory: `<dir>/<package>/<tag>.json`, in the shape
 * of a package's `l10n` files.
 *
 * A package that the site says something of gets a file for each language that the site or the package
 * has: `packages/titles/<id>/<tag>.<hash>.json`, listed in the package's entry of `index.json`, which a
 * page and `paidia pages` then read in place of the package's own. So a page fetches one file, and
 * the manifest, whose hash names the build (D93), stays as it is.
 */
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { filesFor, strayTitles } from "../data/titles.ts";
import { formatIssues, type IndexPackage, type Manifest, validate } from "../protocol/index.ts";
import { type L10nFile, l10nFile, l10nSchema } from "../protocol/l10n.ts";
import type { Schema } from "../protocol/schema.ts";
import { listedTags } from "./listed-tags.ts";

/** Where a built directory holds the titles of the package `id` in the language `tag`: named by their sha256. */
export const titlesPath = (id: string, tag: string, hash: string): string =>
  `packages/titles/${id}/${tag}.${hash.slice(0, 12)}.json`;

async function read(file: string, schema: Schema<L10nFile>): Promise<L10nFile> {
  const result = validate(schema, JSON.parse(await readFile(file, "utf8")) as unknown);
  if (!result.ok) throw new Error(`${file}: ${formatIssues(result.issues)}`);
  return result.value;
}

/** The first of `values` that says something; objects are laid over each other, key by key. */
function laid(values: readonly unknown[]): unknown {
  const said = values.filter((value) => value !== undefined && value !== "");
  if (typeof said[0] !== "object") return said[0];
  const held = said.map((value) => new Map(Object.entries(value as object)));
  const keys = new Set(held.flatMap((value) => [...value.keys()]));
  return Object.fromEntries(
    [...keys]
      .map((key) => [key, laid(held.map((value) => value.get(key)))] as const)
      .filter(([, value]) => value !== undefined),
  );
}

/** The site's titles in `dir`, by the package's id; a file that no page would read is an error. */
async function siteTitles(
  dir: string,
  manifests: readonly Manifest[],
): Promise<Map<string, [lang: string, titles: L10nFile][]>> {
  const found = new Map<string, [string, L10nFile][]>();
  const names = await readdir(dir, { withFileTypes: true });
  for (const { name } of names.filter((entry) => entry.isDirectory())) {
    const manifest = manifests.find(
      ({ id, aliases = [] }) => id === name || aliases.includes(name),
    );
    if (!manifest)
      throw new Error(
        `${join(dir, name)}: no package of the directory is called "${name}": they are ${manifests.map((m) => m.id).join(", ")}`,
      );
    for (const file of (await readdir(join(dir, name))).filter((f) => f.endsWith(".json"))) {
      const path = join(dir, name, file);
      const titles = await read(path, l10nSchema(true));
      const stray = strayTitles(manifest, titles);
      if (stray.length > 0) throw new Error(`${path}: ${stray.join("; ")}`);
      const own = found.get(manifest.id) ?? [];
      own.push([file.slice(0, -".json".length), titles]);
      found.set(manifest.id, own);
    }
  }
  if (found.size === 0) throw new Error(`${dir}: no titles, <package>/<tag>.json, in it`);
  return found;
}

/**
 * Lays the titles of `dir` over those of the packages in `out`, and writes them there. Gives the
 * entries of `index.json`, each package's files listed where the site has titles for it.
 */
export async function writeTitles(
  out: string,
  dir: string,
  entries: readonly IndexPackage[],
  manifests: readonly Manifest[],
): Promise<IndexPackage[]> {
  const site = await siteTitles(dir, manifests);
  return Promise.all(
    entries.map(async (entry) => {
      const manifest = manifests.find(({ id }) => id === entry.id);
      const words = site.get(entry.id);
      if (!manifest || !words) return entry;
      const listed = Object.entries(entry.l10n ?? {}).map(
        ([tag, { path }]) => [tag, path] as const,
      );
      const shipped = Object.entries(manifest.l10n ?? {}).map(
        ([tag, { path }]) => [tag, join(entry.path, path)] as const,
      );
      const own = await Promise.all(
        (entry.l10n ? listed : shipped).map(
          async ([tag, path]) => [tag, await read(join(out, path), l10nFile)] as const,
        ),
      );
      await mkdir(join(out, "packages", "titles", entry.id), { recursive: true });
      const tags = listedTags([...words, ...own].map(([tag]) => tag));
      const files = tags.map(async ({ tag, given }) => {
        if (tag === undefined)
          throw new Error(
            `${join(dir, entry.id, `${given}.json`)}: no page looks for "${given}": use a tag such as "de" or "pt-BR"`,
          );
        const text = `${JSON.stringify(laid(filesFor([words, own], tag)))}\n`;
        const hash = createHash("sha256").update(text).digest("hex");
        const path = titlesPath(entry.id, tag, hash);
        await writeFile(join(out, path), text);
        return [tag, { path, hash }] as const;
      });
      return { ...entry, l10n: Object.fromEntries(await Promise.all(files)) };
    }),
  );
}
