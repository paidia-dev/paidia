// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The loader's implementation (`loader.ts`, docs/plan.md D88, D151), with the import map's
 * resolver as a parameter, for the unit tests. No export of the package names this module: a page
 * calls `defineWith` and `defineFrom` of `loader.ts`, which resolve through the page's import map.
 */
import type { addStyleSheet, configure, setDefaultStyles } from "./define.ts";

/** What the table says of one module. */
export interface ChunkEntry {
  /** `sha384-<base64>` of the file. */
  hash: string;
  /** Files it imports statically, as the table names them. */
  imports: string[];
}

/** A file the page fetches as data or as a style, besides the modules. */
export interface Asset {
  /** Relative to the table's directory. */
  path: string;
  hash: string;
}

/** `chunks.json`. */
export interface ChunkTable {
  /**
   * The specifier by which the modules import each other (`@paidia/core/cdn/mapped/`), which the
   * page's import map resolves to the table's directory. `cdn/element/`'s table has none: its
   * modules import each other relative to their own address, and the loader refuses it.
   */
  prefix?: string;
  /** The modules by their path from the table's directory. */
  chunks: Record<string, ChunkEntry>;
  /** The frame documents by kind (`wasm`, `eval`, `plain`, `render`), for an inline frame. */
  frames?: Record<string, Asset>;
  /** The theme presets' sheets by name. */
  styles?: Record<string, Asset>;
  /** The message catalogues by language tag, each `export default <JSON>;`. */
  locales?: Record<string, Asset>;
}

/**
 * What `define.js` exports of use here: the page's settings (`configure()`, `docs/elements.md`)
 * and its sheets, each as the function is (`define.ts`), so the loader's copy cannot drift.
 */
export interface DefineModule {
  configure: typeof configure;
  addStyleSheet: typeof addStyleSheet;
  setDefaultStyles: typeof setDefaultStyles;
  /** `import.meta.url` of `define.js`, added by the build (`pinned.ts`). */
  paidiaModuleUrl?: string;
}

/** A file whose bytes did not match the table, or that could not be fetched. */
export class ChunkError extends Error {
  readonly code = "integrity";
}

/**
 * The guard's symbol (`chunks.ts`' `GUARD`), the checks' (one map for every loader copy), and
 * the frame-document sources' (one per `define.js` and frames table, for every loader copy).
 */
const GUARD = Symbol.for("paidia.guard");
const CHECKS = Symbol.for("paidia.checks");
const DOCUMENTS = Symbol.for("paidia.frameDocuments");
const SCRIPT_URLS = Symbol.for("paidia.scriptUrlPolicy");

/** Asked with the URL a lazy import resolves to, before the `import()`. */
type Guard = (url: string) => Promise<void> | undefined;
type FrameDocument = (kind: "wasm" | "eval" | "plain" | "render") => Promise<string>;
type Slot = {
  [GUARD]?: Guard;
  [CHECKS]?: Map<string, () => Promise<void>>;
  [DOCUMENTS]?: Map<string, FrameDocument>;
  [SCRIPT_URLS]?: { createScriptURL(url: string): string };
  trustedTypes?: {
    createPolicy(
      name: string,
      rules: { createScriptURL(url: string): string },
    ): { createScriptURL(url: string): string };
  };
};

/** The checks for lazy chunks, by absolute URL, of every table any loader copy loaded. */
function checks(): Map<string, () => Promise<void>> {
  const slot = globalThis as Slot;
  slot[CHECKS] ??= new Map();
  return slot[CHECKS];
}

/**
 * `url` as the type a script element's `src` takes: a `TrustedScriptURL` of the `paidia-loader`
 * policy where the browser has Trusted Types, else the text. Only a URL some table lists passes.
 * Where the page's `trusted-types` refuses the policy, the error says what the directive must
 * list, for the site's developer (D122, D143).
 */
