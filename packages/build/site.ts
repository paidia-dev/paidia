/**
 * A playgrounds directory (docs/plan.md D17, D19, D68): the frame documents,
 * the element, each language package, its files stored once, an index, and
 * the headers as data. It has no base: every URL is relative to `index.json`,
 * so one build serves under any path.
 *
 *   index.json                   version 2 (protocol/directory.ts): packages, frames, blobs
 *   blobs/<sha256>.<ext>         every worker file and part, once, immutable; and each message
 *                                catalogue (D81, D103), `.js`: those the framework ships, with the
 *                                site's own texts over them (D204), listed in index.json by tag
 *   packages/<id>.<hash>/…       each package without its worker files: manifest, grammar,
 *                                renderers, examples (named by the hash of them all)
 *   packages/titles/<id>/<tag>.<hash>.json   a package's titles in a language with the site's own
 *                                over them (D205, `titles.ts`), only with `titles`
 *   frame/<policy>/<hash>.html   from packages/frame/build.ts
 *   frame/threads/<policy>/…     copies for variants that need threads (D160), if a package has one
 *   element/…                    the elements' files with a name that stays (packages/element/build.ts)
 *   chunks/<name>-<hash>.js      the scripts those load, immutable
 *   element/themes/<name>.css    the theme presets, and all of them in all.css (packages/themes)
 *   embed/index.html, page.js    the framed embed's page (D101), only with `embedPage`
 *   LICENSE-MIT.txt, LICENSE-APACHE.txt, licenses.md, licenses.txt   with the elements: whose code the
 *                                directory holds, and the licence texts (site-licences.ts)
 *   headers.json                 the rules as data (packages/headers)
 *   headers/_headers, nginx.conf, Caddyfile, htaccess   only when a base is given
 *   fixed-names.txt              the files whose name stays when their content changes, which a
 *                                deploy copies last (fixed-names.ts)
 *   files.json                   every file but itself with its SHA-256 (built-files.ts)
 *
 * A file two packages or variants share is one blob, and a changed example
 * moves only its package's directory, not the engine's files.
 *
 * Every id and alias names one package. With `precompress`, each file a
 * host would compress gets two siblings, `<file>.br` (brotli) and `<file>.gz`, for a server that
 * serves precompressed files (Caddy's `precompressed`, nginx's `gzip_static` and
 * `brotli_static`); the headers enable that for Caddy and nginx.
 *
 * With `compact`, every worker file is stored compressed where that saves enough (./compact.ts), and gets no such
 * sibling.
 *
 * A file or directory of a package whose name begins with a dot is left out, with a note: a web server
 * may read it as its own settings (Apache's `.htaccess`, PHP's `.user.ini`), and those would be the
 * package's word on the site's origin. One that the manifest names is an error: a page would ask for it.
 *
 * A package may also come from npm (D88): a directory with `cdn/index.json` (a language's
 * npm package, `paidia package --npm`) or an `index.json` itself, which is a built
 * directory of one or more packages. Its index is validated (its paths stay inside it), its
 * package directories and the blobs they list are copied as they are, and its entries join the site's
 * index. A package directory is one only under the id of its manifest and the name this build gives its
 * files (`packages/<id>.<hash>/`), and a blob or a file of titles only if it is the file its hash says.
 * What `precompress` wrote there is left out. Its frame documents are not copied: the site's are the
 * framework's.
 *
 * With a `network` list (D105) it also holds a frame document per worker policy made for that
 * list, `frame/network/<policy>/<hash>.html`, whose policy adds `connect-src <list>`; the
 * default documents stay, and foreign code runs in them. `index.json` records the list
 * (`sandbox`), and `element/sandbox.js` is the page's script: it loads `define.js` and calls
 * `configure({ sandbox })` with the same values, so the page and the build cannot differ.
 *
 * The frame documents come from `frames`: the frame build's output (`frames.json` and
 * `frame/`), or the framework's npm package `cdn/` (`frames/<policy>/<hash>.html`).
 *
 * `paidia site` (./cli.ts) runs it; so does `lib.mkPlaygrounds`.
 */
