/**
 * The `storage` feature (docs/plan.md D105, D117): the reader's edits are kept in the page's
 * `localStorage`, `sessionStorage` or IndexedDB, or in a `Storage` the site gives, under the
 * `storageKey`; the next visit starts from them. Each save says whose text it is, and a program
 * read from the store is the reader's own only where its entry says so (D115): foreign text the
 * reader edited is saved as foreign and comes back foreign. Edits are written a second after the
 * last one, and when the page is hidden or left.
 *
 * Loads with a playground that names a `storage` and a `storageKey`. A read-only playground
 * ignores it: its code is always the site's text (D117).
 */
import { own } from "../../protocol/freeze.ts";
import { coreFeature } from "../model/core-port.ts";
import type { PlaygroundUpdate, StorageOption } from "../model/types.ts";
import {
  browserStorage,
  type Program,
  type Provenance,
  type Storage,
  webStorage,
} from "../storage.ts";

const SAVE_MS = 1000;

/** What `feature("storage")` gives, and the facade's storage methods call. */
export interface StorageApi {
  /** Writes what the reader typed now, if anything is waiting. */
  flush(): Promise<void>;
  /** Forgets what is kept under the key. */
  clearStored(): Promise<void>;
  /** Switches to the program kept under `key`; where none is, to `fallback`, saved only once the reader edits it. */
  openKey(key: string, fallback: string): Promise<void>;
  /** The page changed `storage` or `storageKey` on a live playground. */
  updated(changes: Pick<PlaygroundUpdate, "storage" | "storageKey">): void;
}

declare module "../model/feature.ts" {
  interface FeatureApis {
    storage: StorageApi;
  }
}

function storageOf(option: StorageOption | undefined): Storage | undefined {
  if (option === undefined || option === "none") return undefined;
  // `?pg-storage=off` in the page's URL turns every kind off for that visit (for probes).
  if (typeof location !== "undefined" && /[?&]pg-storage=off(&|$)/.test(location.search))
    return undefined;
  if (typeof option === "object") return option;
  if (option === "indexeddb")
    return typeof indexedDB === "undefined" ? undefined : browserStorage();
  if (option === "local") return globalThis.localStorage ? webStorage() : undefined;
  if (option === "session")
    return globalThis.sessionStorage ? webStorage({ store: globalThis.sessionStorage }) : undefined;
  return undefined;
}

