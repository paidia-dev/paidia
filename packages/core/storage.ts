/**
 * Storing and sharing programs (docs/plan.md D16). The interface is open: a
 * site may pass any object that implements it, so programs can live on the
 * site's own backend, with its own accounts and permissions; keys and `meta`
 * are the backend's. Three adapters come with the core:
 *
 *   browserStorage()       IndexedDB on the page's origin (never the frame's)
 *   webStorage(options)    localStorage (or any Web Storage), in a site's own keys and format
 *   httpStorage(url)       a small JSON API any backend can implement
 *
 * Each says which version of an entry it gives, and saves only over the version that the caller names (D246):
 * two tabs do not write over each other.
 *
 * A program loaded from a link or from another user is untrusted input: it
 * fills the editor and runs only when the reader presses Run (D5, D105).
 */

import { documentHash } from "../data/prefix.ts";
import type { Provenance } from "../kernel/index.ts";
import type { ParamValue } from "../protocol/index.ts";

export type { Provenance };

/**
 * What a stored entry keeps beside its code: the reader's `input`, the `example`, `meta` and `provenance`, read by
 * own key: a key another script put on `Object.prototype` is no mark of the entry, and copied it
 * would become one (D115). The `input` feature cleans the input, as it does a site's adapter's.
 */
function marksOf(entry: Omit<Program, "language" | "files">): Omit<Program, "language" | "files"> {
  const input = Object.hasOwn(entry, "input") ? entry.input : undefined;
  const example = exampleOf(entry);
  const meta = Object.hasOwn(entry, "meta") ? entry.meta : undefined;
  const provenance = Object.hasOwn(entry, "provenance") ? entry.provenance : undefined;
  return {
    ...(input === undefined ? {} : { input }),
    ...(example === undefined ? {} : { example }),
    ...(meta ? { meta } : {}),
    ...(provenance === "reader" || provenance === "foreign" ? { provenance } : {}),
  };
}

/**
 * The reader's input kept beside the code (D91), by output id: its `stdin`, the options chosen and the
 * parameters set (D255). Never `argv`: a stored or shared program cannot pass arguments of its own.
 */
export type ProgramInput = Record<
  string,
  { stdin?: string; options?: Record<string, string>; params?: Record<string, ParamValue> }
>;

export interface Program {
  /** A package id. */
  language: string;
  files: { name: string; text: string }[];
  /** The reader's input (D91), as the `input` feature keeps it; read only by that feature, which cleans it. */
  input?: unknown;
  /**
   * The example of the package that the code belongs to (D263), by its name in the manifest, where it has more than its
   * code: the playground gets the rest from the package. A program never holds files, hidden parts or tests itself.
   */
  example?: string | undefined;
  /** The backend's own: title, author, visibility…; passed through untouched. */
  meta?: Record<string, unknown>;
  /**
   * Whose program a load returns (D105, D115): `"reader"` for the reader's own, `"foreign"` for
   * another user's. An entry that says neither is foreign, from any backend: the framework cannot
   * tell whose entry it read. The `storage` feature saves `"foreign"` with foreign text the reader
   * edited, and a backend gives it back as saved; to the built-in `local`, `session` and
   * `indexeddb` backends, which hold this reader's entries alone, it saves `"reader"` otherwise.
   */
  provenance?: "reader" | "foreign";
}

/** The example that a program from elsewhere names: a key of its own, no longer than a manifest's name may be. */
export function exampleOf(program: Pick<Program, "example">): string | undefined {
  const example: unknown = Object.hasOwn(program, "example") ? program.example : undefined;
  return typeof example === "string" && example.length <= 100 ? example : undefined;
}

export interface StorageEntry {
  key: string;
  /** ISO 8601. */
  updated: string;
  /** For optimistic concurrency: the version last read (an ETag). */
  version?: string;
  meta?: Record<string, unknown>;
}

export interface ProgramStorage {
  list(query?: {
    prefix?: string;
    cursor?: string;
  }): Promise<{ entries: StorageEntry[]; cursor?: string }>;
  load(key: string): Promise<(Program & { version?: string }) | undefined>;
  /**
   * Saves under `key`, or under a new key the backend chooses when `key` is undefined. `expected`: the version
   * that the caller read or saved last, or `null` where it found no entry. If the entry is another by now, it
   * stays, and this rejects with a `Conflict`. Without `expected` it is written over. The entry returned names
   * the new version.
   */
  save(key: string | undefined, program: Program, expected?: string | null): Promise<StorageEntry>;
  delete(key: string): Promise<void>;
  /** A link another reader can open, if the backend shares. */
  share?(key: string): Promise<URL>;
}