function scriptUrl(url: string): string {
  const slot = globalThis as Slot;
  const types = slot.trustedTypes;
  if (types === undefined) return url;
  try {
    slot[SCRIPT_URLS] ??= types.createPolicy("paidia-loader", {
      createScriptURL: (input) => {
        if (checks().has(input)) return input;
        throw new TypeError("not in a chunk table");
      },
    });
  } catch (cause) {
    const why = cause instanceof Error ? cause.message : String(cause);
    throw new Error(
      `Trusted Types refused the policy "paidia-loader" (${why}): the page's \`trusted-types\` directive must list \`paidia-loader\` (\`paidia headers --trusted-types\` prints it)`,
      { cause },
    );
  }
  return slot[SCRIPT_URLS].createScriptURL(url);
}

function installGuard(): void {
  const slot = globalThis as Slot;
  slot[GUARD] ??= (resolved) => {
    const url = new URL(resolved);
    const check = checks().get(url.href);
    if (check) return check();
    if (url.origin === globalThis.location?.origin) return undefined;
    return Promise.reject(
      new ChunkError(
        `${url.href} is in no chunk table: a lazy import from another origin is refused`,
      ),
    );
  };
}

/** How the page's import map resolves a specifier, as for a module of this page. */
export type Resolve = (specifier: string) => string;

/** The texts of the page's inline import maps. */
const importMaps = (): string[] =>
  [...document.querySelectorAll<HTMLScriptElement>('script[type="importmap"]')].map(
    (map) => map.textContent ?? "",
  );

/**
 * Why the page's import maps do not put the modules of `table` in `root`, or `undefined` when
 * they do: the prefix and every file of the table resolve into `root`, and no inline map gives a
 * scope to a key that a module's specifier would match (a scope applies by the importer's
 * address, which a redirect moves).
 */
function mapRefusal(
  table: ChunkTable,
  root: string,
  resolve: Resolve,
  maps: readonly string[],
): string | undefined {
  const { prefix } = table;
  if (typeof prefix !== "string" || prefix === "")
    return "the chunk table has no prefix: it is the one of cdn/element/, whose modules import each other relative to their own address; load cdn/mapped/";
  const at = (specifier: string): string | undefined => {
    try {
      return resolve(specifier);
    } catch {
      return undefined;
    }
  };
  const found = at(prefix);
  if (found === undefined) {
    // The import map's key is the package's name (`@scope/name/`), its value the package's root.
    const key = /^(@[^/]+\/)?[^/]+\//.exec(prefix)?.[0] ?? prefix;
    const rest = prefix.slice(key.length);
    const packageRoot = root.endsWith(`/${rest}`) ? root.slice(0, root.length - rest.length) : root;
    const line = JSON.stringify({ imports: { [key]: packageRoot } });
    return `no import map resolves ${prefix}: add <script type="importmap">${line}</script> to the page's <head>, before its first module script (\`paidia headers --importmap\` prints it with its hash for the page's script-src)`;
  }
  if (found !== root)
    return `the page's import map resolves ${prefix} to ${found}, not ${root}, where the chunk table is`;
  for (const file of Object.keys(table.chunks)) {
    const url = new URL(file, root).href;
    const got = at(prefix + file);
    if (got !== url)
      return `the page's import map resolves ${prefix}${file} to ${got ?? "nothing"}, not ${url}`;
  }
  const matters = (key: string) =>
    key.startsWith(prefix) || (key.endsWith("/") && prefix.startsWith(key));
  for (const text of maps) {
    let map: unknown;
    try {
      map = JSON.parse(text);
    } catch {
      continue; // The browser ignores a map that does not parse.
    }
    const scopes = (map as { scopes?: unknown } | null)?.scopes;
    if (typeof scopes !== "object" || scopes === null) continue;
    for (const [scope, entries] of Object.entries(scopes))
      for (const key of Object.keys(typeof entries === "object" && entries !== null ? entries : {}))
        if (matters(key))
          return `an import map gives ${key} a scope (${scope}): a module's imports would resolve by where its response came from; map ${prefix} in "imports" alone`;
  }
  return undefined;
}

