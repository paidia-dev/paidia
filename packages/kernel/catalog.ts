/**
 * The catalog of a built directory (docs/plan.md D5, D12, D69): its index,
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
 * `index.json` is validated (`directoryIndex`): its paths stay inside its directory. The
 * frame documents a page opens are the elements' own (`releaseFrames`, the default base's
 * index), never those of the index that lists a package (D68).
 */
import type { Catalogue } from "../data/messages.ts";
import {
  directoryIndex,
  formatIssues,
  type Manifest,
  manifestSchema,
  PlaygroundError,
  type Policy,
  validate,
} from "../protocol/index.ts";
import { configure, defaultBase, frameSettings } from "./config.ts";
import { type FrameSource, frameSource, type Release } from "./frames.ts";
import { type Grammar, type GrammarSource, loadGrammar } from "./grammar.ts";
import { checkHash, httpError, sha256 } from "./hash.ts";

export { configure, defaultBase, httpError };
export type { Grammar };

export interface IndexEntry {
  id: string;
  aliases: string[];
  /** The package's directory, relative to `base`. */
  path: string;
  /** The sha256 (hex) of its `manifest.json`, when the index pins it (D88). */
  hash?: string;
}

/** A package as the catalog knows it: its manifest and what draws its code. */
export interface CatalogEntry {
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
  index: Index;
  root: URL;
  /**
   * Whose package it is (D109 row 9, D115): `site` when its directory is the elements' default
   * base or one of `configure({ sources })`, `foreign` for any other base (an attribute named
   * it). A foreign package gets the default launcher in an engine of its own, built-in views, no
   * grammar run on the page, no renderer, no download, its Markdown as text, and never a remote.
   */
  provenance: "site" | "foreign";
}

/** The frame documents' paths, relative to `index.json`. */
export type Frames = Record<Policy | "render", string>;

export interface Index {
  packages: IndexEntry[];
  frames: Frames;
  /**
   * What the build recorded of the sandbox (D105): the `network` list, `renderers`, `autorun` and `markup` it was
   * given, and the worker frames it made for that list. Data only: the page compares it
   * with its own `configure({ sandbox })` and never adopts it.
   */
  sandbox?: {
    network?: string[];
    renderers?: "package" | readonly string[];
    autorun?: "off";
    markup?: "text";
    frames?: Partial<Record<Policy, string>>;
  };
  /** The stored files' directory, relative to `index.json`. */
  blobs?: string;
  /** The message catalogues by language tag (D81): a file relative to `index.json`, and its sha256. */
  messages?: Record<string, { path: string; hash: string }>;
}

/** What item views need of a catalog. */
export type CatalogView = Pick<
  Catalog,
  "language" | "renderer" | "rendererFrame" | "rendererFrameSource" | "messages"
>;

/**
 * Whether the page lets a site package's own renderers run: answered by the renderers switch
 * (`switches.ts`), which the registry hands in. A page that only draws static code has no
 * registry, hands out no renderer, and does not download the switch (D119).
 */
let rendererGate: (id: string) => Promise<boolean> = async () => false;

/** The registry's answer to "may this package's renderer run?" (`switches.ts`'s `rendererAllowed`). */
export function useRendererGate(gate: (id: string) => Promise<boolean>): void {
  rendererGate = gate;
}

export class Catalog {
  readonly #baseInput: string | URL;
  #base: URL | undefined;
  #index: Promise<Index> | undefined;
  /** Entries by package id. */
  readonly #entries = new Map<string, Promise<CatalogEntry>>();
  /** A name as given (an id or an alias) to the id it means, once found. */
  readonly #ids = new Map<string, string>();
  readonly #renderers = new Map<string, Promise<Blob>>();
  readonly #catalogues = new Map<string, Promise<Catalogue | undefined>>();

  readonly #integrity: string | undefined;
  /** Whether this directory is one the site named (D115): its packages are `site`'s. */
  readonly #site: boolean | (() => boolean);
  /** Further directories of packages (D88): asked when this one lacks a name. */
  readonly #more: readonly Catalog[];

  /**
   * `integrity` pins `index.json`: a listed source's own pin, given even when absent; left
   * out, it is `configure({ integrity })`.
   */
  constructor(
    base: string | URL,
    options: {
      integrity?: string | undefined;
      more?: readonly Catalog[];
      /** The site named this directory (default: yes; `catalog()` says no for a base nobody listed). */
      site?: boolean | (() => boolean);
    } = {},
  ) {
    this.#baseInput = base;
    this.#site = options.site ?? true;
    this.#integrity = "integrity" in options ? options.integrity : frameSettings().integrity;
    this.#more = options.more ?? [];
  }

  /** The id a name (an id or an alias) means, if the index has it. */
  async resolve(name: string): Promise<string | undefined> {
    const known = this.#ids.get(name);
    if (known !== undefined) return known;
    return (await this.find(name))?.id;
  }

