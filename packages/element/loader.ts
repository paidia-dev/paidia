// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Loads the elements from a CDN with every file checked (docs/plan.md D88):
 *
 *   import { defineFrom } from "@paidia/core/loader";
 *   const { configure } = await defineFrom(
 *     "https://cdn.jsdelivr.net/npm/@paidia/core@1.0.0/cdn/element/",
 *     { integrity: "sha384-…" },   // of element/chunks.json
 *   );
 *
 * `chunks.json` holds the SHA-384 of every module and the files each imports. The
 * loader fetches it with that `integrity`, then loads the graph the way a browser
 * can check it: each module as `<script type="module" integrity crossorigin>`, leaves
 * first and each awaited, stopping at the first refusal, and only then `import()`,
 * which the module map answers without a second fetch. The editor and the other
 * lazy chunks are loaded the same way when they are first needed: the build wraps
 * their `import()` in a guard (`pinned.ts`) that this loader installs. No file runs whose
 * bytes differ from the table's, but for one case left open (docs/sandbox.md, residual risks):
 * a CDN that redirects only a module's script request (`Sec-Fetch-Dest: script`), not the
 * fetch, to a copy of the same bytes elsewhere makes that module's imports resolve beside the
 * copy, unchecked. A page that cannot accept it serves the files from its own origin.
 *
 * `chunks.json` may also list the frame documents, the theme sheets and the
 * message catalogues of the same release; `defineFrom` gives an inline frame its
 * document from that list (`frames: "inline"` or `"auto"`, `configure()`).
 *
 * The browser keeps one module per URL and answers a second request for it without
 * looking at `integrity`. So the checks hold only if nothing else loads a chunk's URL
 * first, and the loader closes the ways it can:
 *
 * - the guard refuses a lazy import of a URL no table lists, unless it is on the page's
 *   own origin; the checks sit on a global slot, one map for every copy of the loader;
 * - the directory is the URL `chunks.json` came from after redirects, and no module may be
 *   redirected from there: a module's imports resolve against the URL its response came
 *   from, so a redirect to a copy of the same bytes elsewhere would load its imports
 *   unchecked. Each module is fetched with its `integrity` before its script element, and
 *   one whose response was redirected is refused before anything of it runs. `define.js`
 *   must also report that it ran from that directory (`paidiaModuleUrl`, `pinned.ts`);
 * - a `<link rel="modulepreload">` of a listed chunk without the table's `integrity` stops
 *   the load. The loader writes no preload itself.
 *
 * Trusted Types (docs/plan.md D122): a page that enforces them lists the one policy this file
 * makes, `paidia-loader`, in its `trusted-types` (`paidia headers --trusted-types`). Its
 * `createScriptURL` passes only a URL that a loaded chunk table lists, which is the one string
 * this file assigns to a script element's `src`. One policy for every copy of the loader.
 *
 * This file imports no code from the framework (its one import is a type, erased by the build):
 * it is one small module under the permissive licence (MIT OR Apache-2.0, docs/plan.md D88), so
 * any page or tool may copy the built `loader.js`.
 */
import type { addStyleSheet, configure, setDefaultStyles } from "./define.ts";

/** What the table says of one module. */
export interface ChunkEntry {
  /** `sha384-<base64>` of the file. */
  hash: string;
  /** Files it imports statically, by name, in the directory. */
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

type Guard = (spec: string, importer: string) => Promise<void> | undefined;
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
  slot[GUARD] ??= (spec, importer) => {
    const url = new URL(spec, importer);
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

/**
 * A fetch whose result the browser checks against `integrity`. `stay`: a response that was
 * redirected is refused (a module, whose imports would resolve where it was redirected to).
 */
async function checked(url: string, integrity: string, stay = false): Promise<Response> {
  const response = await fetch(url, { integrity }).catch((cause: unknown) => {
    throw new ChunkError(`${url} was refused or could not be fetched: ${String(cause)}`);
  });
  if (!response.ok) throw new ChunkError(`${url}: HTTP ${response.status}`);
  if (stay && response.redirected)
    throw new ChunkError(
      `${url} was redirected to ${response.url}: a module loads from its table's directory, else its imports are in no table`,
    );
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
 * Loads `define.js` from `base` (the `element/` directory) as `table` describes
 * it, with every module checked, and gives the frame documents to `configure`.
 */
export async function defineWith(base: string | URL, table: ChunkTable): Promise<Loaded> {
  const root = new URL(base, globalThis.location?.href);
  if (!root.pathname.endsWith("/")) root.pathname += "/";
  const url = (file: string) => new URL(file, root).href;
  const loading = new Map<string, Promise<void>>();
  /** A module and, first, everything it imports. */
  const load = (file: string): Promise<void> => {
    try {
      preloaded(table, url);
      // Imports before importers (post-order); an import cycle's back edge waits for nothing.
      const seen = new Set<string>();
      const visit = (name: string): void => {
        if (seen.has(name) || loading.has(name)) return;
        seen.add(name);
        const entry = table.chunks[name];
        if (!entry) throw new ChunkError(`${name} is not in the chunk table`);
        for (const dependency of entry.imports) visit(dependency);
        const before = entry.imports.flatMap((d) => loading.get(d) ?? []);
        // Every module is fetched at once; each runs after its imports, if none was redirected.
        const unmoved = checked(url(name), entry.hash, true);
        loading.set(
          name,
          Promise.all([...before, unmoved]).then(() => script(url(name), entry.hash)),
        );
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
  // A second line behind the fetch: a server may answer a script's request otherwise than a fetch's.
  if (define.paidiaModuleUrl !== url("define.js"))
    throw new ChunkError(
      `define.js ran from ${define.paidiaModuleUrl ?? "an unknown URL"}, not ${url("define.js")}: a redirect moved it, so its lazy imports are in no table; load from the final directory`,
    );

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
  define.configure({ frameDocument });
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

/**
 * Fetches `chunks.json` from `base` with `integrity` and loads the elements as it
 * says (`defineWith`). `integrity` is required, as the release's text gives it for
 * `cdn/element/chunks.json` (docs/sites.md): one whole `sha384-<base64>`. A table nobody checked would pin nothing, and a browser checks
 * nothing for some other spellings (`SHA384-…`).
 */
export async function defineFrom(
  base: string | URL,
  options: { integrity: string },
): Promise<Loaded> {
  if (!/^sha384-[A-Za-z0-9+/]{64}$/.test(String(options?.integrity)))
    throw new TypeError(
      'defineFrom needs { integrity: "sha384-<base64>" } of chunks.json, as the release notes give it (docs/sites.md)',
    );
  const root = new URL(base, globalThis.location?.href);
  if (!root.pathname.endsWith("/")) root.pathname += "/";
  const response = await checked(new URL("chunks.json", root).href, options.integrity);
  // The directory the table came from after redirects: every module loads from there.
  return defineWith(new URL(".", response.url || root), (await response.json()) as ChunkTable);
}