/** Refuses a `<link rel="modulepreload">` of a listed chunk that lacks the table's `integrity`. */
function preloaded(table: ChunkTable, url: (file: string) => string): void {
  const listed = new Map(Object.entries(table.chunks).map(([file, e]) => [url(file), e.hash]));
  for (const link of document.querySelectorAll<HTMLLinkElement>('link[rel~="modulepreload" i]')) {
    const hash = listed.get(link.href);
    if (hash !== undefined && link.integrity !== hash)
      throw new ChunkError(
        `${link.href} is preloaded without its integrity: the browser would answer the checked load with it unchecked`,
      );
  }
}

/** Loads one module as a script element with `integrity`; rejects when the browser refuses it. */
function script(url: string, integrity: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const element = document.createElement("script");
    element.type = "module";
    element.crossOrigin = "anonymous";
    element.integrity = integrity;
    element.src = scriptUrl(url);
    element.onload = () => {
      element.remove();
      resolve();
    };
    element.onerror = () => {
      element.remove();
      reject(
        new ChunkError(
          `${url} was refused: its bytes differ from the table's, or it could not be fetched`,
        ),
      );
    };
    document.head.append(element);
  });
}

/** A fetch whose result the browser checks against `integrity`: the table and the data files. */
export async function checked(url: string, integrity: string): Promise<Response> {
  const response = await fetch(url, { integrity }).catch((cause: unknown) => {
    throw new ChunkError(`${url} was refused or could not be fetched: ${String(cause)}`);
  });
  if (!response.ok) throw new ChunkError(`${url}: HTTP ${response.status}`);
  return response;
}

/** The catalogue a `locales/<tag>.js` file holds (`export default <JSON>;`), read as text, never run. */
export function catalogueOf(text: string): Record<string, string> {
  const match = /^export default ([\s\S]*?);?\s*$/.exec(text.trim());
  return JSON.parse(match?.[1] ?? "null") as Record<string, string>;
}

/** What a page that loaded the elements this way can also ask for. */
export interface Loaded extends DefineModule {
  /** Adds `<link rel="stylesheet" integrity>` for a theme sheet the table lists (`nord`, …). */
  theme(name: string): Promise<void>;
  /** Registers the message catalogue of a language tag the table lists. */
  language(tag: string): Promise<void>;
  /** Loads another entry of the directory (`index.js`: the classes and `upgrade()`), checked, and imports it. */
  entry<T = unknown>(file: string): Promise<T>;
}

/**
 * Loads `define.js` from `base` (the `mapped/` directory) as `table` describes it, with every module
 * checked, and gives the frame documents to `configure`. `resolve` is how the page's import map
 * resolves a specifier: `import.meta.resolve` on a page, another function in a test.
 */