export const storage = coreFeature({
  name: "storage",
  install: (host, core): StorageApi => {
    const model = host.model;
    const options = host.options();
    let store = storageOf(options.storage);
    /** The store is one of the framework's own (`local`, `session`, `indexeddb`): this reader's alone. */
    let ours = typeof options.storage === "string";
    /** The key the program is kept under: the option's, or the one `openKey()` opened. */
    let key = options.storageKey;
    let saveTimer: ReturnType<typeof setTimeout> | undefined;
    let pending = false;
    /** A Reset reads and deletes the entry: a save waits, or it would be deleted too. */
    let forgetting: Promise<unknown> | undefined;
    /** Counts the edits and what the store is asked to forget: a Reset undone gives way to them. */
    let asked = 0;
    let pageListeners: (() => void) | undefined;

    /** Saves at once when the page becomes hidden, and on `pagehide`: the last events a page reliably sees. */
    function watchPage(): void {
      if (pageListeners || !store || typeof document === "undefined") return;
      const hidden = () => {
        if (document.visibilityState === "hidden") void flush();
      };
      const leave = () => void flush();
      document.addEventListener("visibilitychange", hidden);
      window.addEventListener("pagehide", leave);
      pageListeners = () => {
        document.removeEventListener("visibilitychange", hidden);
        window.removeEventListener("pagehide", leave);
      };
    }

    function scheduleSave(): void {
      if (!store || !key) return;
      pending = true;
      asked++;
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => void flush(), SAVE_MS);
    }

    async function flush(): Promise<void> {
      clearTimeout(saveTimer);
      if (!store || !key || !pending) return;
      pending = false;
      const [to, under] = [store, key];
      const language = model.languageId ?? options.language;
      // Foreign text stays foreign through the reader's edits, also across a visit (D115). Only
      // the framework's own stores are told "reader": a site's backend may hand the entry to
      // another user, to whom it must not say so.
      const provenance = model.provenance === "foreign" ? "foreign" : ours ? "reader" : undefined;
      const program: Program = {
        language,
        files: [{ name: "main", text: model.code }],
        input: model.installed("input")?.carried(),
        ...(provenance === undefined ? {} : { provenance }),
      };
      // The program is made before this wait: another text may be the code after it.
      if (forgetting) await forgetting;
      await to.save(under, program).catch(() => {});
    }

    async function clearStored(): Promise<void> {
      clearTimeout(saveTimer);
      pending = false;
      asked++;
      if (store && key) await store.delete(key).catch(() => {});
    }

    /**
     * Forgets what is kept under the key, and gives what puts it back (D171): the edits that waited
     * to be saved, or the entry as it was, which is another text than the code where a link's took
     * its place. A slow store may still be forgetting when the Reset is undone: what the reader has
     * typed, reset or opened by then stands.
     */
    async function forget(): Promise<(() => Promise<void>) | undefined> {
      const [from, under, mine, waited] = [store, key, ours, pending];
      clearTimeout(saveTimer);
      pending = false;
      const turn = ++asked;
      if (!from || !under) return undefined;
      const entry = waited ? undefined : await from.load(under).catch(() => undefined);
      await from.delete(under).catch(() => {});
      if (waited)
        return async () => {
          if (turn !== asked || store !== from || key !== under) return;
          pending = true;
          await flush();
        };
      if (!entry) return undefined;
      const { version: _, provenance, ...program } = own(entry);
      // A site's store is never told "reader", as in `flush()`.
      const says = provenance && (provenance === "foreign" || mine) ? { provenance } : {};
      return async () => {
        if (turn === asked) await from.save(under, { ...program, ...says }).catch(() => {});
      };
    }

    async function openKey(opened: string, fallback: string): Promise<void> {
      await flush();
      key = opened;
      if (await core.loadStored(true)) return;
      // Nothing is kept under this key yet: it starts as `fallback`, which only a reader's edit saves.
      core.fallback(fallback);
    }

    // A stored program is the reader's own only where its entry says so, by a key of its own; an
    // entry that says nothing is foreign, whichever store it came from (D115).
    core.source({
      rank: 1,
      async lookup(names) {
        if (!store || !key) return undefined;
        const found = await store.load(key).catch(() => undefined);
        const text = found && names.has(found.language) ? found.files[0]?.text : undefined;
        if (text === undefined || !found) return undefined;
        const said = Object.hasOwn(found, "provenance") ? found.provenance : undefined;
        const provenance: Provenance = said === "reader" ? "reader" : "foreign";
        return { text, provenance, input: Object.hasOwn(found, "input") ? found.input : undefined };
      },
    });
    // The reader typed in a field: it is kept like an edit of the code.
    model.addEventListener("playground-input", scheduleSave);
    host.document.onCode((change) => {
      if (change.from === "editor" && change.by !== "remote") scheduleSave();
    });
    host.onReset(() => {
      const undo = forget();
      forgetting = undo;
      return undo.finally(() => {
        if (forgetting === undo) forgetting = undefined;
      });
    });
    // A pending save is not lost: it is written before the model goes, with the code the editor
    // had (`dispose()` keeps it).
    host.onDispose(() => {
      void flush();
      pageListeners?.();
    });
    watchPage();

    return {
      flush,
      clearStored,
      openKey,
      updated(changes) {
        if ("storage" in changes) {
          store = storageOf(changes.storage);
          ours = typeof changes.storage === "string";
          pageListeners?.();
          pageListeners = undefined;
          watchPage();
        }
        // What the reader typed under the old key is written there, then the new key is read.
        if ("storageKey" in changes)
          void flush().then(() => {
            key = changes.storageKey;
            return core.loadStored(true);
          });
      },
    };
  },
});