import { createHash } from "node:crypto";
import { chmod, mkdir, readdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { brotliCompress, brotliDecompress, constants, gzip } from "node:zlib";
import {
  headerFiles,
  headersData,
  mergeCsp,
  normaliseBase,
  pageAdditions,
  renderFor,
  trustedTypesAdditions,
} from "../headers/index.ts";
import { buildForPackages, buildSwitches, notesOn, recordOf } from "../sandbox/node.ts";
import { checkSwitches, type SwitchOptions, type SwitchValues } from "../sandbox/rules.ts";
import { cataloguesFor, localeKey, sameLanguage } from "../data/locale-chain.ts";
import { type Catalogue, checkCatalogue, english, isMetaKey } from "../data/messages.ts";
import type { Texts } from "../data/messages-base.ts";
import {
  blobName,
  type DirectoryIndex,
  distinctBytes,
  formatIssues,
  type IndexPackage,
  type Manifest,
  manifestSchema,
  roleBytes,
  rolesServed,
  validate,
  validateIndex,
  variantsAt,
} from "../protocol/index.ts";
import { compact } from "./compact.ts";
import { writeFixedNames } from "./fixed-names.ts";
import { listedTags } from "./listed-tags.ts";
import { filesIn, PLAYGROUNDS, writeFiles } from "./built-files.ts";
import { besidePackage, copy, refuseLinksOut, replaceOutput, warn } from "./output.ts";
import { copyLicences, type Held, stringsOf, writeLicenceList } from "./site-licences.ts";
import { type Piece, pieces, piecesOf, workerFiles } from "./stored-files.ts";
import { titlesPath, writeTitles } from "./titles.ts";

/**
 * The options of `assembleSite`: the directory's, and the page's `sandbox` (D105), a key per
 * switch. The page must configure the same values, which `index.json` records and
 * `element/sandbox.js` configures.
 */
export interface SiteOptions extends SwitchOptions {
  /**
   * The directory to write: a new or empty one, or one that an earlier build wrote. That one is
   * replaced as a whole once the new files are complete. A file in it that no build wrote, or that was
   * changed since, is an error; a header file that `paidia headers` wrote there stays.
   */
  out: string;
  /** Where the site will serve it: also renders `headers/` for that base. Without it, none. */
  base?: string;
  frames: string;
  /**
   * The directory that holds the elements' `element/` and `chunks/` with their licence texts: `cdn/` of the
   * framework's npm package. Without it, the directory has no elements and no list of licences.
   */
  element?: string;
  packages: string[];
  /**
   * Store the packages' files compressed, for a host that limits the size of a site or compresses nothing: the
   * page unpacks them. A remote's engines must then be of the same form (`paidia engines --compact`).
   */
  compact?: boolean;
  /** Write `<file>.br` and `<file>.gz` beside each file a host would compress. */
  precompress?: boolean;
  /** The framework's version, for `index.json`. */
  version?: string;
  /** Write `headers.json` and the headers for `base` (default true; a CDN package needs none). */
  headers?: boolean;
  /**
   * A directory of the site's own texts, `<tag>.json` for each language, a few words or a whole
   * catalogue: they lie over the catalogues the framework ships, key by key (D204). Each file is
   * checked; a directory with none is an error, as is one with other English texts, which are
   * `configure({ messages })`'s to give.
   * `false`: no catalogue, for a language's npm package, whose site's directory has them.
   */
  messages?: string | false;
  /**
   * A directory of the site's own titles for what the packages declare (D205): `<package>/<tag>.json`,
   * by the package's id or an alias, in the shape of a package's `l10n` files. They lie over the
   * package's translations and its manifest, key by key, and `paidia pages` writes them into the
   * pages too. A file that names what the package does not declare is an error.
   */
  titles?: string;
  /**
   * The framed embed's page script (`cdn/embed-page.js` of the framework's npm package, D101):
   * also writes the page, `embed/index.html` and `embed/page.js`, and its header rule. It needs
   * `element`, and the default sandbox: the page runs at the default, so a sandbox setting is a
   * `TypeError`.
   */
  embedPage?: string;
  /**
   * Origins of the site's own servers that its pages connect to, such as a remote
   * (`wss://run.example.org`): `headers.json` lists them for the pages' `connect-src`.
   */
  connectSrc?: string[];
}

/** What a directory is made of, its sandbox apart. */
type DirectoryOptions = Omit<SiteOptions, keyof SwitchOptions>;

/**
 * Extensions of the files hosts compress (Cloudflare's list), as
 * `HOST_COMPRESSED` of ./stored-files.ts: `assemble` stores any other file compressed
 * already. A part (`<file>.part<N>`) counts by its file's extension.
 */
const COMPRESSIBLE = /\.(js|mjs|json|wasm|html|css|svg|txt|map)(\.part\d+)?$/i;

const [brotli, gzipped] = [promisify(brotliCompress), promisify(gzip)];
const unbrotli = promisify(brotliDecompress);

/**
 * A gzip file unpacked as a browser unpacks an answer, to `limit` bytes at most. A file may hold several
 * compressed parts: a browser shows the first alone, and `gunzip` of `node:zlib` joins them all. The
 * platform's stream fails for a second part, and for anything else after the first.
 */
async function gunzipped(packed: Uint8Array<ArrayBuffer>, limit: number): Promise<Buffer> {
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of new Blob([packed])
    .stream()
    .pipeThrough(new DecompressionStream("gzip"))) {
    size += part.byteLength;
    if (size > limit) throw new RangeError("longer than the file beside it");
    parts.push(part);
  }
  return Buffer.concat(parts);
}