/**
 * What `save` rejects with where the entry is not the version that the caller expected: the store keeps it, and the
 * reader is asked. Any error whose `name` is `Conflict` counts.
 */
export class Conflict extends Error {
  // A site's store may come with a copy of this module of its own.
  override readonly name = "Conflict";
}

/** What a page that is being left had still to save, for `browserStorage`. */
interface Late {
  program: Program;
  expected?: string | null;
  /** The versions of the saves before it that were not done: the database may have taken the last of them. */
  after?: readonly string[];
  /** The version it is to be: the database may have taken it all the same. */
  version: string;
}

/**
 * The saves of one database that a page may leave behind. A browser drops what a page asks of IndexedDB as it is
 * left, while `localStorage` takes it at once. So the saves that are not done by then go there, and the next
 * `load` or `save` of the key, in whichever page, hands them to the database first.
 */
function lateSaves(name: string) {
  const prefix = `paidia:leaving:${name}:`;
  const waiting = new Map<string, Late>();
  /** The versions of this page's saves that are not done. */
  const mine = new Set<string>();
  let leaving = false;
  /** The browser's store, where there is one. One that is full or refused keeps nothing. */
  const local = <T>(use: (store: Storage) => T): T | undefined => {
    try {
      return use(globalThis.localStorage);
    } catch {
      return undefined;
    }
  };
  const all = (key: string): Late[] => {
    const left = local((store) => JSON.parse(store.getItem(prefix + key) ?? "[]") as unknown);
    return Array.isArray(left) ? left.filter((late: Late | null) => late?.program) : [];
  };
  const keep = (key: string, lates: Late[]) =>
    local((store) =>
      lates.length > 0
        ? store.setItem(prefix + key, JSON.stringify(lates))
        : store.removeItem(prefix + key),
    );
  /** What other pages left behind under `key`. */
  const others = (key: string) => all(key).filter(({ version }) => !mine.has(version));
  const put = (key: string, late: Late) => keep(key, [...others(key), late]);
  const drop = (key: string, version: string) => {
    const left = all(key);
    const rest = left.filter((late) => late.version !== version);
    if (rest.length < left.length) keep(key, rest);
  };
  // Before the page's own listeners, which may save something now.
  globalThis.addEventListener?.(
    "pagehide",
    () => {
      leaving = true;
      for (const [key, late] of waiting) put(key, late);
    },
    { capture: true },
  );
  globalThis.addEventListener?.("pageshow", () => {
    leaving = false;
  });
  return {
    /** The page is being left, or was. */
    leaving: () => leaving,
    /** Does `save`, and keeps `late` for the next page if this one is left before it is done. */
    async during<T>(key: string, late: Late, save: () => Promise<T>): Promise<T> {
      waiting.set(key, late);
      mine.add(late.version);
      if (leaving) put(key, late);
      try {
        return await save();
      } finally {
        if (waiting.get(key) === late) waiting.delete(key);
        mine.delete(late.version);
        drop(key, late.version);
      }
    },
    others,
    drop,
    forget: (key: string) => keep(key, []),
  };
}

/** One database, for every playground of the page: its connection, opened at the first call, and the late saves. */
function database(name: string) {
  let opened: Promise<IDBDatabase> | undefined;
  const open = (): Promise<IDBDatabase> => {
    opened ??= new Promise<IDBDatabase>((resolve, reject) => {
      const shut = () => {
        opened = undefined;
      };
      const request = indexedDB.open(name, 1);
      request.onupgradeneeded = () => request.result.createObjectStore("programs");
      request.onsuccess = () => {
        const db = request.result;
        // Somebody deletes the database, or the browser closed it: the next call opens it again.
        db.onversionchange = () => {
          db.close();
          shut();
        };
        db.onclose = shut;
        resolve(db);
      };
      request.onerror = () => reject(request.error);
    }).catch((error: unknown) => {
      opened = undefined;
      throw error;
    });
    return opened;
  };
  return { open, late: lateSaves(name) };
}
const databases = new Map<string, ReturnType<typeof database>>();

/**
 * IndexedDB on the page's origin: per reader, per browser. The database stays open from the first call on. What
 * the page saves while it is being left waits in `localStorage` until the entry is loaded or saved next.
 */
