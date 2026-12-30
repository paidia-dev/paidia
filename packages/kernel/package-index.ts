/**
 * The package index of a built directory (docs/plan.md D5, D12, D69): its index,
 * each package's manifest, its grammar as data (`grammar.ts`), renderers and the
 * frame documents, per base. A name (an id or an alias) is resolved to an id once, so a
 * package and its alias are one entry. Highlighting code and drawing items need only this
 * and never build an `Engine`, so this module imports none (`registry.ts`
 * adds engines), and no highlighter (`core/highlight.ts` reads the grammar).
 *
 * Layout under `base` (what the flake's `packages.playgrounds` builds):
 *
 *   index.json                  version 2 (packages/build/site.ts, D68): the packages,
 *                               the frame documents' paths, the blobs' directory
 *   frame/<policy>/<hash>.html  the frame documents
 *   blobs/<sha256>.<ext>        each package's worker files
 *   <path>/manifest.json        each package, at the path the index names
 *
 * `index.json` and a manifest may be of a later version (`readable.ts`, D209). An index's paths stay
 * inside its directory. The
 * frame documents a page opens are the elements' own (`releaseFrames`, the default base's
 * index), never those of the index that lists a package (D68).
 */
import type { Catalogue } from "../data/messages.ts";
import {
  type DirectoryIndex,
  directoryIndex,
  formatIssues,
  type IndexPackage,
  type Manifest,
  PlaygroundError,
  readManifest,
} from "../protocol/index.ts";
import { freeze } from "../protocol/freeze.ts";
import { readKnown } from "../protocol/readable.ts";
import {
  askedOf,
  configure,
  defaultBase,
  directoryOf,
  fetchOf,
  frameSettings,
  pinOf,
  type SourceFetch,
  unpinnedDefault,
} from "./config.ts";
import { fetchBytes, fitsPin, jsonOf, sha256 } from "./fetched.ts";
import { type FrameSource, frameSource, type FrameVariant, type Release } from "./frames.ts";
import { type Grammar, type GrammarSource, loadGrammar } from "./grammar.ts";

export { configure, defaultBase };
export type { Grammar };

/** A package as the package index knows it: its manifest and what draws its code. */
export interface PackageEntry {
  manifest: Manifest;
  /**
   * The sha256 (hex) of `manifest.json`, which names the build a remote must hold (D93):
   * the index's, or the bytes' when the index pins none. Undefined outside a secure context.
   */
  build: string | undefined;
  /** The package's directory. */
  base: URL;
  /** The grammar's scope name: what the highlighter is asked to colour with. */
  grammar: string;
  /**
   * The grammar, fetched, checked against the manifest's hash and parsed, when something first
   * highlights (`core/highlight.ts`'s `highlighterOf`); the same promise for every call. A
   * foreign package has no grammar to fetch: an empty one (D109 row 9).
   */
  grammarSource: () => Promise<GrammarSource>;
  /** The `index.json` that lists the package (its blobs and messages), and its URL (D88). */
  index: DirectoryIndex;
  root: URL;
  /**
   * Whose package it is (D109 row 9, D115): `site` when its directory is the elements' default
   * base or one of `configure({ sources })`, `foreign` for any other base (an attribute named
   * it). A foreign package gets the default launcher in an engine of its own, built-in views, no
   * grammar run on the page, no renderer, no download, its Markdown as text, and never a remote.
   */
  provenance: "site" | "foreign";
}

/**
 * The packages of a built directory, by id or alias (`packageIndex(base)`, `pg.packages`): which
 * there are (`index()`, `find(name)`), each one's manifest and grammar (`language(name)`), its
 * renderers, and the translations of the interface that the directory holds (`messages(tag)`).
 */
export interface PackageIndex {
  /** Where the packages are, resolved against the page on first use. */
  readonly base: URL;
  /** The packages this base offers, and those of the other directories whose names are new. */
  index(): Promise<IndexPackage[]>;
  /** The package for an id or alias, or undefined; the first directory's wins. */
  find(name: string): Promise<IndexPackage | undefined>;
  /** A package's manifest and grammar, loaded once per page. */
  language(name: string): Promise<PackageEntry>;
  /** The package's own renderer for an item kind, or undefined if it declares none or may not run it. */
  renderer(language: PackageEntry, kind: string): Promise<Blob | undefined>;
  /** The renderer frame as the page opens it (D13, D88); `"wasm"`: the one for a renderer that compiles WebAssembly (D273). */
  rendererFrameSource(policy?: "wasm"): Promise<FrameSource>;
  /** The message catalogue for a language tag, if the directory has one (D81), checked. */
  messages(tag: string): Promise<Catalogue | undefined>;
}