/** The files among `paths` that `precompress` may have written beside another of them. */
const siblingsIn = (paths: readonly string[]): string[] => {
  const all = new Set(paths);
  return paths.filter((path) => {
    const file = path.replace(/\.(?:br|gz)$/, "");
    return file !== path && all.has(file) && COMPRESSIBLE.test(file);
  });
};

const sha256 = (data: string | Uint8Array): string =>
  createHash("sha256").update(data).digest("hex");

/**
 * The files under `dir` that lie compressed beside the file they are named after: a package's own. A
 * server sends such a file in place of its neighbour to a browser that takes the encoding, so it fails
 * for one that does not hold the neighbour's content.
 */
async function ownCompressed(dir: string, all: readonly string[]): Promise<Set<string>> {
  const there = new Set(all);
  const own = new Set<string>();
  for (const path of all) {
    const [, file, encoding] = /^(.*)\.(br|gz)$/.exec(path) ?? [];
    if (file === undefined || !there.has(file)) continue;
    const bytes = await readFile(join(dir, file));
    // No more than the neighbour holds: a small file may unpack to any size.
    const [packed, limit] = [await readFile(join(dir, path)), bytes.byteLength + 1];
    const same = await (encoding === "br"
      ? unbrotli(packed, { maxOutputLength: limit })
      : gunzipped(packed, limit)
    ).then(
      (unpacked) => unpacked.equals(bytes),
      () => false,
    );
    if (!same)
      throw new Error(
        `${path} is not ${file} compressed: with --precompress a server sends it to a browser in place of that file. Give it another name in the package, or build without --precompress`,
      );
    own.add(path);
  }
  return own;
}

/**
 * Writes `<file>.br` and `<file>.gz` beside each compressible file under `dir`, each where it is
 * smaller; the files that got one. A package's own file of such a name stays, since its directory is
 * named by its content, and must be that file compressed. A file of `stored` is a compressed stream as it lies.
 */
export async function precompress(
  dir: string,
  stored: ReadonlySet<string> = new Set(),
): Promise<string[]> {
  const written: string[] = [];
  const all = await filesIn(dir);
  const own = await ownCompressed(dir, all);
  const todo = all.filter((f) => COMPRESSIBLE.test(f) && !stored.has(f));
  // A package copied from the Nix store keeps its read-only directories.
  for (const parent of new Set(todo.map((f) => join(dir, f, "..")))) {
    const { mode } = await stat(parent);
    if (!(mode & 0o200)) await chmod(parent, mode | 0o200);
  }
  // zlib's asynchronous calls run on libuv's thread pool: a few at a time.
  const next = async (): Promise<void> => {
    const file = todo.shift();
    if (file === undefined) return;
    const bytes = await readFile(join(dir, file));
    const siblings = {
      br: await brotli(bytes, {
        params: {
          [constants.BROTLI_PARAM_QUALITY]: 11,
          [constants.BROTLI_PARAM_LGWIN]: 24,
          [constants.BROTLI_PARAM_SIZE_HINT]: bytes.byteLength,
        },
      }),
      gz: await gzipped(bytes, { level: 9, memLevel: 9 }),
    };
    const smaller = Object.entries(siblings).filter(
      ([extension, s]) => s.byteLength < bytes.byteLength && !own.has(`${file}.${extension}`),
    );
    for (const [extension, sibling] of smaller)
      await writeFile(join(dir, `${file}.${extension}`), sibling);
    if (smaller.length > 0) written.push(file);
    return next();
  };
  await Promise.all(Array.from({ length: 4 }, next));
  return written.sort();
}

/**
 * The framed embed's page (D101), `embed/index.html` of a built directory, and its policy (not
 * exported by `@paidia/core/build`: only this build writes the page) without
 * `frame-ancestors`, which its header adds (`rulesFor` of `packages/headers`). The policy is the document's own, as a
 * frame document's is: scripts, sheets and data from the page's origin, the frames on it,
 * Trusted Types enforced (D122), no inline script or style, and no `connect-src` but `'self'`:
 * the page opens no remote. The document holds it in a `<meta>` first in its head, follows the
 * reader's colour scheme, then loads the elements and its own script, `page.js` (`packages/element/embed-page.ts`).
 */