export function browserStorage(name = "paidia"): ProgramStorage {
  const base = databases.get(name) ?? database(name);
  databases.set(name, base);
  const { open, late } = base;
  const run = async <T>(
    mode: IDBTransactionMode,
    f: (s: IDBObjectStore) => IDBRequest<T>,
  ): Promise<T> => {
    const db = await open();
    return new Promise<T>((resolve, reject) => {
      const request = f(db.transaction("programs", mode).objectStore("programs"));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  };
  type Stored = Program & { updated: string; version: string };
  /** The versions of this store's saves that are not done, by key (`Late.after`). */
  const sending = new Map<string, Set<string>>();
  /**
   * Puts `program` in the database, over the version `expected` or its own, and over one of `after` if the page is
   * `gone`: nobody is there to save again. A page that stays is refused, since two of its playgrounds may have one key.
   */
  const write = async (
    key: string,
    { program, expected, after = [], version }: Late,
    gone: () => boolean,
  ): Promise<StorageEntry> => {
    const updated = new Date().toISOString();
    const stored = { ...program, key, updated, version };
    const db = await open();
    // Check and write in one transaction: another tab cannot save in between.
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("programs", "readwrite");
      const store = tx.objectStore("programs");
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error("the save was aborted"));
      if (expected === undefined) {
        store.put(stored, key);
        return;
      }
      const current = store.get(key) as IDBRequest<Stored | undefined>;
      current.onsuccess = () => {
        const ours: (string | null | undefined)[] = [expected, version, ...(gone() ? after : [])];
        if (current.result && !ours.includes(current.result.version)) {
          reject(new Conflict(`${key} changed since it was loaded`));
          tx.abort();
        } else store.put(stored, key);
      };
    });
    return { key, updated, version };
  };
  /** Hands the database what pages that are gone left behind under `key`: whoever asks next meets it there. */
  const takeOver = async (key: string): Promise<void> => {
    for (const left of late.others(key)) {
      try {
        await write(key, left, () => true);
      } catch (error) {
        if (!(error instanceof Conflict)) throw error;
        // Somebody saved since: their program stays.
        console.warn(`paidia: the last edit of ${key} was not kept: ${error.message}`);
      }
      late.drop(key, left.version);
    }
  };
  return {
    list: async (query) => {
      const all = await run(
        "readonly",
        (s) => s.getAll() as IDBRequest<(Stored & { key: string })[]>,
      );
      return {
        entries: all
          .filter((p) => !query?.prefix || p.key.startsWith(query.prefix))
          .map((p) => ({
            key: p.key,
            updated: p.updated,
            version: p.version,
            ...(p.meta ? { meta: p.meta } : {}),
          })),
      };
    },
    load: async (key) => {
      await takeOver(key);
      const p = await run("readonly", (s) => s.get(key) as IDBRequest<Stored | undefined>);
      return (
        p && {
          language: p.language,
          files: p.files,
          version: p.version,
          ...marksOf(p),
        }
      );
    },
    save: async (key = crypto.randomUUID(), program, expected) => {
      const version = crypto.randomUUID();
      const under = sending.get(key) ?? new Set();
      sending.set(key, under);
      const after = [...under];
      const mine = { program, version, after, ...(expected === undefined ? {} : { expected }) };
      under.add(version);
      try {
        return await late.during(key, mine, async () => {
          await takeOver(key);
          return write(key, mine, late.leaving);
        });
      } finally {
        under.delete(version);
        if (under.size === 0) sending.delete(key);
      }
    },
    delete: async (key) => {
      late.forget(key);
      await run("readwrite", (s) => s.delete(key));
    },
  };
}

/** What `webStorage` needs of a Web Storage object (`localStorage`, `sessionStorage`). */
export type WebStore = Pick<
  globalThis.Storage,
  "getItem" | "setItem" | "removeItem" | "key" | "length"
>;

export interface WebStorageOptions {
  /** Where entries live (default `localStorage`). */
  store?: WebStore;
  /** Put before every key in the store (default `paidia:`). */
  prefix?: string;
  /**
   * Reads a stored value; the default reads what `write` writes (JSON). A site
   * that kept plain code under its own keys reads it here, as a program of
   * its language.
   */
  read?(value: string, key: string): Program | undefined;
  /** Writes a program as a stored value (default JSON). */
  write?(program: Program, key: string): string;
  /**
   * Keys that were renamed, old to new (without the prefix): an entry still
   * under its old key is moved to the new one when the new one is first read.
   */
  renamed?: Record<string, string>;
}

/**
 * localStorage, or any Web Storage, in a site's own keys and format (D61):
 * for a site whose readers' edits are already there. Each entry is one
 * value under `prefix + key`; its version is made of the value itself, so a
 * plain value from before has one too.
 */