/**
 * A file of a package, as its manifest lists it: fetched and checked (`fetched.ts`), and under a pin
 * refused without a hash. Every file that a page takes from a package's own directory by its
 * manifest goes through here or through a function that does the same (the grammar, the titles).
 */
export const packageFile = (
  { base, root }: Pick<PackageEntry, "base" | "root">,
  { path, hash }: { readonly path: string; readonly hash?: string | undefined },
): Promise<ArrayBuffer> => fetchBytes(new URL(path, base), { name: path, hash, ...askedOf(root) });

/**
 * Whether the page lets a site package's own renderers run: answered by the renderers switch
 * (`switches.ts`), which the registry hands in. A page that only draws static code has no
 * registry, hands out no renderer, and does not download the switch (D119).
 */
let rendererGate: (id: string) => Promise<boolean> = async () => false;
/** The frame that the switch gives for a renderer that compiles WebAssembly (D273). */
let wasmFrame: () => Promise<FrameVariant | undefined> = async () => undefined;

/** The registry's answers: may this package's renderer run (`switches.ts`'s `rendererAllowed`), and in which frame if it compiles WebAssembly. */
export function useRendererGate(
  gate: typeof rendererGate,
  frame: typeof wasmFrame = async () => undefined,
): void {
  rendererGate = gate;
  wasmFrame = frame;
}

/** What the page says of a directory of packages. */
export interface Directory {
  /** What its `index.json` must match (a Subresource Integrity value). */
  readonly pin: string | undefined;
  /** What gives its files (D251), if not the page's `fetch`. */
  readonly fetch?: SourceFetch | undefined;
  /** Whether the site named it (D115): its packages are `site`'s. */
  readonly site: boolean;
  /** Further directories of packages (D88): asked when this one lacks a name. */
  readonly more: readonly IndexReader[];
  /** Why nothing of it is read, if so (`unpinnedDefault`): every read fails with `integrity-required`. */
  readonly refused?: string | undefined;
}

/** What was read of a directory while the page said one thing of it. */
interface Read extends Directory {
  index: Promise<DirectoryIndex> | undefined;
  /** Entries by package id. */
  readonly entries: Map<string, Promise<PackageEntry>>;
  /** A name as given (an id or an alias) to the id it means, once found. */
  readonly ids: Map<string, string>;
  readonly renderers: Map<string, Promise<Blob>>;
  readonly catalogues: Map<string, Promise<Catalogue | undefined>>;
}

/** The check of a message catalogue: it holds the whole English one, for a page in another language (D130). */
const check = { load: () => import("./catalogue-check.ts") };

/**
 * A reader whose facts of its directory `directory` gives (`packageIndex()`). It is asked at each
 * use: `configure` may set a pin or list the directory after the reader was made (a playground
 * above the site's script). Not a constructor parameter: the constructor takes its
 * base alone, and `new IndexReader(base)` is a directory the site named.
 */
export let directed: (base: string | URL, directory: () => Directory) => IndexReader;

export class IndexReader implements PackageIndex {
  readonly #baseInput: string | URL;
  #base: URL | undefined;
  #directory: () => Directory;
  #kept: Read | undefined;

  constructor(base: string | URL) {
    this.#baseInput = base;
    this.#directory = () => ({ pin: pinOf(base), fetch: fetchOf(base), site: true, more: [] });
  }

  static {
    directed = (base, directory) => {
      const made = new IndexReader(base);
      made.#directory = directory;
      return made;
    };
  }