export function embedPageDocument(): { html: string; policy: string } {
  // What any page with playgrounds needs (`pageAdditions`), on nothing else: no remote listed.
  const policy = mergeCsp(
    "default-src 'none'; style-src 'self'; base-uri 'none'; form-action 'none'",
    {
      ...pageAdditions(),
      ...trustedTypesAdditions(),
    },
  );
  const html = [
    "<!doctype html>",
    "<html>",
    "<head>",
    '<meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="${policy}">`,
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="color-scheme" content="light dark">',
    "<title>Paidia</title>",
    '<script type="module" src="../element/define.js"></script>',
    '<script type="module" src="page.js"></script>',
    "</head>",
    "<body></body>",
    "</html>",
    "",
  ].join("\n");
  return { html, policy };
}

/** Throws unless every id and alias names one package. */
export function checkNames(
  packages: readonly { id: string; aliases?: readonly string[] | undefined }[],
): void {
  const owner = new Map<string, string>();
  for (const { id, aliases = [] } of packages)
    for (const name of new Set([id, ...aliases])) {
      const other = owner.get(name);
      if (other === undefined) owner.set(name, id);
      else if (name === id && other === id) throw new Error(`two packages with the id ${id}`);
      else throw new Error(`${name} names two packages: ${other} and ${id}`);
    }
}

/** The index's entry for a package: what a host shows before it loads the manifest. */
export function indexEntry(manifest: Manifest, path: string): IndexPackage {
  const count = Math.max(...manifest.workers.map((w) => w.variants.length));
  const served = rolesServed(manifest);
  // The i-th way to run: each worker's i-th variant, or its last (the engine's choice).
  const variants = Array.from({ length: count }, (_, i) => {
    const chosen = variantsAt(manifest, i);
    // A file two workers list is stored once, so it counts once (D113).
    const all = distinctBytes(chosen);
    return {
      runtime: chosen.some((v) => v?.runtime === "wasm") ? ("wasm" as const) : ("js" as const),
      probes: [...new Set(chosen.flatMap((v) => v?.probes ?? []))],
      bytes: all.bytes,
      runBytes: all.runBytes,
      roles: Object.fromEntries(
        served.map((role) => [role, roleBytes(manifest, i, [role]).runBytes]),
      ),
    };
  });
  return {
    id: manifest.id,
    name: manifest.name,
    aliases: manifest.aliases ?? [],
    path,
    license: manifest.license,
    outputs: manifest.outputs.map(({ id, title, triggers }) => ({ id, title, triggers })),
    variants,
  };
}

/**
 * How an index entry's aliases differ from its manifest's; `undefined` where they are the same. A
 * page finds a package by the index's names, and a site configures it by the manifest's (D160).
 */
export function aliasesDiffer(
  entry: Pick<IndexPackage, "aliases">,
  manifest: Pick<Manifest, "aliases">,
): string | undefined {
  const [listed, own] = [entry.aliases, manifest.aliases].map((names = []) =>
    JSON.stringify([...names].sort()),
  );
  return listed === own ? undefined : `the index's aliases are ${listed}, its manifest's ${own}`;
}

/**
 * The catalogues the framework ships (D103): `locales/<tag>.json` of the repository, and of the
 * npm package beside `locales/<tag>.js`.
 */
const SHIPPED = fileURLToPath(new URL("../../locales/", import.meta.url));

/** The theme presets' sheets: `themes/` of the npm package, `packages/themes/css/` of the repository. */
export async function themes(): Promise<string> {
  const npm = fileURLToPath(new URL("../../themes/", import.meta.url));
  const found = await stat(npm).catch(() => undefined);
  return found ? npm : fileURLToPath(new URL("../themes/css/", import.meta.url));
}

/** The catalogue files of `dir` by tag: `<tag>.json`, not `<tag>.notes.json` (a translator's notes). */
async function catalogueFiles(dir: string): Promise<Map<string, string>> {
  const names = (await readdir(dir)).filter(
    (f) => f.endsWith(".json") && !f.endsWith(".notes.json"),
  );
  return new Map(names.map((name) => [name.slice(0, -".json".length), join(dir, name)]));
}

/** The catalogues of `files`, by the key of their tag; a file need not say its `$lang`. */
async function readCatalogues(files: ReadonlyMap<string, string>): Promise<Map<string, Catalogue>> {
  const read = [...files].map(async ([$lang, file]): Promise<[string, Catalogue]> => {
    const catalogue = { $lang, ...(JSON.parse(await readFile(file, "utf8")) as object) };
    if (localeKey(String(catalogue.$lang)) !== localeKey($lang))
      throw new Error(`${file}: $lang is "${catalogue.$lang}", not "${$lang}"`);
    return [localeKey($lang), catalogue];
  });
  return new Map(await Promise.all(read));
}

/**
 * Writes a file in `blobs/` for each catalogue the framework ships but English (built in), and
 * for each language that `dir` has a `<tag>.json` for: `export default` of the catalogue, so a
 * bundler can import it and the page can read it as text. The texts of `dir` lie over the shipped
 * ones as they would on a page (`cataloguesFor`), so words for `pt` are in the file for `pt-BR` too,
 * and `es-MX` is the shipped `es` with the site's words. A page fetches one file for them all.
 * Returns the index's `messages` entries.
 */
