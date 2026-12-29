/**
 * A pack (docs/plan.md D251): Paidia and chosen languages in one classic script, which a page carries or loads
 * from beside it, so that its playgrounds run where no module script and no `fetch` reaches a file, such as on a
 * page opened from disk. `paidia pack` (./cli.ts) writes it, in one of three forms.
 *
 * A folder:
 *
 *   pack.js                      everything a page runs
 *   element/static.css, …        the sheets that a page links, with the theme presets
 *   packages/<id>.<hash>/…       the licence texts and sources of each language, which nothing asks for
 *   LICENSE-MIT.txt, LICENSE-APACHE.txt, licenses.md, licenses.txt   whose code the pack holds (site-licences.ts)
 *   files.json                   every file but itself with its SHA-256 (built-files.ts)
 *
 * Or one HTML file, from a page that names the folder's script and sheets: each stands in the page in place of the
 * element that names it, and the licence texts in a block that no browser runs.
 *
 * Or the folder without the elements and their sheets, for a page whose own bundler has them from the npm package:
 *
 *   pack.js, pack.d.ts           a module whose default export is what `configure()` takes for the languages
 *   parts/<name>.js              their files, each part a module that `pack.js` imports when a page first asks for
 *                                one of its files: what stands in a language's directory, and each blob
 *
 * The languages come from a playgrounds directory that `assembleSite` writes first, so a pack takes the packages
 * that a site takes and holds the same bytes, each by its hash: the script gives the page the hash of the
 * directory's `index.json`. Left out are the files that only a variant with threads needs, since a pack's frame has
 * none, and a package that runs in no other way is refused.
 *
 * The script is `cdn/pack.js` (`packages/element/pack.ts`) and a call of its `start()`, or of `settingsOf()` in a
 * module. It is ASCII: a page's encoding, which a classic script is read by, changes nothing of it.
 */