  /** What was read of the directory; nothing once the page says something else of it. */
  get #read(): Read {
    const said = this.#directory();
    const kept = this.#kept;
    if (
      kept?.pin === said.pin &&
      kept?.fetch === said.fetch &&
      kept?.site === said.site &&
      kept?.refused === said.refused &&
      kept.more.length === said.more.length &&
      kept.more.every((other, i) => other === said.more[i])
    )
      return kept;
    this.#kept = {
      ...said,
      index: undefined,
      entries: new Map(),
      ids: new Map(),
      renderers: new Map(),
      catalogues: new Map(),
    };
    return this.#kept;
  }

  /** What `ask` answers; asked again if the page said something else of the directory meanwhile. */
  async #settled<T>(ask: (read: Read) => Promise<T>): Promise<T> {
    const read = this.#read;
    const answer = await ask(read);
    return this.#read === read ? answer : this.#settled(ask);
  }

  /** The id a name (an id or an alias) means, if the index has it. */
  async resolve(name: string): Promise<string | undefined> {
    const known = this.#read.ids.get(name);
    if (known !== undefined) return known;
    return (await this.find(name))?.id;
  }

  /** The directory that has the name: this one, else the first of the others that does. */
  async #owner(name: string): Promise<IndexReader | undefined> {
    if (await this.#own(name)) return this;
    for (const other of this.#read.more) if (await other.#own(name)) return other;
    return undefined;
  }

  async #own(name: string): Promise<IndexPackage | undefined> {
    const index = (await this.layout()).packages;
    const entry = index.find((p) => p.id === name || p.aliases.includes(name));
    if (entry) this.#read.ids.set(name, entry.id);
    return entry;
  }

  /** Where the playgrounds are, resolved against the page on first use (none on a server). */
  get base(): URL {
    this.#base ??= new URL(this.#baseInput, globalThis.location?.href);
    return this.#base;
  }

  /**
   * The bytes of `index.json`; with a pin (a Subresource Integrity value) the browser refuses others. It
   * says of them what it says of no answer, so the page asks once more without the pin and compares
   * what comes with it: `integrity` for bytes it saw differ, `network` for the rest. Those bytes
   * are used for nothing else. What a source's own function gives (D251) no browser checks, so the page
   * does, and uses nothing that it could not check.
   */
  async #indexBytes(url: URL, { pin: integrity, fetch: get }: Directory): Promise<ArrayBuffer> {
    const name = url.pathname;
    if (integrity === undefined) return fetchBytes(url, { name, get });
    const differs = `${name} is not the file the site pinned: its bytes do not match ${integrity}`;
    if (get !== undefined) {
      const bytes = await fetchBytes(url, { name, get });
      const fits = await fitsPin(bytes, integrity);
      if (fits === true) return bytes;
      throw new PlaygroundError(
        "integrity",
        fits === false
          ? differs
          : `${name} cannot be checked against its pin: this page has no crypto.subtle (it is not a secure context: use https)`,
        { url: url.href },
      );
    }
    try {
      return await fetchBytes(url, { name, get: (at) => fetch(at, { integrity }) });
    } catch (cause) {
      // An answer that is an error said what it is.
      if ((cause as Error).cause === undefined) throw cause;
      const fits = await fitsPin(await fetchBytes(url, { name }), integrity);
      // The pinned file is there: the first request was lost on its way.
      if (fits === true) throw cause;
      if (fits === undefined)
        throw new PlaygroundError(
          "network",
          `${name} did not come under its pin, and whether another file came this page cannot tell: it has no crypto.subtle (it is not a secure context: use https)`,
          { url: url.href },
          { cause },
        );
      throw new PlaygroundError("integrity", differs, { url: url.href }, { cause });
    }
  }

  /**
   * `index.json` (the packages, the frame documents, the blobs' directory), fetched once with
   * its pin and validated; a failed fetch is tried again at the next use. The index pins each
   * manifest (`hash`, D88).
   */
  layout(): Promise<DirectoryIndex> {
    return this.#settled((read) => {
      const refused = read.refused;
      read.index ??= (
        refused === undefined
          ? this.#index(read)
          : Promise.reject(
              new PlaygroundError("integrity-required", refused, {
                url: new URL("index.json", this.base).href,
              }),
            )
      ).catch((error: unknown) => {
        read.index = undefined;
        throw error;
      });
      return read.index;
    });
  }

  async #index(read: Directory): Promise<DirectoryIndex> {
    const url = new URL("index.json", this.base);
    const json = await jsonOf(url, url.pathname, await this.#indexBytes(url, read));
    const result = readKnown(directoryIndex, json);
    if (!result.ok)
      throw new PlaygroundError("package-invalid", `${url.href}: ${formatIssues(result.issues)}`, {
        url: url.href,
      });
    // Frozen to its leaves, as a manifest is (D141): `layout()` and each entry hand it out, and
    // `#load` reads each package's `path` and `hash` from it.
    return freeze(result.value);
  }

  /**
   * The renderer frame as the page opens it (D13, D88): the elements' own, whatever directory this
   * is, served or inline. The one that allows WebAssembly is the renderers switch's to give: a page that
   * lets no package draw has none.
   */
  async rendererFrameSource(policy?: "wasm"): Promise<FrameSource> {
    if (policy === undefined) return frameSource("render", await releaseFrames());
    const variant = await wasmFrame();
    if (variant === undefined)
      throw new PlaygroundError(
        "sandbox-mismatch",
        "no package's own renderer draws on this page: configure({ sandbox: { renderers } }) says which may",
      );
    return frameSource("render", await releaseFrames(), variant);
  }

  /**
   * The renderer module for an item kind, from a language's package (its
   * manifest's `renderers`), or undefined if it declares none.
   */
  async renderer(language: PackageEntry, kind: string): Promise<Blob | undefined> {
    const entry = language.manifest.renderers?.find((r) => r.kind === kind);
    if (!entry) return undefined;
    // A package's own code runs in a document only if the site said so for it (D109 row 12), and
    // never for a foreign package (D115).
    if (language.provenance === "foreign" || !(await rendererGate(language.manifest.id)))
      return undefined;
    const url = new URL(entry.module, language.base);
    const { renderers } = this.#read;
    let module = renderers.get(url.href);
    if (!module) {
      module = packageFile(language, { path: entry.module, hash: entry.hash }).then(
        (bytes) => new Blob([bytes], { type: "text/javascript" }),
      );
      renderers.set(url.href, module);
      module.catch(() => renderers.delete(url.href));
    }
    return module;
  }

  /**
   * The message catalogue for a language tag, if `index.json` lists one (D81).
   * The file is `export default <JSON>;`: it is read as text, checked against the
   * listed hash and parsed, never run. A catalogue that is not sound is refused.
   */
  messages(tag: string): Promise<Catalogue | undefined> {
    const key = tag.toLowerCase();
    const { catalogues } = this.#read;
    let found = catalogues.get(key);
    if (!found) {
      found = this.#catalogue(key);
      catalogues.set(key, found);
      found.catch(() => catalogues.delete(key));
    }
    return found;
  }

  async #catalogue(key: string): Promise<Catalogue | undefined> {
    const listed = (await this.layout()).messages;
    const name = Object.keys(listed ?? {}).find((k) => k.toLowerCase() === key);
    const entry = name === undefined ? undefined : listed?.[name];
    if (entry === undefined) {
      for (const other of this.#read.more) {
        const found = await other.messages(key);
        if (found) return found;
      }
      return undefined;
    }
    const url = new URL(entry.path, new URL("index.json", this.base));
    const { pin, fetch: get } = this.#read;
    const bytes = await fetchBytes(url, {
      name: entry.path,
      hash: entry.hash,
      listedBy: "index",
      pinned: pin !== undefined,
      get,
    });
    const text = new TextDecoder().decode(bytes).trim();
    const match = /^export default ([\s\S]*?);?$/.exec(text);
    const catalogue = JSON.parse(match?.[1] ?? "null") as Catalogue;
    const problems = (await check.load()).checkCatalogue(catalogue);
    if (problems.length > 0)
      throw new PlaygroundError("package-invalid", `${entry.path}: ${problems.join("; ")}`, {
        url: url.href,
      });
    return catalogue;
  }

  /** The packages this base offers, and those of the other directories whose names are new. */
  async index(): Promise<IndexPackage[]> {
    const all = [...(await this.layout()).packages];
    for (const other of this.#read.more)
      for (const entry of await other.index()) {
        const names = [entry.id, ...entry.aliases];
        if (!all.some((p) => names.some((n) => n === p.id || p.aliases.includes(n))))
          all.push(entry);
      }
    return all;
  }

  /** The package for an id or alias (a code fence's label), or undefined; the first directory's wins. */
  async find(name: string): Promise<IndexPackage | undefined> {
    const owner = await this.#owner(name);
    const entry = owner ? await owner.#own(name) : undefined;
    if (entry && owner !== this) this.#read.ids.set(name, entry.id);
    return entry;
  }

  /**
   * A package's entry, loaded once per page under its id: manifest and
   * grammar. A `Registry` adds the engine.
   */
  language(name: string): Promise<PackageEntry> {
    return this.#settled((read) => this.#language(name, read));
  }

  async #language(name: string, read: Read): Promise<PackageEntry> {
    const id = await this.resolve(name);
    if (id === undefined) throw await this.#notFound(name);
    const owner = (await this.#owner(name)) ?? this;
    if (owner !== this) return owner.language(name);
    let entry = read.entries.get(id);
    if (!entry) {
      entry = this.#load(id, read);
      read.entries.set(id, entry);
      entry.catch(() => read.entries.delete(id));
    }
    return entry;
  }

  async #notFound(name: string): Promise<PlaygroundError> {
    const { href } = new URL("index.json", this.base);
    const all = (await this.index()).map((entry) => entry.id).join(", ");
    return new PlaygroundError(
      "package-not-found",
      `no playground package for "${name}": there are ${all || "none"} (${href})`,
      { url: href },
    );
  }

  /**
   * `manifest.json`, checked against the index's hash when it lists one, and its build: the
   * hash the index gives, else the sha256 of the bytes just read. Under a pin an
   * entry with no hash is refused, never loaded unchecked.
   */
  async #manifest(
    url: URL,
    hash: string | undefined,
    { pin, fetch: get }: Directory,
  ): Promise<{ json: unknown; build: string | undefined }> {
    const name = url.pathname;
    const pinned = pin !== undefined;
    const bytes = await fetchBytes(url, { name, hash, listedBy: "index", pinned, get });
    return {
      json: await jsonOf(url, name, bytes),
      build: hash ?? (await sha256(bytes)),
    };
  }

  async #load(id: string, read: Read): Promise<PackageEntry> {
    const { site, pin, fetch: get } = read;
    const index = await this.layout();
    const found = index.packages.find((p) => p.id === id);
    // A new pin or another list of sources since the name was found.
    if (found === undefined) throw await this.#notFound(id);
    const base = new URL(found.path.endsWith("/") ? found.path : `${found.path}/`, this.base);
    const manifestUrl = new URL("manifest.json", base);
    const loaded = await this.#manifest(manifestUrl, found.hash, read);
    const result = readManifest(loaded.json);
    if (!result.ok)
      throw new PlaygroundError("package-invalid", `${found.id}: ${formatIssues(result.issues)}`, {
        url: manifestUrl.href,
      });
    // Frozen to its leaves: the model, features and the engine's jobs are handed parts of it.
    const manifest = freeze(result.value);
    // A foreign package's grammar is never fetched: its code shows uncoloured (D109 row 9).
    const provenance = site ? "site" : "foreign";
    let source: Promise<GrammarSource> | undefined;
    const entry: PackageEntry = {
      manifest,
      build: loaded.build,
      base,
      grammar: manifest.grammar.scopeName,
      grammarSource: () => {
        // The page pinned the directory since this read: the grammar is the pinned read's, checked
        // as it says, never this read's (D51, D109 row 19).
        const now = this.#read;
        if (now !== read && now.pin !== undefined)
          return this.language(id).then((pinned) => pinned.grammarSource());
        source ??=
          provenance === "foreign"
            ? Promise.resolve({
                grammar: { name: manifest.id, scopeName: manifest.grammar.scopeName, patterns: [] },
              })
            : loadGrammar(manifest, base, { pinned: pin !== undefined, get }).catch(
                (error: unknown) => {
                  // The next ask fetches it anew (D247).
                  source = undefined;
                  throw error;
                },
              );
        return source;
      },
      index,
      root: new URL("index.json", this.base),
      provenance,
    };
    return entry;
  }
}