export async function writeMessages(
  out: string,
  dir?: string,
): Promise<NonNullable<DirectoryIndex["messages"]>> {
  const files = dir === undefined ? new Map<string, string>() : await catalogueFiles(dir);
  if (dir !== undefined && files.size === 0)
    throw new Error(`${dir}: no message catalogue, <tag>.json, in it`);
  const site = await readCatalogues(files);
  const shipped = await readCatalogues(await catalogueFiles(SHIPPED));
  const own = Object.entries(site.get("en") ?? {});
  if (own.some(([key, text]) => !isMetaKey(key) && (english as Texts)[key] !== text))
    throw new Error(
      `${files.get("en")}: English is built in, so no page fetches this file: give your English words with configure({ messages: { en: { … } } })`,
    );
  site.delete("en");
  shipped.delete("en");
  // The site's first: a mistake is in its file.
  const tags = listedTags([...site.values(), ...shipped.values()].map(({ $lang }) => $lang));
  const listed: [string, { path: string; hash: string }][] = [];
  await mkdir(join(out, "blobs"), { recursive: true });
  for (const { given, tag: $lang } of tags) {
    const file = files.get(given) ?? `${given}.json`;
    if ($lang === undefined)
      throw new Error(`${file}: no page looks for "${given}": use a tag such as "de" or "pt-BR"`);
    const over = cataloguesFor([site, shipped], $lang).filter((c) => sameLanguage(c.$lang, $lang));
    const catalogue = Object.assign({}, ...over.reverse(), { $lang }) as Catalogue;
    const problems = checkCatalogue(catalogue);
    if (problems.length > 0) throw new Error(`${file}: ${problems.join("; ")}`);
    const text = `export default ${JSON.stringify(catalogue)};\n`;
    const hash = sha256(text);
    const path = `blobs/${hash}.js`;
    await writeFile(join(out, path), text);
    listed.push([$lang, { path, hash }]);
  }
  return Object.fromEntries(listed.sort(([a], [b]) => (a < b ? -1 : 1)));
}

/**
 * The Subresource Integrity value of a directory's `index.json`, by which a page on another origin
 * pins it (`configure({ sources })`, `data-sources`): the index names each file by its hash.
 */
export async function indexIntegrity(dir: string): Promise<string> {
  const bytes = await readFile(join(dir, "index.json"));
  return `sha256-${createHash("sha256").update(bytes).digest("base64")}`;
}

/** Whether a name on the path begins with a dot, so that a web server may read it as its settings. */
const hasDotName = (path: string): boolean => /(?:^|\/)\./.test(path);

/**
 * The files of a package in `dir` that a site gets, as paths in it, sorted: all but `except` and those
 * with a dot name, which a note lists. An error where the manifest names one of those, in any of its
 * strings: a page would ask for the file and not find it.
 */
async function packageFiles(
  manifest: Manifest,
  dir: string,
  except: ReadonlySet<string> = new Set(),
): Promise<string[]> {
  const named = stringsOf(manifest).filter((name) => !except.has(name));
  const found: string[] = [];
  // By `stat`: `renamePackage` links its files (modules/engine-lib.nix).
  const walk = async (path: string): Promise<void> => {
    if (except.has(path)) return;
    if (hasDotName(path)) {
      const asked = named.find((name) => name === path || name.startsWith(`${path}/`));
      if (asked !== undefined)
        throw new Error(
          `${manifest.id}: the manifest names ${asked}, which no site gets: a web server may read a file whose name begins with a dot as its settings. Give it another name`,
        );
      if (!besidePackage(path))
        warn(
          `note: ${manifest.id}: ${path} is left out: a web server may read a file whose name begins with a dot as its settings`,
        );
    } else if ((await stat(join(dir, path))).isDirectory())
      for (const name of await readdir(join(dir, path)))
        await walk(path === "" ? name : `${path}/${name}`);
    else found.push(path);
  };
  await walk("");
  return found.sort();
}

/**
 * Where a site holds the package `id`, whose files are those at `paths` of `dir`: a directory named by
 * the hash of their paths and contents. The manifest's own would not do: it says nothing of an
 * example's text, and a browser keeps the directory's files for a year.
 */
async function directoryOf(id: string, dir: string, paths: readonly string[]): Promise<string> {
  const all = createHash("sha256");
  for (const path of paths) all.update(`${path} ${sha256(await readFile(join(dir, path)))}\n`);
  return `packages/${id}.${all.digest("hex").slice(0, 12)}/`;
}

/**
 * Stores the file at `source` as the blob of a piece of the package `id`, once. An error unless it is
 * the file the manifest lists: a blob's name is its hash, and a browser keeps it for a year.
 */