export function webStorage(options: WebStorageOptions = {}): ProgramStorage {
  const store = options.store ?? globalThis.localStorage;
  const prefix = options.prefix ?? "paidia:";
  type Saved = Program & { updated?: string };
  const read =
    options.read ??
    ((value: string): Saved | undefined => {
      try {
        const v = JSON.parse(value) as Saved;
        return typeof v?.language === "string" && Array.isArray(v.files) ? v : undefined;
      } catch {
        return undefined;
      }
    });
  const write =
    options.write ??
    ((program: Program) => JSON.stringify({ ...program, updated: new Date().toISOString() }));
  const old = new Map(Object.entries(options.renamed ?? {}).map(([from, to]) => [to, from]));
  /** The stored value of `key`, moved there from its old key first if it is still there. */
  const value = (key: string): string | null => {
    const here = store.getItem(prefix + key);
    if (here !== null) return here;
    const from = old.get(key);
    const there = from === undefined ? null : store.getItem(prefix + from);
    if (there === null || from === undefined) return null;
    store.setItem(prefix + key, there);
    store.removeItem(prefix + from);
    return there;
  };
  const version = documentHash;
  return {
    list: async (query) => {
      const entries: StorageEntry[] = [];
      for (let i = 0; i < store.length; i++) {
        const full = store.key(i);
        if (full === null || !full.startsWith(prefix)) continue;
        const key = full.slice(prefix.length);
        if (query?.prefix && !key.startsWith(query.prefix)) continue;
        const raw = store.getItem(full) ?? "";
        const program = read(raw, key) as Saved | undefined;
        if (!program) continue;
        entries.push({
          key,
          updated: program.updated ?? "",
          version: version(raw),
          ...(program.meta ? { meta: program.meta } : {}),
        });
      }
      return { entries };
    },
    load: async (key) => {
      const raw = value(key);
      const program = raw === null ? undefined : read(raw, key);
      if (raw === null || !program) return undefined;
      return {
        language: program.language,
        files: program.files,
        ...marksOf(program),
        version: version(raw),
      };
    },
    save: async (key, program, expected) => {
      const k = key ?? crypto.randomUUID();
      if (expected !== undefined) {
        const raw = value(k);
        // What `load` cannot read is no entry.
        if (raw !== null && read(raw, k) && version(raw) !== expected)
          throw new Conflict(`${k} changed since it was loaded`);
      }
      const written = write(program, k);
      store.setItem(prefix + k, written);
      const { updated = new Date().toISOString() } = (read(written, k) ?? {}) as Partial<Saved>;
      return { key: k, updated, version: version(written) };
    },
    delete: async (key) => {
      store.removeItem(prefix + key);
      const from = old.get(key);
      if (from !== undefined) store.removeItem(prefix + from);
    },
  };
}

/** What a page's requests with `keepalive` may hold together: a browser refuses more. */
const OUTLIVING_BYTES = 60_000;
let outliving = 0;

/**
 * A backend over HTTP, any that implements:
 *
 *   GET    {base}programs?prefix=&cursor=   → { entries: StorageEntry[], cursor? }
 *   GET    {base}programs/{key}             → Program, with an ETag
 *   POST   {base}programs                   → StorageEntry   (a new key)
 *   PUT    {base}programs/{key}             → StorageEntry, with an ETag (412 on a conflict: `If-Match`
 *                                             names the version, `If-None-Match: *` says that there is none)
 *   DELETE {base}programs/{key}             → 204
 *   POST   {base}programs/{key}/share       → { url }
 *
 * A version is the ETag, with its quotes; an answer without one may name the same string as `version`.
 *
 * Authentication is the backend's: same-origin cookies, or the headers
 * `headers()` gives each request. A save goes on when the page is left (`keepalive`), unless the programs under
 * way are over the 64 KiB that a browser allows for that.
 */