const indexes = new Map<string, IndexReader>();

/**
 * The elements' own frame documents (D68, D88): the index of the page's default base, which
 * is the built directory beside the elements, `configure({ base })` or the first of
 * `configure({ sources })`. A package's own index never names the frame its code runs in.
 */
export async function releaseFrames(): Promise<Release> {
  const own = indexReader(defaultBase());
  const root = new URL("index.json", own.base);
  try {
    return { index: await own.layout(), root };
  } catch (error) {
    if (!(error instanceof PlaygroundError)) throw error;
    throw new PlaygroundError(
      error.code,
      `the frame documents come from the elements' own directory, ${root.href} (configure({ base }) moves it): ${error.message}`,
      { url: root.href },
      { cause: error },
    );
  }
}

/**
 * The page's package index for `base` (default: `defaultBase()`): one per directory, shared. A
 * directory `configure({ sources })` lists (D88), compared as a resolved directory URL, never
 * by prefix, is the site's, and the first one's package index also asks the others. The elements' own
 * directory is the site's too (D115), unless the loader gave the elements and it is on another
 * origin with no pin: then nothing of it is read (`unpinnedDefault`, D109 row 19). Any other is
 * foreign. `pinOf` and `fetchOf` say what each is fetched with.
 */
export function packageIndex(base: string | URL = defaultBase()): PackageIndex {
  return indexReader(base);
}

/** The same with what only the kernel reads of it: the registry's, and each directory's `more`. */
export function indexReader(base: string | URL = defaultBase()): IndexReader {
  const key = directoryOf(base);
  let c = indexes.get(key);
  if (!c) {
    c = directed(base, () => {
      const listed = [
        ...new Set(frameSettings().sources.map((source) => directoryOf(source.base))),
      ];
      const others = listed.indexOf(key) === 0 ? listed.slice(1) : [];
      const refused = key === directoryOf(defaultBase()) ? unpinnedDefault() : undefined;
      return {
        pin: pinOf(key),
        fetch: fetchOf(key),
        site: refused === undefined && (listed.includes(key) || key === directoryOf(defaultBase())),
        more: others.map((directory) => indexReader(directory)),
        refused,
      };
    });
    indexes.set(key, c);
  }
  return c;
}