async function storeBlob(id: string, piece: Piece, source: string, out: string): Promise<void> {
  if (sha256(await readFile(source)) !== piece.hash)
    throw new Error(`${id}: ${piece.path} is not the file the manifest lists (sha256 differs)`);
  const target = join(out, "blobs", blobName(piece.hash, piece.file));
  if (!(await stat(target).catch(() => undefined))) await copy(source, target);
}

/** Copies the files at `paths` from `dir` to `to`. */
async function copyFiles(dir: string, to: string, paths: readonly string[]): Promise<void> {
  for (const path of paths) await copy(join(dir, path), join(to, path));
}

type FrameEntries = Record<"wasm" | "eval" | "plain" | "render", { path: string; header: string }>;

/**
 * The frame documents of `dir`, copied to `out/frame/`: the frame build's output
 * (`frames.json`, `frame/`), or the npm package's `cdn/` (`frames/<policy>/<hash>.html`,
 * whose header policy is its `<meta>` policy and `sandbox allow-scripts`, as the build wrote it).
 */
export async function copyFrames(dir: string, out: string): Promise<FrameEntries> {
  const listed = join(dir, "frames.json");
  if (await stat(listed).catch(() => undefined)) {
    await copy(join(dir, "frame"), join(out, "frame"));
    return JSON.parse(await readFile(listed, "utf8")) as FrameEntries;
  }
  const entries: Partial<FrameEntries> = {};
  for (const kind of ["wasm", "eval", "plain", "render"] as const) {
    const [name, ...more] = (await readdir(join(dir, "frames", kind)).catch(() => [])).filter((f) =>
      f.endsWith(".html"),
    );
    if (name === undefined || more.length > 0)
      throw new Error(`${dir}: frames/${kind}/ must hold one frame document`);
    const html = await readFile(join(dir, "frames", kind, name), "utf8");
    const meta = /<meta http-equiv="Content-Security-Policy" content="([^"]*)">/.exec(html)?.[1];
    if (meta === undefined) throw new Error(`${dir}/frames/${kind}/${name}: no policy in a <meta>`);
    await mkdir(join(out, "frame", kind), { recursive: true });
    await copy(join(dir, "frames", kind, name), join(out, "frame", kind, name));
    entries[kind] = { path: `frame/${kind}/${name}`, header: `${meta}; sandbox allow-scripts` };
  }
  return entries as FrameEntries;
}

/**
 * The page's script for a sandbox the build was given (D105): it loads `define.js` and calls
 * `configure` with the values `index.json` records. A page loads this in place of `define.js`.
 */
export function sandboxScript(sandbox: SwitchOptions): string {
  return scriptFor(recordOf(checkSwitches(sandbox)));
}

const scriptFor = (value: Record<string, unknown>): string =>
  `import { configure } from "./define.js";\nconfigure({ sandbox: ${JSON.stringify(value)} });\n`;

/**
 * The packages of a built directory from npm (`<dir>/cdn/index.json`, or `<dir>/index.json`):
 * their directories and blobs copied to `out`, their index entries returned, and what `out` holds of each.
 */