  /** The directory that has the name: this one, else the first of the others that does. */
  async #owner(name: string): Promise<Catalog | undefined> {
    if (await this.#own(name)) return this;
    for (const other of this.#more) if (await other.#own(name)) return other;
    return undefined;
  }

  async #own(name: string): Promise<IndexEntry | undefined> {
    const index = (await this.layout()).packages;
    const entry = index.find((p) => p.id === name || p.aliases.includes(name));
    if (entry) this.#ids.set(name, entry.id);
    return entry;
  }

  /** The id a name was resolved to, if it was; an id is its own. */
  idOf(name: string): string {
    return this.#ids.get(name) ?? name;
  }

  /** Where the playgrounds are, resolved against the page on first use (none on a server). */
  get base(): URL {
    this.#base ??= new URL(this.#baseInput, globalThis.location?.href);
    return this.#base;
  }

  /** A JSON file; with `integrity` (a Subresource Integrity value) the browser refuses other bytes. */
  async #json(url: URL, integrity?: string): Promise<unknown> {
    const response = await fetch(url, integrity === undefined ? {} : { integrity }).catch(
      (cause: unknown) => {
        throw new PlaygroundError(
          "network",
          `${url.pathname}: ${cause instanceof Error ? cause.message : String(cause)}`,
          { url: url.href },
          { cause },
        );
      },
    );
    if (!response.ok) throw httpError(url, response.status);
    return response.json();
  }

  /**
   * `index.json` (the packages, the frame documents, the blobs' directory), fetched once and
   * validated; a failed fetch is tried again at the next use.
   */
  layout(): Promise<Index> {
    // `configure({ integrity })` pins `index.json`; the index pins each manifest (`hash`, D88).
    const url = new URL("index.json", this.base);
    this.#index ??= this.#json(url, this.#integrity)
      .then((json) => {
        const result = validate(directoryIndex, json);
        if (!result.ok)
          throw new PlaygroundError(
            "package-invalid",
            `${url.href}: ${formatIssues(result.issues)}`,
            { url: url.href },
          );
        return result.value as Index;
      })
      .catch((error: unknown) => {
        this.#index = undefined;
        throw error;
      });
    return this.#index;
  }

  /** The renderer frame document's URL (D13): the elements' own, whatever directory this is. */
  async rendererFrame(): Promise<string> {
    const { index, root } = await releaseFrames();
    return new URL(index.frames.render, root).href;
  }

  /** The renderer frame as the page opens it: the elements' own, served or inline (D88). */
  async rendererFrameSource(): Promise<FrameSource> {
    return frameSource("render", await releaseFrames());
  }

  /**
   * The renderer module for an item kind, from a language's package (its
   * manifest's `renderers`), or undefined if it declares none.
   */
  async renderer(language: CatalogEntry, kind: string): Promise<Blob | undefined> {
    const entry = language.manifest.renderers?.find((r) => r.kind === kind);
    if (!entry) return undefined;
    // A package's own code runs in a document only if the site said so for it (D109 row 12), and
    // never for a foreign package (D115).
    if (language.provenance === "foreign" || !(await rendererGate(language.manifest.id)))
      return undefined;
    const url = new URL(entry.module, language.base).href;
    let module = this.#renderers.get(url);
    if (!module) {
      module = fetch(url).then(async (r) => {
        if (!r.ok) throw httpError(new URL(url), r.status);
        const bytes = await r.arrayBuffer();
        await checkHash(bytes, entry.hash, entry.module);
        return new Blob([bytes], { type: "text/javascript" });
      });
      this.#renderers.set(url, module);
      module.catch(() => this.#renderers.delete(url));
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
    let found = this.#catalogues.get(key);
    if (!found) {
      found = this.#catalogue(key);
      this.#catalogues.set(key, found);
      found.catch(() => this.#catalogues.delete(key));
    }
    return found;
  }

  async #catalogue(key: string): Promise<Catalogue | undefined> {
    const listed = (await this.layout()).messages;
    const name = Object.keys(listed ?? {}).find((k) => k.toLowerCase() === key);
    const entry = name === undefined ? undefined : listed?.[name];
    if (entry === undefined) {
      for (const other of this.#more) {
        const found = await other.messages(key);
        if (found) return found;
      }
      return undefined;
    }
    const url = new URL(entry.path, new URL("index.json", this.base));
    const response = await fetch(url);
    if (!response.ok) throw httpError(url, response.status);
    const bytes = await response.arrayBuffer();
    await checkHash(bytes, entry.hash, entry.path);
    const text = new TextDecoder().decode(bytes).trim();
    const match = /^export default ([\s\S]*?);?$/.exec(text);
    const catalogue = JSON.parse(match?.[1] ?? "null") as Catalogue;
    // The check holds the whole English catalogue: a page in another language loads it (D130).
    const problems = (await import("./catalogue-check.ts")).checkCatalogue(catalogue);
    if (problems.length > 0)
      throw new PlaygroundError("package-invalid", `${entry.path}: ${problems.join("; ")}`, {
        url: url.href,
      });
    return catalogue;
  }

  /** The packages this base offers, and those of the other directories whose names are new. */
  async index(): Promise<IndexEntry[]> {
    const all = [...(await this.layout()).packages];
    for (const other of this.#more)
      for (const entry of await other.index()) {
        const names = [entry.id, ...entry.aliases];
        if (!all.some((p) => names.some((n) => n === p.id || p.aliases.includes(n))))
          all.push(entry);
      }
    return all;
  }

  /** The package for an id or alias (a code fence's label), or undefined; the first directory's wins. */
  async find(name: string): Promise<IndexEntry | undefined> {
    const owner = await this.#owner(name);
    const entry = owner ? await owner.#own(name) : undefined;
    if (entry && owner !== this) this.#ids.set(name, entry.id);
    return entry;
  }

  /**
   * A package's entry, loaded once per page under its id: manifest and
   * grammar. A `Registry` adds the engine.
   */
  async language(name: string): Promise<CatalogEntry> {
    const id = await this.resolve(name);
    if (id === undefined)
      throw new PlaygroundError("package-not-found", `no playground package for "${name}"`, {
        url: new URL("index.json", this.base).href,
      });
    const owner = (await this.#owner(name)) ?? this;
    if (owner !== this) return owner.language(name);
    let entry = this.#entries.get(id);
    if (!entry) {
      entry = this.#load(id);
      this.#entries.set(id, entry);
      entry.catch(() => this.#entries.delete(id));
    }
    return entry;
  }

  /**
   * `manifest.json`, checked against the index's hash when it lists one, and its build: the
   * hash the index gives, else the sha256 of the bytes just read.
   */
  async #manifest(
    url: URL,
    hash: string | undefined,
  ): Promise<{ json: unknown; build: string | undefined }> {
    const response = await fetch(url).catch((cause: unknown) => {
      throw new PlaygroundError(
        "network",
        `${url.pathname}: ${cause instanceof Error ? cause.message : String(cause)}`,
        { url: url.href },
        { cause },
      );
    });
    if (!response.ok) throw httpError(url, response.status);
    const bytes = await response.arrayBuffer();
    await checkHash(bytes, hash, "manifest.json");
    return {
      json: JSON.parse(new TextDecoder().decode(bytes)),
      build: hash ?? (await sha256(bytes)),
    };
  }

  async #load(id: string): Promise<CatalogEntry> {
    const index = await this.layout();
    const found = index.packages.find((p) => p.id === id) as IndexEntry;
    const base = new URL(found.path.endsWith("/") ? found.path : `${found.path}/`, this.base);
    const manifestUrl = new URL("manifest.json", base);
    const loaded = await this.#manifest(manifestUrl, found.hash);
    const result = validate(manifestSchema, loaded.json);
    if (!result.ok)
      throw new PlaygroundError("package-invalid", `${found.id}: ${formatIssues(result.issues)}`, {
        url: manifestUrl.href,
      });
    const manifest = result.value;
    // A foreign package's grammar is never fetched: its code shows uncoloured (D109 row 9).
    const provenance = (typeof this.#site === "function" ? this.#site() : this.#site)
      ? "site"
      : "foreign";
    let source: Promise<GrammarSource> | undefined;
    const entry: CatalogEntry = {
      manifest,
      build: loaded.build,
      base,
      grammar: manifest.grammar.scopeName,
      grammarSource: () =>
        (source ??=
          provenance === "foreign"
            ? Promise.resolve({
                grammar: { name: manifest.id, scopeName: manifest.grammar.scopeName, patterns: [] },
              })
            : loadGrammar(manifest, base)),
      index,
      root: new URL("index.json", this.base),
      provenance,
    };
    return entry;
  }
}

const catalogs = new Map<string, Catalog>();

/**
 * The elements' own frame documents (D68, D88): the index of the page's default base, which
 * is the built directory beside the elements, `configure({ base })` or the first of
 * `configure({ sources })`. A package's own index never names the frame its code runs in.
 */
export async function releaseFrames(): Promise<Release> {
  const own = catalog(defaultBase());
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

/** The directory `base` names, as the URL its `index.json` is resolved against. */
function directoryOf(base: string | URL): string {
  try {
    return new URL(".", new URL("index.json", new URL(base, globalThis.location?.href))).href;
  } catch {
    return String(base);
  }
}

/**
 * The page's catalog for `base` (default: `defaultBase()`): one per directory, shared. A
 * directory `configure({ sources })` lists (D88), compared as a resolved directory URL, never
 * by prefix, is fetched with that source's own pin; the first source's catalog also asks the
 * others. Any other directory has `configure({ integrity })`, the default base's pin.
 */
export function catalog(base: string | URL = defaultBase()): Catalog {
  const key = directoryOf(base);
  let c = catalogs.get(key);
  if (!c) {
    const [first, ...rest] = frameSettings().sources;
    const listed = [first, ...rest].find((s) => s !== undefined && directoryOf(s.base) === key);
    // The elements' own directory is the site's too (D115); any other is foreign.
    const site = () => key === directoryOf(defaultBase());
    c =
      listed === undefined
        ? new Catalog(base, { site })
        : new Catalog(base, {
            integrity: listed.integrity,
            ...(listed === first
              ? { more: rest.map((s) => new Catalog(s.base, { integrity: s.integrity })) }
              : {}),
          });
    catalogs.set(key, c);
  }
  return c;
}
