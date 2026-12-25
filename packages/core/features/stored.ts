/**
 * The `storage` feature (docs/plan.md D105, D117): the reader's edits are kept in the page's
 * `localStorage`, `sessionStorage` or IndexedDB, or in a `ProgramStorage` the site gives, under the
 * playground's key: the page's address and `#<id>`, or its `storageKey`. The next visit starts from them. Each save says whose text it is, and a program
 * read from the store is the reader's own only where its entry says so (D115): foreign text the
 * reader edited is saved as foreign and comes back foreign. Edits are written a second after the
 * last one, and when the page is hidden or left.
 *
 * An edit, a Reset, its undo and `clearStored()` only say what the store is to hold under the key
 * (`Wish`, D171). One writer for each key brings it there, one call at a time and always to the
 * newest wish, so nothing overtakes anything in a slow store. While another key opens, all of these
 * are about the one whose text the reader still sees.
 *
 * Loads with a playground that names a `storage`. A read-only playground
 * ignores it: its code is always the site's text (D117).
 */
import { type By, isReaderPress } from "../../kernel/index.ts";
import { own } from "../../protocol/freeze.ts";
import { coreFeature } from "../model/core-port.ts";
import type { StorageOption } from "../model/types.ts";
import { storageOff } from "../preferences.ts";
import {
  browserStorage,
  type Program,
  type Provenance,
  type ProgramStorage,
  webStorage,
} from "../storage.ts";

const SAVE_MS = 1000;

/** What `feature("storage")` gives. */
export interface StorageApi {
  /**
   * The playground's own key, whichever is open: its `storageKey`, else the page's path and query,
   * then `#<id>` where it has an `id`. Undefined with neither (no page, as under Node.js): nothing
   * is kept.
   */
  readonly key: string | undefined;
  /** Writes what the reader typed now, if anything is waiting. */
  flush(): Promise<void>;
  /** Forgets what is kept under the key. */
  clearStored(): Promise<void>;
  /**
   * Switches to the program kept under `key`; where none is, to `fallback`, saved only once the
   * reader edits it, with `stdin` in the fields for standard input (none: the page's own). `by`: the
   * event of the reader's press that asked for it (an example they chose). `playground-change` then
   * tells of it as their change; without one the page, which called, is not told.
   */
  openKey(
    key: string,
    fallback: string,
    options?: { by?: By; stdin?: string | undefined },
  ): Promise<void>;
}

declare module "../model/feature.ts" {
  interface FeatureApis {
    storage: StorageApi;
  }
}

function storageOf(option: StorageOption | undefined): ProgramStorage | undefined {
  if (option === undefined || option === "none") return undefined;
  if (storageOff()) return undefined;
  if (typeof option === "object") return option;
  if (option === "indexeddb")
    return typeof indexedDB === "undefined" ? undefined : browserStorage();
  if (option === "local") return globalThis.localStorage ? webStorage() : undefined;
  if (option === "session")
    return globalThis.sessionStorage ? webStorage({ store: globalThis.sessionStorage }) : undefined;
  return undefined;
}

/** The key of a playground's edits (`StorageApi.key`). */
function keyOf(storageKey: string | undefined, id: string | undefined): string | undefined {
  if (storageKey) return storageKey;
  if (typeof location === "undefined") return undefined;
  return `${location.pathname}${location.search}${id ? `#${id}` : ""}`;
}

/** What a Reset took from the store, and its undo gives back. */
class Taken {
  /** What the store was to hold before; nothing where it is `undefined`. */
  was: Wish | undefined;
  undone = false;
  /** The store has forgotten it. */
  gone = false;
  constructor(was: Wish | undefined) {
    this.was = was;
  }
}

/** What the store is to hold under a key: a program it was not given yet, what it holds, or nothing since a Reset. */
type Wish = Program | "as it is" | Taken;

/** What `wish` comes to, the Resets that were undone left out. */
function wanted(wish: Wish): Program | "as it is" | undefined {
  let now: Wish | undefined = wish;
  while (now instanceof Taken) now = now.undone ? now.was : undefined;
  return now;
}

/** Whether the store has to be asked what `taken` takes: an edit that waited is newer than what it holds. */
function unread(taken: Taken): boolean {
  let before = taken.was;
  while (before instanceof Taken && !before.gone) before = before.was;
  // After an earlier Reset only another tab can have saved something.
  return before === "as it is" || before instanceof Taken;
}