async function addBuilt(
  dir: string,
  out: string,
): Promise<{ added: IndexPackage[]; read: Held[] }> {
  const root = (await stat(join(dir, "cdn", "index.json")).catch(() => undefined))
    ? join(dir, "cdn")
    : dir;
  await refuseLinksOut(dir, { part: root === dir ? "" : "cdn", skip: hasDotName });
  // Validated: its paths stay inside its directory, so a copy never reaches outside it.
  let index: DirectoryIndex;
  try {
    index = validateIndex(JSON.parse(await readFile(join(root, "index.json"), "utf8")));
  } catch (error) {
    throw new Error(`${root}/${error instanceof Error ? error.message : String(error)}`);
  }
  const read: Held[] = [];
  for (const entry of index.packages) {
    const path = entry.path.endsWith("/") ? entry.path : `${entry.path}/`;
    const from = join(root, path);
    const text = await readFile(join(from, "manifest.json"), "utf8").catch(() => undefined);
    if (text === undefined)
      throw new Error(`${root}/index.json: ${entry.id} is not at ${path}: no manifest.json there`);
    const result = validate(manifestSchema, JSON.parse(text));
    if (!result.ok) throw new Error(`${root}/${path}: ${formatIssues(result.issues)}`);
    const manifest = result.value;
    // Where this build would put it, and under no other name: another path could be the elements'
    // (`element/`), and a directory that its files do not name is kept by a browser when they change.
    let kept = await packageFiles(manifest, from);
    let place = await directoryOf(manifest.id, from, kept);
    // `precompress` writes its files after the directory got its name. Only the name tells them from a
    // package's own `<file>.gz`, which it counts.
    const siblings = siblingsIn(kept);
    if (path !== place && siblings.length > 0) {
      kept = kept.filter((file) => !siblings.includes(file));
      place = await directoryOf(manifest.id, from, kept);
    }
    if (entry.id !== manifest.id || path !== place)
      throw new Error(
        `${root}/index.json: ${entry.id} at ${path} is not ${manifest.id} at ${place}, as its manifest and its files name it${
          siblings.length > 0
            ? ` (without ${siblings[0]} and the like, which --precompress writes: if the package has such a file of its own, give the directory as it is built without --precompress)`
            : ""
        }`,
      );
    const differ = aliasesDiffer(entry, manifest);
    if (differ) throw new Error(`${root}/${path}: ${differ}`);
    await copyFiles(from, join(out, path), kept);
    // Its titles, where another site's build laid some over the package's (D205).
    for (const [tag, titles] of Object.entries(entry.l10n ?? {})) {
      const named = titlesPath(entry.id, tag, titles.hash);
      if (titles.path !== named)
        throw new Error(
          `${root}/index.json: the titles of ${entry.id} in ${tag} are at ${titles.path}, not at ${named}, as their hash names them`,
        );
      const text = await readFile(join(root, named));
      if (sha256(text) !== titles.hash)
        throw new Error(`${root}/${named} is not the file the index lists (sha256 differs)`);
      await mkdir(dirname(join(out, named)), { recursive: true });
      await writeFile(join(out, named), text);
    }
    read.push({ manifest, path, files: kept });
    for (const piece of pieces(manifest))
      await storeBlob(
        manifest.id,
        piece,
        join(root, index.blobs, blobName(piece.hash, piece.file)),
        out,
      );
  }
  return { added: index.packages, read };
}

/**
 * Stores the worker files of the packages in `out` compressed (./compact.ts): their blobs, their manifests, and so
 * their directories' names. `held` and `entries` say the same of each package afterwards, in their order.
 */
async function compactBlobs(out: string, held: Held[], entries: IndexPackage[]): Promise<void> {
  const manifests = held.map(({ path }) => join(out, path, "manifest.json"));
  const texts = await Promise.all(manifests.map((file) => readFile(file, "utf8")));
  const at = ({ hash, file }: Piece) => join(out, "blobs", blobName(hash, file));
  const made = await compact(texts.map((text) => ({ text, at })));
  for (const [i, text] of made.entries()) {
    const [one, entry, file] = [held[i], entries[i], manifests[i]];
    if (!one || !entry || !file || text === texts[i]) continue;
    await writeFile(file, text);
    const manifest = JSON.parse(text) as Manifest;
    const path = await directoryOf(manifest.id, join(out, one.path), one.files);
    await rename(join(out, one.path), join(out, path));
    held[i] = { ...one, manifest, path };
    const { variants } = indexEntry(manifest, path);
    entries[i] = { ...entry, path, variants, hash: sha256(text) };
  }
}

/**
 * Writes the directory in place of an earlier build's; throws, with nothing changed, where `out` holds
 * what no build wrote, and a `TypeError` for a switch's value that is none.
 */
export async function assembleSite(options: SiteOptions): Promise<void> {
  const sandbox = checkSwitches(options);
  const { frames, element, embedPage, messages, titles } = options;
  const given = [frames, element, embedPage, messages, titles, ...options.packages];
  const from = given.filter((path) => typeof path === "string");
  await replaceOutput(from, options.out, PLAYGROUNDS, (out) =>
    writeSite({ ...options, out }, sandbox),
  );
}

/** The same with the switches' values checked, into an empty directory. */
async function writeSite(options: DirectoryOptions, sandbox: SwitchValues): Promise<void> {
  const manifests = await writeParts(options, sandbox);
  if (options.precompress) {
    const streams = manifests.flatMap(workerFiles).filter((file) => file.encoding !== undefined);
    const paths = streams.flatMap(piecesOf).map((p) => `blobs/${blobName(p.hash, p.file)}`);
    await precompress(options.out, new Set(paths));
  }
  if (options.headers !== false) await writeFixedNames(options.out);
  await writeFiles(options.out);
}

/**
 * All but the lists of the files; the packages' manifests. The switches' values are opaque here, so each step is for
 * all of them.
 */