export function httpStorage(
  base: string | URL,
  options: { headers?: () => Record<string, string>; fetch?: typeof fetch } = {},
): ProgramStorage {
  const root = new URL("programs", new URL(base, globalThis.location?.href));
  const doFetch = options.fetch ?? ((input, init) => fetch(input, init));
  const call = async (url: URL, init: RequestInit = {}) => {
    const response = await doFetch(url, {
      credentials: "same-origin",
      ...init,
      headers: {
        Accept: "application/json",
        ...options.headers?.(),
        ...(init.headers as Record<string, string>),
      },
    });
    if (response.status === 412) throw new Conflict(`${url.pathname} changed since it was loaded`);
    const none = response.status === 404 && ["GET", "DELETE"].includes(init.method ?? "GET");
    if (!response.ok && !none)
      throw new Error(`${init.method ?? "GET"} ${url.pathname}: HTTP ${response.status}`);
    return response;
  };
  const keyUrl = (key: string) => new URL(`programs/${encodeURIComponent(key)}`, root);
  const json = { "Content-Type": "application/json" };
  /** The headers that hold a save to the version the caller expects. */
  const match = (expected: string | null | undefined): Record<string, string> => {
    if (expected === undefined) return {};
    return expected === null ? { "If-None-Match": "*" } : { "If-Match": expected };
  };
  /** `body` with the version that `response` names: its ETag, before one in the body. */
  const versioned = <T extends { version?: string }>(response: Response, body: T): T => {
    const version = response.headers.get("ETag");
    return version ? { ...body, version } : body;
  };
  return {
    list: async (query) => {
      const url = new URL(root);
      if (query?.prefix) url.searchParams.set("prefix", query.prefix);
      if (query?.cursor) url.searchParams.set("cursor", query.cursor);
      return (await (await call(url)).json()) as { entries: StorageEntry[]; cursor?: string };
    },
    load: async (key) => {
      const response = await call(keyUrl(key));
      if (response.status === 404) return undefined;
      return versioned(response, (await response.json()) as Program & { version?: string });
    },
    save: async (key, program, expected) => {
      const body = JSON.stringify(program);
      const size = new TextEncoder().encode(body).length;
      const outlives = outliving + size <= OUTLIVING_BYTES;
      if (outlives) outliving += size;
      try {
        const response = await call(key === undefined ? root : keyUrl(key), {
          method: key === undefined ? "POST" : "PUT",
          headers: { ...json, ...match(expected) },
          body,
          keepalive: outlives,
        });
        return versioned(response, (await response.json()) as StorageEntry);
      } finally {
        if (outlives) outliving -= size;
      }
    },
    delete: async (key) => {
      await call(keyUrl(key), { method: "DELETE", keepalive: true });
    },
    share: async (key) => {
      const response = await call(new URL(`programs/${encodeURIComponent(key)}/share`, root), {
        method: "POST",
      });
      return new URL(((await response.json()) as { url: string }).url);
    },
  };
}

const toBase64Url = (bytes: Uint8Array<ArrayBuffer>) => {
  // In slices: spreading a large array into one call overflows the stack.
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
};
const fromBase64Url = (text: string) =>
  Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));

/** The most a share link may unpack to. */
const MAX_UNPACKED = 1_000_000;

/** All of `stream`, or undefined as soon as it passes `limit` bytes (a link can be a decompression bomb). */
async function readUpTo(
  stream: ReadableStream<Uint8Array>,
  limit: number,
): Promise<Uint8Array<ArrayBuffer> | undefined> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      return undefined;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.byteLength;
  }
  return out;
}

/**
 * A program as a URL fragment value (deflate-raw, base64url); the fragment never reaches a server. Rejects with a
 * `RangeError` for one over 1 MB, which `decodeProgram` would not open.
 */
export async function encodeProgram(program: Program): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(program));
  if (bytes.length > MAX_UNPACKED)
    throw new RangeError("a share link holds a program of at most 1 MB");
  const packed = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"));
  return toBase64Url((await readUpTo(packed, Number.POSITIVE_INFINITY)) as Uint8Array<ArrayBuffer>);
}

/** The program in a fragment value, or undefined if it is not one; at most 1 MB unpacked. */
export async function decodeProgram(value: string): Promise<Program | undefined> {
  try {
    const unpacked = new Blob([fromBase64Url(value)])
      .stream()
      .pipeThrough(new DecompressionStream("deflate-raw"));
    const bytes = await readUpTo(unpacked, MAX_UNPACKED);
    if (!bytes) return undefined;
    const data = JSON.parse(new TextDecoder().decode(bytes)) as Program;
    const valid =
      typeof data.language === "string" &&
      Array.isArray(data.files) &&
      data.files.every((f) => typeof f?.name === "string" && typeof f?.text === "string");
    if (!valid) return undefined;
    return {
      language: data.language,
      files: data.files.map(({ name, text }) => ({ name, text })),
      // By own key: an `input` on Object.prototype is no part of the link.
      ...(Object.hasOwn(data, "input") && data.input !== undefined ? { input: data.input } : {}),
      ...(exampleOf(data) === undefined ? {} : { example: exampleOf(data) }),
    };
  } catch {
    return undefined;
  }
}