import { isUtf8 } from "node:buffer";
import { mkdir, mkdtemp, readFile, realpath, rename, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { promisify } from "node:util";
import { gzip } from "node:zlib";
import type { ChunkTable } from "../element/chunks.ts";
import { NOTICES, OWN_LICENCES, UTF8_MARK } from "../element/notices.ts";
import { type Pack, type PackedFile, type PackedFiles, SLOT } from "../element/pack.ts";
import {
  blobName,
  type Manifest,
  needsThreads,
  threadsAt,
  validateIndex,
  variantCount,
  variantsAt,
} from "../protocol/index.ts";
import { filesIn, PACK, PACK_SCRIPT, writeFiles } from "./built-files.ts";
import { childOf, parse } from "./html.ts";
import { remove, replaceOutput } from "./output.ts";
import {
  ENTRIES,
  filesOf,
  folderScripts,
  loadedBy,
  loadingIn,
  PACK_MARK,
  pathOf,
} from "./pack-page.ts";
import { assembleSite, indexIntegrity } from "./site.ts";
import { besideManifest, type Held, licenceList } from "./site-licences.ts";
import { pieces } from "./stored-files.ts";

/** What `writePack` and `packPage` take. */
export interface PackOptions {
  /** The framework's `cdn/`, as its npm package holds it. */
  cdn: string;
  /** The languages, as `assembleSite` takes them. */
  packages: readonly string[];
  /** The site's own texts and titles, as `assembleSite` takes them. */
  messages?: string;
  titles?: string;
  /** The framework's version. */
  version: string;
}

/** The address that a pack's files are named below: no host has it (RFC 2606). */
const BASE = "https://pack.invalid/";

/** The one file of `cdn/mapped/` that a pack needs not: it does over a network what the pack does. */
const LOADER = "loader.js";
const MAPPED = "cdn/mapped/";

/** The list of the licences: its name in a folder, and the id of the element that holds it in a page. */
const LIST = "licenses.txt";
export const LICENCES = "paidia-licenses";

const gzipped = promisify(gzip);

/** A pack before it is written: its script, and the files that go beside it, by their paths. */
interface Made {
  /** The ids of its languages. */
  ids: string[];
  script: string;
  /** The modules that a bundler's `pack.js` imports; none in the other forms, whose script holds all. */
  parts: ReadonlyMap<string, string>;
  sheets: ReadonlyMap<string, Buffer>;
  /** The licence texts and the sources, with `licenses.txt`, which lists them. */
  licences: ReadonlyMap<string, Buffer>;
}

/** The elements' modules by the names that they import each other by, and by those that a page imports. */
async function modulesOf(
  cdn: string,
  { prefix = "", chunks }: ChunkTable,
): Promise<Pack["modules"]> {
  const core = prefix.slice(0, -MAPPED.length);
  const settings = `${core}pack`;
  const read = Object.keys(chunks)
    .filter((name) => name !== LOADER)
    .map(async (name) => [prefix + name, await readFile(join(cdn, "mapped", name), "utf8")]);
  return {
    ...Object.fromEntries(await Promise.all(read)),
    [settings]: `import { configure } from ${JSON.stringify(`${prefix}index.js`)};\nconfigure(globalThis[Symbol.for(${JSON.stringify(SLOT)})]);\n`,
    ...Object.fromEntries(
      Object.entries(ENTRIES).map(([name, file]) => [
        core + name.slice("./".length),
        `import ${JSON.stringify(settings)};\nexport * from ${JSON.stringify(prefix + file)};\n`,
      ]),
    ),
  };
}

/** The frame documents that an inline frame opens, as the loader's table lists them. */
async function framesOf(cdn: string, { frames = {} }: ChunkTable): Promise<Pack["frames"]> {
  const read = Object.entries(frames).map(async ([kind, { path }]) => [
    kind,
    await readFile(join(cdn, "mapped", path), "utf8"),
  ]);
  return Object.fromEntries(await Promise.all(read)) as Pack["frames"];
}

/** The blobs of a package that a frame without threads may ask for. */
function blobsOf(manifest: Manifest): string[] {
  return Array.from({ length: variantCount(manifest) }, (_, index) => index)
    .filter((index) => !threadsAt(manifest, index))
    .flatMap((index) => {
      const chosen = variantsAt(manifest, index);
      const workers = manifest.workers.map((worker, i) => ({
        ...worker,
        variants: [chosen[i]].filter((variant) => variant !== undefined),
      }));
      return pieces({ ...manifest, workers }).map(({ hash, file }) => blobName(hash, file));
    });
}

/** A package that no pack can run, by why; undefined for any other. */
function refusal(manifest: Manifest): string | undefined {
  const { name, workers } = manifest;
  if (workers.some((worker) => worker.variants.length === 0))
    return `${name} runs on a server, which a pack does not have`;
  return needsThreads(manifest)
    ? `${name} runs only with threads, which a pack does not have`
    : undefined;
}

async function packed(file: string): Promise<PackedFile> {
  const bytes = await readFile(file);
  const small = await gzipped(bytes, { level: 9 });
  return small.byteLength < bytes.byteLength
    ? { base64: small.toString("base64"), gzip: true }
    : { base64: bytes.toString("base64") };
}

/** The longest text that Chromium and Node.js hold is of 2^29 characters: a script has to stay below. */
const LONGEST = 500_000_000;

/** A value as JavaScript that a classic script holds anywhere: in ASCII, with nothing that ends its element. */
const literal = (value: unknown): string =>
  JSON.stringify(value)
    .replace(/[^ -~]/g, (unit) => `\\u${unit.charCodeAt(0).toString(16).padStart(4, "0")}`)
    .replace(/<(?=[!/])/g, "\\u003c");

/** The module of a part, by what it holds: a language's directory, or a blob. */
const partFile = (key: string): string => `parts/${key.replace(/^[^/]+\/|\/$/g, "")}.js`;

/**
 * The files that a page reads before a reader does anything, its index, its titles and the manifests, and the
 * others in parts: what a page asks for together, as from a server.
 */
function parted(files: [string, PackedFile][]): [PackedFiles, Map<string, PackedFiles>] {
  const first: Record<string, PackedFile> = {};
  const parts = new Map<string, Record<string, PackedFile>>();
  for (const [path, file] of files) {
    const [directory] = /^packages\/[^/]+\/(?!manifest\.json$)/.exec(path) ?? [];
    const key = directory ?? (path.startsWith("blobs/") ? path : undefined);
    if (key === undefined) first[path] = file;
    else parts.set(key, { ...parts.get(key), [path]: file });
  }
  return [first, parts];
}

/** Reads what a pack is made of; `holder` is what a reader of the licences has before them. */
async function madeOf(
  { cdn, packages, messages, titles, version }: PackOptions,
  holder: "pack" | "module" | "page",
): Promise<Made> {
  const code = await readFile(join(cdn, PACK_SCRIPT), "utf8").catch(() => {
    throw new Error(`${cdn}: no ${PACK_SCRIPT} in it: a pack is made of the framework's cdn/`);
  });
  const table: ChunkTable = JSON.parse(await readFile(join(cdn, "mapped", "chunks.json"), "utf8"));
  const work = await mkdtemp(join(tmpdir(), "paidia-pack-"));
  try {
    const out = join(work, "paidia");
    await assembleSite({
      out,
      frames: cdn,
      element: cdn,
      packages: [...packages],
      version,
      headers: false,
      ...(messages === undefined ? {} : { messages }),
      ...(titles === undefined ? {} : { titles }),
    });
    const index = validateIndex(JSON.parse(await readFile(join(out, "index.json"), "utf8")));
    const held: Held[] = [];
    for (const { path } of index.packages) {
      const dir = join(out, path);
      const manifest: Manifest = JSON.parse(await readFile(join(dir, "manifest.json"), "utf8"));
      const why = refusal(manifest);
      if (why !== undefined) throw new Error(why);
      held.push({ manifest, path, files: await filesIn(dir) });
    }
    const beside = held.flatMap((one) => besideManifest(one).map((file) => one.path + file));
    const unasked = new Set(beside);
    const asked = [
      "index.json",
      ...(await filesIn(join(out, "packages"))).map((path) => `packages/${path}`),
      ...Object.values(index.messages ?? {}).map(({ path }) => path),
      ...new Set(
        held.flatMap(({ manifest }) => blobsOf(manifest)).map((name) => index.blobs + name),
      ),
    ].filter((path) => !unasked.has(path) && !path.endsWith("/source.json"));
    const reading = asked.map(
      async (path): Promise<[string, PackedFile]> => [
        // As the page asks for it.
        new URL(path, BASE).href.slice(BASE.length),
        await packed(join(out, path)),
      ],
    );
    const written = await Promise.all(reading);
    const size = written.reduce((sum, [, { base64 }]) => sum + base64.length, 0);
    const module = holder === "module";
    if (!module && size > LONGEST)
      throw new Error(
        `the languages take ${Math.ceil(size / 1e6)} MB, more than the ${LONGEST / 1e6} MB that a browser reads as one script: choose fewer`,
      );
    const common = {
      base: BASE,
      integrity: await indexIntegrity(out),
      frames: await framesOf(cdn, table),
    };
    const ids = held.map(({ manifest }) => manifest.id);
    const sheets = (module ? [] : await filesIn(join(out, "element")))
      .filter((path) => path.endsWith(".css"))
      .map((path) => `element/${path}`);
    const texts = [...OWN_LICENCES, NOTICES, ...beside];
    const read = async (path: string) => [path, await readFile(join(out, path))] as const;
    const where = holder === "page" ? `the element #${LICENCES}` : LIST;
    const mark = `${PACK_MARK}${version}: ${ids.join(", ")}. Licenses of what it holds: ${where} */\n`;
    const [files, parts] = module
      ? parted(written)
      : [Object.fromEntries(written), new Map<string, PackedFiles>()];
    const all: Pack = { ...common, files, modules: await modulesOf(cdn, table) };
    return {
      ids,
      script: module
        ? `${mark}${code}\nexport default paidiaPack.settingsOf({\n...${literal({ ...common, files })},\nparts: {\n${[
            ...parts.keys(),
          ]
            .map((key) => `${literal(key)}: () => import(${literal(`./${partFile(key)}`)}),\n`)
            .join("")}},\n});\n`
        : `${mark}(() => {\n${code}\npaidiaPack.start(${literal(all)});\n})();\n`,
      parts: new Map(
        [...parts].map(([key, held]) => [partFile(key), `export default ${literal(held)};\n`]),
      ),
      sheets: new Map(await Promise.all(sheets.map(read))),
      licences: new Map([
        [LIST, Buffer.from(licenceList(held, version, holder))] as const,
        ...(await Promise.all(texts.map(read))),
      ]),
    };
  } finally {
    await remove(work);
  }
}

/** What the module gives, for a bundler that reads types. */
const TYPES = `import type { ConfigureOptions } from "@paidia/core/element";

/** The languages of this pack, for \`configure()\`. */
declare const pack: Required<Pick<ConfigureOptions, "sources" | "frames" | "frameDocument">>;
export default pack;
`;

/** Writes the folder `out`, in place of an earlier pack; as a `module`, for a page's own bundler. */
export async function writePack(
  out: string,
  options: PackOptions,
  { module = false }: { module?: boolean } = {},
): Promise<Written> {
  const { cdn, messages, titles, packages } = options;
  const from = [cdn, messages, titles, ...packages].filter((path) => path !== undefined);
  return replaceOutput(from, out, PACK, async (dir) => {
    const { ids, script, parts, sheets, licences } = await madeOf(
      options,
      module ? "module" : "pack",
    );
    const types = module ? [["pack.d.ts", TYPES] as const] : [];
    for (const [path, content] of [
      [PACK_SCRIPT, script] as const,
      ...parts,
      ...types,
      ...sheets,
      ...licences,
    ]) {
      await mkdir(dirname(join(dir, path)), { recursive: true });
      await writeFile(join(dir, path), content);
    }
    await writeFiles(dir);
    const bytes = [script, ...parts.values()].reduce((sum, { length }) => sum + length, 0);
    return { ids, bytes, asks: [], moved: false };
  });
}

/** What was written. */
export interface Written {
  /** The ids of the languages. */
  ids: string[];
  /** The size of the folder's scripts, or of the page. */
  bytes: number;
  /** What a page still asks for beside itself, such as a script or an image, as it is written there. */
  asks: string[];
  /** Whether the page is written into another directory than it was in, so that its addresses lead elsewhere. */
  moved: boolean;
}

/** The attributes that name a file, which the element with its content has not. */
const OF_A_FILE = new Set([
  "src",
  "href",
  "rel",
  "type",
  "integrity",
  "crossorigin",
  "async",
  "defer",
]);

const escaped = (text: string): string => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;");

/** The licence texts as an element that no browser shows: a page may show it, or a reader find it in the source. */
function licencesIn(licences: Made["licences"]): string {
  const texts = [...licences].map(([path, bytes]) => {
    if (path === LIST) return bytes.toString("utf8").slice(UTF8_MARK.length);
    return isUtf8(bytes)
      ? `==== ${path}\n\n${bytes.toString("utf8")}`
      : `==== ${path}, in base64\n\n${bytes.toString("base64")}\n`;
  });
  return `<template id="${LICENCES}"><pre>\n${escaped(texts.join("\n"))}</pre></template>\n`;
}

/**
 * Writes the page at `page` as the file `out`, with a pack in it: the script `pack.js` and the pack's sheets that
 * the page names stand in it, and the licence texts at the end of its body. The rest stays as it is written. An earlier
 * file there stays until the new one is whole.
 */
export async function packPage(page: string, out: string, options: PackOptions): Promise<Written> {
  const [from, to] = [await realpath(page), await realpath(out).catch(() => undefined)];
  if (from === to) throw new Error(`${out} is the page itself: name another file`);
  if (to !== undefined && !(await readFile(to, "utf8")).includes(PACK_MARK))
    throw new Error(`${out} is there, and holds no pack to replace: name another file`);
  const bytes = await readFile(page);
  if (!isUtf8(bytes))
    throw new Error(
      `${page} is not in UTF-8: save it in that encoding, with <meta charset="utf-8"> in its head`,
    );
  const html = bytes.toString("utf8");
  const tree = parse(html);
  const elements = loadingIn(tree);
  const [pack, another] = folderScripts(elements);
  if (pack === undefined || another !== undefined)
    throw new Error(
      `${page} ${pack ? "loads pack.js more than once" : "loads no pack.js"}: a page has one <script src="pack.js"></script> in its head, before every module script, and the pack takes its place`,
    );
  const { script, folder } = pack;
  const made = await madeOf(options, "page");
  const placed: { from: number; to: number; text: string }[] = [];
  const asks: string[] = [];
  for (const element of elements) {
    const path = element.tag === "link" ? pathOf(loadedBy(element) ?? "") : "";
    const sheet = path.startsWith(folder) ? made.sheets.get(path.slice(folder.length)) : undefined;
    const [tag, content] =
      element === script ? ["script", made.script] : sheet ? ["style", sheet.toString("utf8")] : [];
    if (tag === undefined) {
      asks.push(...filesOf(element));
      continue;
    }
    const kept = [...element.attributes]
      .filter(([name]) => !OF_A_FILE.has(name))
      .map(([, { place }]) => html.slice(place.from, place.to));
    placed.push({ ...element.outer, text: `<${tag}${kept.join("")}>\n${content}</${tag}>` });
  }
  const root = childOf(tree, "html");
  const end = (root && childOf(root, "body"))?.to || html.length;
  placed.push({ from: end, to: end, text: licencesIn(made.licences) });
  let text = "";
  let at = 0;
  for (const { from: start, to: stop, text: content } of placed.sort((a, b) => a.from - b.from)) {
    text += html.slice(at, start) + content;
    at = stop;
  }
  text += html.slice(at);
  const target = to ?? resolve(out);
  await mkdir(dirname(target), { recursive: true });
  const building = join(dirname(target), `.${basename(target)}.${process.pid}.tmp`);
  try {
    await writeFile(building, text);
    await rename(building, target);
  } catch (error) {
    await remove(building);
    throw error;
  }
  return {
    ids: made.ids,
    bytes: Buffer.byteLength(text),
    asks: [...new Set(asks)],
    moved: (await realpath(dirname(target))) !== dirname(from),
  };
}