export async function loadWith(
  base: string | URL,
  table: ChunkTable,
  resolve: Resolve,
): Promise<Loaded> {
  const root = new URL(base, globalThis.location?.href);
  if (!root.pathname.endsWith("/")) root.pathname += "/";
  const refusal = mapRefusal(table, root.href, resolve, importMaps());
  if (refusal !== undefined) throw new ChunkError(refusal);
  const url = (file: string) => new URL(file, root).href;
  const loading = new Map<string, Promise<void>>();
  /** A module and, first, everything it imports. */
  const load = (file: string): Promise<void> => {
    try {
      preloaded(table, url);
      // Imports before importers (post-order). An import cycle is refused: its back edge would
      // let a module fetch its importer by name, without the hash, before the importer's script.
      const seen = new Set<string>();
      const path: string[] = [];
      const visit = (name: string): void => {
        if (path.includes(name))
          throw new ChunkError(`an import cycle: ${[...path, name].join(" -> ")}`);
        if (seen.has(name) || loading.has(name)) return;
        seen.add(name);
        const entry = Object.hasOwn(table.chunks, name) ? table.chunks[name] : undefined;
        if (!entry) throw new ChunkError(`${name} is not in the chunk table`);
        path.push(name);
        for (const dependency of entry.imports) visit(dependency);
        path.pop();
        const before = entry.imports.flatMap((d) => loading.get(d) ?? []);
        // A module's script only once its imports have loaded: a refused import leaves no entry in
        // the module map, and an importer's bare import would ask for it again without the hash.
        const made = Promise.all(before)
          .then(() => script(url(name), entry.hash))
          .catch((error: unknown) => {
            // The next ask loads it anew, with its hash (D247). Those that import it reject here too, so
            // none of them stays as loaded while an import of its is not.
            if (loading.get(name) === made) loading.delete(name);
            throw error;
          });
        loading.set(name, made);
      };
      visit(file);
      return loading.get(file) as Promise<void>;
    } catch (error) {
      return Promise.reject(error);
    }
  };
  installGuard();
  // A lazy chunk is checked when something first asks for it; the first table to list a URL keeps it.
  const shared = checks();
  for (const file of Object.keys(table.chunks))
    if (!shared.has(url(file))) shared.set(url(file), () => load(file));
  await load("define.js");
  const define = (await import(/* @vite-ignore */ url("define.js"))) as DefineModule;

  const assets = (
    group: Record<string, { path: string; hash: string }> | undefined,
    name: string,
  ) => {
    // The table's own key: an asset on `Object.prototype` is not in it.
    const asset = group && Object.hasOwn(group, name) ? group[name] : undefined;
    if (!asset) throw new ChunkError(`"${name}" is not in the table`);
    return { url: new URL(asset.path, root).href, hash: asset.hash };
  };
  // One function per `define.js` and frames table: a second load of the same files sets the
  // value in force again, which `configure` takes as no change once frozen (D111).
  const slot = globalThis as Slot;
  slot[DOCUMENTS] ??= new Map();
  const key = `${url("define.js")} ${JSON.stringify(table.frames ?? {})}`;
  let frameDocument = slot[DOCUMENTS].get(key);
  if (!frameDocument) {
    const documents = new Map<string, Promise<string>>();
    frameDocument = (kind) => {
      let text = documents.get(kind);
      if (!text) {
        const { url: where, hash } = assets(table.frames, kind);
        text = checked(where, hash).then((r) => r.text());
        documents.set(kind, text);
        text.catch(() => documents.delete(kind));
      }
      return text;
    };
    slot[DOCUMENTS].set(key, frameDocument);
  }
  // The kernel in loader mode first (the checked frame documents, the default base unpinned:
  // D109 row 19), so a refusal below leaves it there. The module that ran is the table's bytes,
  // checked; a redirect moved only the address it reports.
  define.configure({ frameDocument });
  if (define.paidiaModuleUrl !== url("define.js"))
    throw new ChunkError(
      `define.js ran from ${define.paidiaModuleUrl ?? "an unknown URL"}, not ${url("define.js")}: a redirect moved it`,
    );
  return Object.assign({}, define, {
    async theme(name: string) {
      const { url: href, hash } = assets(table.styles, name);
      await new Promise<void>((resolve, reject) => {
        const link = document.createElement("link");
        link.rel = "stylesheet";
        link.crossOrigin = "anonymous";
        link.integrity = hash;
        link.href = href;
        link.onload = () => resolve();
        link.onerror = () => reject(new ChunkError(`${href} was refused or could not be fetched`));
        document.head.append(link);
      });
    },
    async entry(file: string) {
      await load(file);
      return import(/* @vite-ignore */ url(file));
    },
    async language(tag: string) {
      const { url: where, hash } = assets(table.locales, tag);
      const text = await (await checked(where, hash)).text();
      define.configure({ messages: { [tag]: catalogueOf(text) } });
    },
  });
}