/** One key of a store. */
interface Place {
  readonly store: ProgramStorage;
  readonly key: string;
  /** The store is one of the framework's own (`local`, `session`, `indexeddb`): this reader's alone. */
  readonly ours: boolean;
  wish: Wish;
  /** The writer has not looked at the wish since it was woken. */
  due: boolean;
  writer?: Promise<void> | undefined;
  /** The program the store was given last. */
  sent?: Program;
}

/** Brings the store to the wish, and to a newer one if it is called again meanwhile. */
function bring(place: Place): Promise<void> {
  place.due = true;
  place.writer ??= (async () => {
    while (place.due) {
      place.due = false;
      await carry(place);
    }
    place.writer = undefined;
  })();
  return place.writer;
}

async function carry(place: Place): Promise<void> {
  const { store, key, wish } = place;
  if (wish instanceof Taken && (wish.undone || unread(wish))) {
    // At the undo too: what another tab saved since the Reset stays.
    const found = await read(place);
    if (found) wish.was = found;
    else if (wish.was === "as it is") wish.was = undefined;
  }
  const program = wanted(wish);
  if (program === "as it is") return;
  if (program) {
    if ((await save(place, program)) && place.wish === wish) place.wish = "as it is";
    return;
  }
  if (wish instanceof Taken) wish.gone = true;
  try {
    await store.delete(key);
  } catch {}
}

/** What the store holds, without its own version. */
async function read({ store, key }: Place): Promise<Program | undefined> {
  try {
    const found = await store.load(key);
    if (!found) return undefined;
    const { version: _, ...program } = own(found);
    return program as Program;
  } catch {
    return undefined;
  }
}

/** Whether the store took `program`. */
async function save(place: Place, program: Program): Promise<boolean> {
  place.sent = program;
  // Only the framework's own stores are told "reader": a site's backend may hand the entry to
  // another user, to whom it must not say so.
  const { provenance, ...rest } = program;
  const says = provenance === "foreign" || (provenance && place.ours) ? { provenance } : {};
  try {
    await place.store.save(place.key, { ...rest, ...says });
    return true;
  } catch {
    return false;
  }
}

