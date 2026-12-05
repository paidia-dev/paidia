// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Loads the elements from a CDN with every file checked (docs/plan.md D88):
 *
 *   import { defineFrom } from "paidia/loader";
 *   const { configure } = await defineFrom(
 *     "https://cdn.jsdelivr.net/npm/paidia@1.0.0/cdn/element/",
 *     { integrity: "sha384-…" },   // of element/chunks.json
 *   );
 *
 * `chunks.json` holds the SHA-384 of every module and the files each imports. The
 * loader fetches it with that `integrity`, then loads the graph the way a browser
 * can check it: each module as `<script type="module" integrity crossorigin>`, leaves
 * first and each awaited, stopping at the first refusal, and only then `import()`,
 * which the module map answers without a second fetch. The editor and the other
 * lazy chunks are loaded the same way when they are first needed: the build wraps
 * their `import()` in a guard (`chunks.ts`) that this loader installs. Nothing runs
 * from a file whose bytes differ from the table's.
 *
 * `chunks.json` may also list the frame documents, the theme sheets and the
 * message catalogues of the same release; `defineFrom` gives an inline frame its
 * document from that list (`frames: "inline"` or `"auto"`, `configure()`).
 *
 * This file imports nothing from the framework: it is one small module under the
 * permissive licence (MIT OR Apache-2.0, docs/plan.md D88), so any page or tool may
 * copy it.
 */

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

/** What `define.js` exports of use here: `configure()` (the page's settings, `docs/elements.md`). */
export interface DefineModule {
  configure(options: {
    base?: string | URL;
    messages?: Record<string, Record<string, string>>;
    frames?: string;
    frameDocument?: (kind: "wasm" | "eval" | "plain" | "render") => Promise<string>;
    integrity?: string;
  }): void;
  addStyleSheet(sheet: string | CSSStyleSheet): () => void;
  setDefaultStyles(on: boolean): void;
}

/** A file whose bytes did not match the table, or that could not be fetched. */
export class ChunkError extends Error {
  readonly code = "integrity";
}

/** The guard's symbol (`chunks.ts`' `GUARD`). */
const GUARD = Symbol.for("paidia.guard");

type Guard = (spec: string, importer: string) => Promise<void> | undefined;
type Slot = Record<symbol, Guard | undefined> & { [key: symbol]: unknown };

/** Pending checks for lazy chunks, by absolute URL, shared by every loaded base. */
const checks = new Map<string, () => Promise<void>>();

function installGuard(): void {
  const slot = globalThis as unknown as Slot;
  if (slot[GUARD]) return;
  slot[GUARD] = (spec, importer) => checks.get(new URL(spec, importer).href)?.();
}

/** Loads one module as a script element with `integrity`; rejects when the browser refuses it. */
function script(url: string, integrity: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const element = document.createElement("script");
    element.type = "module";
    element.crossOrigin = "anonymous";
    element.integrity = integrity;
    element.src = url;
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

/** A fetch whose result the browser checks against `integrity`. */
async function checked(url: string, integrity: string): Promise<Response> {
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
      // Imports before importers (post-order); an import cycle's back edge waits for nothing.
      const seen = new Set<string>();
      const visit = (name: string): void => {
        if (seen.has(name) || loading.has(name)) return;
        seen.add(name);
        const entry = table.chunks[name];
        if (!entry) throw new ChunkError(`${name} is not in the chunk table`);
        for (const dependency of entry.imports) visit(dependency);
        const before = entry.imports.flatMap((d) => loading.get(d) ?? []);
        loading.set(
          name,
          Promise.all(before).then(() => script(url(name), entry.hash)),
        );
      };
      visit(file);
      return loading.get(file) as Promise<void>;
    } catch (error) {
      return Promise.reject(error);
    }
  };
  installGuard();
  // A lazy chunk is checked when something first asks for it.
  for (const file of Object.keys(table.chunks)) checks.set(url(file), () => load(file));
  await load("define.js");
  const define = (await import(/* @vite-ignore */ url("define.js"))) as DefineModule;

  const documents = new Map<string, Promise<string>>();
  const assets = (
    group: Record<string, { path: string; hash: string }> | undefined,
    name: string,
  ) => {
    const asset = group?.[name];
    if (!asset) throw new ChunkError(`"${name}" is not in the table`);
    return { url: new URL(asset.path, root).href, hash: asset.hash };
  };
  define.configure({
    frameDocument: (kind) => {
      let text = documents.get(kind);
      if (!text) {
        const { url: where, hash } = assets(table.frames, kind);
        text = checked(where, hash).then((r) => r.text());
        documents.set(kind, text);
        text.catch(() => documents.delete(kind));
      }
      return text;
    },
  });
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
 * says (`defineWith`). `integrity` is required: a table nobody checked would pin nothing.
 */
export async function defineFrom(
  base: string | URL,
  options: { integrity: string },
): Promise<Loaded> {
  if (!options?.integrity) throw new TypeError("defineFrom needs { integrity } for chunks.json");
  const root = new URL(base, globalThis.location?.href);
  if (!root.pathname.endsWith("/")) root.pathname += "/";
  const response = await checked(new URL("chunks.json", root).href, options.integrity);
  return defineWith(root, (await response.json()) as ChunkTable);
}