async function writeParts(options: DirectoryOptions, sandbox: SwitchValues): Promise<Manifest[]> {
  const { out } = options;
  await mkdir(join(out, "packages"), { recursive: true });
  await mkdir(join(out, "blobs"), { recursive: true });
  const frameEntries = await copyFrames(options.frames, out);
  const target = { out, frames: frameEntries, prefix: "frame/" };
  const switches = await buildSwitches(sandbox, target);
  if (options.embedPage !== undefined && (switches.record || !options.element))
    throw new TypeError(
      "embedPage: the framed embed's page needs the elements (element) and runs at the default sandbox (no sandbox setting)",
    );
  if (options.element) {
    if (!(await stat(join(options.element, "element", "define.js")).catch(() => undefined)))
      throw new Error(
        `${options.element}: no element/define.js in it: element is the directory that holds element/ and chunks/, as the npm package's cdn/ does`,
      );
    // The files, also where one of them is a link: a deploy copies files.
    for (const part of ["element", "chunks"])
      await copy(join(options.element, part), join(out, part));
    await copy(await themes(), join(out, "element", "themes"));
    await copyLicences(options.element, out);
    if (switches.record)
      await writeFile(join(out, "element", "sandbox.js"), scriptFor(recordOf(sandbox)));
  }

  if (options.embedPage !== undefined) {
    await mkdir(join(out, "embed"), { recursive: true });
    await writeFile(join(out, "embed", "index.html"), embedPageDocument().html);
    await copy(options.embedPage, join(out, "embed", "page.js"));
  }

  const entries: IndexPackage[] = [];
  const held: Held[] = [];
  for (const dir of options.packages) {
    if (
      !(await stat(join(dir, "manifest.json")).catch(() => undefined)) &&
      ((await stat(join(dir, "cdn", "index.json")).catch(() => undefined)) ||
        (await stat(join(dir, "index.json")).catch(() => undefined)))
    ) {
      const { added, read } = await addBuilt(dir, out);
      checkNames([...entries, ...added]);
      entries.push(...added);
      held.push(...read);
      continue;
    }
    await refuseLinksOut(dir, { skip: hasDotName });
    const text = await readFile(join(dir, "manifest.json"), "utf8");
    const result = validate(manifestSchema, JSON.parse(text));
    if (!result.ok) throw new Error(`${dir}: ${formatIssues(result.issues)}`);
    const manifest = result.value;
    checkNames([...entries, manifest]);
    const stored = pieces(manifest);
    // The worker files go to `blobs/`, not into the package's directory, which its files name.
    const worker = new Set(stored.map((p) => p.path));
    const kept = await packageFiles(manifest, dir, worker);
    const path = await directoryOf(manifest.id, dir, kept);
    await copyFiles(dir, join(out, path), kept);
    held.push({ manifest, path, files: kept });
    for (const piece of stored) await storeBlob(manifest.id, piece, join(dir, piece.path), out);
    entries.push({
      ...indexEntry(manifest, path),
      hash: sha256(text),
    });
    for (const note of notesOn(manifest, sandbox)) warn(`note: ${note}`);
  }

  if (options.compact) await compactBlobs(out, held, entries);
  if (options.element) await writeLicenceList(out, held, options.version);

  // The frames that the packages need besides (D160): only where one does.
  const manifests = held.map(({ manifest }) => manifest);
  const needed = await buildForPackages(sandbox, manifests, target);
  const messages = options.messages === false ? {} : await writeMessages(out, options.messages);

  const frames = Object.fromEntries(
    Object.entries(frameEntries).map(([policy, f]) => [policy, f.path]),
  ) as DirectoryIndex["frames"];
  const base = options.base === undefined ? undefined : normaliseBase(options.base);
  const index: DirectoryIndex = {
    paidia: 2,
    ...(options.version === undefined ? {} : { version: options.version }),
    blobs: "blobs/",
    packages:
      options.titles === undefined
        ? entries
        : await writeTitles(out, options.titles, entries, manifests),
    ...(Object.keys(messages).length > 0 ? { messages } : {}),
    frames,
    ...needed.listed,
    ...(switches.record ? { sandbox: switches.record } : {}),
    ...(base === undefined ? {} : { headers: { base } }),
  };
  await writeFile(join(out, "index.json"), `${JSON.stringify(index, null, 2)}\n`);

  if (options.headers === false) return manifests;
  const data = headersData({
    frames: {
      ...Object.fromEntries(
        Object.entries(frameEntries).map(([policy, f]) => [policy, { header: f.header }]),
      ),
      ...switches.headers,
      ...needed.headers,
    },
    ...(options.connectSrc === undefined ? {} : { connectSrc: options.connectSrc }),
    ...(options.embedPage === undefined ? {} : { embed: { header: embedPageDocument().policy } }),
    ...(options.precompress ? { precompressed: true } : {}),
  });
  await writeFile(join(out, "headers.json"), `${JSON.stringify(data, null, 2)}\n`);
  if (base !== undefined) {
    await mkdir(join(out, "headers"), { recursive: true });
    for (const [file, host] of headerFiles())
      await writeFile(join(out, "headers", file), renderFor(host, data, { base }));
  }
  return manifests;
}