export const storage = coreFeature({
  name: "storage",
  install: (host, core): StorageApi => {
    const model = host.model;
    const options = host.options();
    let store = storageOf(options.storage);
    /** The store is one of the framework's own (`local`, `session`, `indexeddb`): this reader's alone. */
    let ours = typeof options.storage === "string";
    let ownKey = keyOf(options.storageKey, options.id);
    /** The key of the text the reader sees: the playground's own, or the one `openKey()` opened. */
    let key = ownKey;
    /** The key that opens, until its text is there. */
    let opening: { readonly key: string } | undefined;
    let places = new Map<string, Place>();
    let saveTimer: ReturnType<typeof setTimeout> | undefined;
    /** The reader's last edit waits to be saved, and nobody has set the code since. */
    let pending = false;
    let pageListeners: (() => void) | undefined;

    /** Saves at once when the page becomes hidden, and on `pagehide`: the last events a page reliably sees. */
    function watchPage(): void {
      if (pageListeners || !store || typeof document === "undefined") return;
      const hidden = () => {
        if (document.visibilityState === "hidden") leave();
      };
      const leave = () => {
        void flush();
        const open = place();
        if (!open?.writer) return;
        // The answer it waits for may come after the page is gone: the program goes out now as well.
        const program = wanted(open.wish);
        if (typeof program === "object" && program !== open.sent) void save(open, program);
      };
      document.addEventListener("visibilitychange", hidden);
      window.addEventListener("pagehide", leave);
      pageListeners = () => {
        document.removeEventListener("visibilitychange", hidden);
        window.removeEventListener("pagehide", leave);
      };
    }

    /** `name` in the store there is now; nothing without a store or a key. */
    function place(name = key): Place | undefined {
      if (!store || !name) return undefined;
      let open = places.get(name);
      if (!open) {
        open = { store, key: name, ours, wish: "as it is", due: false };
        places.set(name, open);
      }
      return open;
    }

    /** The reader's program as it is now. */
    const program = (): Program => ({
      language: model.language?.id ?? options.language,
      files: [{ name: "main", text: model.code }],
      input: model.installed("input")?.carried(),
      // Foreign text stays foreign through the reader's edits, also across a visit (D115).
      provenance: model.provenance === "foreign" ? "foreign" : "reader",
    });

    /** The reader edited. The program is made now: other text may be the code when it is saved. */
    function edited(): void {
      const open = place();
      if (!open) return;
      open.wish = program();
      pending = true;
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => void flush(), SAVE_MS);
    }

    async function flush(): Promise<void> {
      clearTimeout(saveTimer);
      const open = place();
      if (!open) return;
      // An editor may hold more than it has told.
      if (pending) open.wish = program();
      pending = false;
      await settle(open);
    }

    /** Gives the store what it was not given yet. What was taken is gone already, or on its way. */
    const settle = (open: Place) =>
      typeof wanted(open.wish) === "object" ? bring(open) : open.writer;

    /** Empties the key, and gives what makes it `was` again. */
    async function empty(
      open: Place | undefined,
      was?: Wish,
    ): Promise<(() => Promise<void>) | undefined> {
      clearTimeout(saveTimer);
      pending = false;
      if (!open) return undefined;
      const taken = new Taken(was);
      open.wish = taken;
      await bring(open);
      return async () => {
        taken.undone = true;
        await settle(open);
      };
    }

    /**
     * Reads `next`; whether it holds a program. It is the key once that is there: what the reader
     * types until then belongs to the text they see. Nothing waits for the key before, whose store
     * may never answer.
     */
    async function move(next: string | undefined, asked = false): Promise<boolean> {
      const mine = { key: next ?? "" };
      opening = mine;
      void flush();
      const found = await core.loadStored(true, asked);
      // Another key was asked for since.
      if (opening !== mine) return true;
      const left = place();
      opening = undefined;
      key = next;
      pending = false;
      if (left) void settle(left);
      return found;
    }

    async function openKey(
      opened: string,
      fallback: string,
      options: { by?: By; stdin?: string | undefined } = {},
    ): Promise<void> {
      const { by, stdin } = own(options);
      // Judged now: the store may answer long after the press.
      const asked = isReaderPress(by);
      if (await move(opened, asked)) return;
      // Nothing is kept under this key yet: it starts as `fallback`, which only a reader's edit saves.
      core.fallback(fallback, asked, stdin);
    }

    // A stored program is the reader's own only where its entry says so, by a key of its own; an
    // entry that says nothing is foreign, whichever store it came from (D115).
    core.source({
      rank: 1,
      async lookup(names) {
        const asked = opening;
        const open = place(asked?.key);
        if (!open) return undefined;
        // The undo of a Reset follows on the writer's last answer.
        while (open.writer) {
          await open.writer;
          await new Promise((resolve) => setTimeout(resolve));
        }
        const found = await read(open);
        // Another key was asked for since.
        if (opening !== asked) return undefined;
        const text = found && names.has(found.language) ? found.files[0]?.text : undefined;
        if (text === undefined || !found) return undefined;
        const said = Object.hasOwn(found, "provenance") ? found.provenance : undefined;
        const provenance: Provenance = said === "reader" ? "reader" : "foreign";
        return { text, provenance, input: Object.hasOwn(found, "input") ? found.input : undefined };
      },
    });
    // The reader typed in a field: it is kept like an edit of the code.
    model.addEventListener("playground-input", edited);
    host.document.onCode((change) => {
      if (change.from === "editor" && change.by !== "foreign") edited();
      else pending = false;
    });
    host.onReset(() => {
      const open = place();
      return empty(open, open?.wish);
    });
    // A pending save is not lost: it is written before the model goes, with the code the editor
    // had (`dispose()` keeps it).
    host.onDispose(() => {
      void flush();
      pageListeners?.();
    });
    watchPage();
    host.onOptions((changed) => {
      const now = host.options();
      if (changed.has("storage")) {
        store = storageOf(now.storage);
        ours = typeof now.storage === "string";
        places = new Map();
        pageListeners?.();
        pageListeners = undefined;
        watchPage();
      }
      if (changed.has("storageKey")) {
        ownKey = keyOf(now.storageKey, now.id);
        void move(ownKey);
      }
    });

    return {
      get key() {
        return ownKey;
      },
      flush,
      clearStored: async () => void (await empty(place())),
      openKey,
    };
  },
});
