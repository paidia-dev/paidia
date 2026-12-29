/**
 * The `storage` feature (docs/plan.md D105, D117, D246): the reader's edits are kept in the page's
 * `localStorage`, `sessionStorage` or IndexedDB, or in a `ProgramStorage` the site gives, under the
 * playground's key: the page's address and `#<id>`, or its `storageKey`. The next visit starts from them. Each save says whose text it is, and a program
 * read from the store is the reader's own only where its entry says so (D115): foreign text the
 * reader edited is saved as foreign and comes back foreign. Edits are written a second after the
 * last one, and when the page is hidden or left. An edit that gives the page's own text back removes the entry.
 *
 * An edit, a Reset, its undo and `clearStored()` only say what the store is to hold under the key
 * (`Wish`, D171). One writer for each key brings it there, one call at a time and always to the
 * newest wish, so nothing overtakes anything in a slow store. While another key opens, all of these
 * are about the one whose text the reader still sees.
 *
 * Nothing is written over that the reader has not seen here (D246). The writer knows what the store holds, by
 * its version, and which programs this page showed or gave (`Place.known`). An entry it does not know stays, and
 * the reader chooses (`Other`). A store that fails is asked again at the next edit, when the page is shown and
 * when the browser is online. Until then `state.notKept` says so, and the console why.
 *
 * Loads with a playground that names a `storage`. A read-only playground
 * ignores it: its code is always the site's text (D117).
 */
import { onceOnline } from "../../data/online.ts";
import { type By, isReaderPress } from "../../kernel/index.ts";
import { own } from "../../protocol/freeze.ts";
import { lineFeeds } from "../dedent.ts";
import { exampleParts } from "../examples.ts";
import { coreFeature } from "../model/core-port.ts";
import type { StorageOption } from "../model/types.ts";
import type { Opened } from "../opened.ts";
import { storageOff } from "../preferences.ts";
import {
  browserStorage,
  exampleOf,
  type Program,
  type Provenance,
  type ProgramStorage,
  webStorage,
} from "../storage.ts";

const SAVE_MS = 1000;

/** What `feature("storage")` gives. */
export interface StorageApi {
  /**
   * The playground's own key, whichever is open: its `storageKey`, else the page's path and query (without what
   * only traces where the reader came from, like `utm_source`),
   * then `#<id>` where it has an `id`. Undefined with neither (no page, as under Node.js): nothing
   * is kept.
   */
  readonly key: string | undefined;
  /** Writes what the reader typed now, if anything is waiting. */
  flush(): Promise<void>;
  /** Forgets what is kept under the key. */
  clearStored(): Promise<void>;
  /**
   * While `state.notKept` is `conflict`, two versions of the program are there: the one in the editor and the
   * other. This keeps the one in the editor, in place of what the store holds.
   */
  keepThis(): Promise<void>;
  /**
   * While `state.notKept` is `conflict`: puts the other version in the editor, and what was there is the other
   * one now. Nothing is written until `keepThis()`. `by`: the event of the reader's press, as for `openKey`.
   * False when there is no other.
   */
  showOther(options?: { by?: By }): Promise<boolean>;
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

/** A store that the browser does not give: every call says why. */
function refusing(why: unknown): ProgramStorage {
  const refuse = () => Promise.reject(why);
  return { list: refuse, load: refuse, save: refuse, delete: refuse };
}

/** Whether the browser itself gives this page no store, as with its cookies blocked. */
const isRefusal = (error: unknown): boolean =>
  (error as { name?: unknown } | undefined)?.name === "SecurityError";

function storageOf(option: StorageOption | undefined): ProgramStorage | undefined {
  if (option === undefined || option === "none") return undefined;
  if (storageOff()) return undefined;
  if (typeof option === "object") return option;
  try {
    if (option === "indexeddb" && typeof indexedDB !== "undefined") return browserStorage();
    const store = { local: "localStorage", session: "sessionStorage" } as const;
    const found = option === "indexeddb" ? undefined : globalThis[store[option]];
    if (found) return webStorage({ store: found });
  } catch (error) {
    return refusing(error);
  }
  // Without a page there is no reader.
  return typeof document === "undefined"
    ? undefined
    : refusing(new DOMException(`this browser has no store for "${option}"`, "SecurityError"));
}

/** Parts of a query that only say where the reader came from: with and without them it is one page. */
const TRACKING =
  /^(?:utm_\w+|fbclid|gclid|gbraid|wbraid|dclid|msclkid|yclid|ttclid|twclid|igshid|mc_[ce]id|_ga|_gl|_hsenc|_hsmi|mkt_tok)(?:=|$)/;

/** The key of a playground's edits (`StorageApi.key`). */
function keyOf(storageKey: string | undefined, id: string | undefined): string | undefined {
  if (storageKey) return storageKey;
  if (typeof location === "undefined") return undefined;
  const query = location.search
    .slice(1)
    .split("&")
    .filter((part) => part !== "" && !TRACKING.test(part));
  return `${location.pathname}${query.length > 0 ? `?${query.join("&")}` : ""}${id ? `#${id}` : ""}`;
}

/** What a Reset took from the store, and its undo gives back. */
class Taken {
  /** What the store was to hold before; nothing where it is `undefined`. */
  was: Wish | undefined;
  undone = false;
  /** The store has forgotten it, or holds what is not this page's to take. */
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

/** What a store held under a key when it was asked last: nothing without a `program`. */
interface Entry {
  readonly program?: Program;
  readonly version?: string | undefined;
}

/** One of two versions of a program, as the editor and the input's fields take it. */
interface Other {
  readonly text: string;
  readonly provenance: Provenance;
  /** `undefined` where the entry says nothing of it, as in a format that has no place for it. */
  readonly input: unknown;
  readonly example: string | undefined;
}

/** `value` with the keys of each object in one order: a database may give them back in another. */
const ordered = (_key: string, value: unknown): unknown =>
  value && typeof value === "object" && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).sort())
    : value;

/** A program as one text to compare: its code, its input and the example it belongs to. */
const mark = (code: string, input?: unknown, example?: string): string =>
  JSON.stringify([lineFeeds(code), input ?? null, example], ordered);
const markOf = (program: Program): string =>
  mark(program.files[0]?.text ?? "", program.input, exampleOf(program));

/** One key of a store. */
interface Place {
  readonly store: ProgramStorage;
  readonly key: string;
  /** The store is one of the framework's own (`local`, `session`, `indexeddb`): this reader's alone. */
  readonly ours: boolean;
  /** The page's own program under the key (`mark`): there is no need to keep it. */
  page: () => string | undefined;
  wish: Wish;
  /** The writer has not looked at the wish since it was woken. */
  due: boolean;
  writer?: Promise<void> | undefined;
  /** The program the store was given last. */
  sent?: Program;
  /** What the store holds; undefined until it has answered. */
  entry?: Entry | undefined;
  /** The programs that this page showed under the key, or gave the store, the last ones (`mark`). */
  readonly known: Set<string>;
  /** The versions that the store gave this page's saves, the last ones. What it holds under one is this page's. */
  readonly mine: Set<string>;
  /** The store gave this page's last save no version. */
  unnamed: boolean;
  /** The program on the screen when it was last what the store holds, or the page's own with nothing to add. */
  agreed?: string;
  /** What the store holds is to go, whatever it is: `clearStored()`. */
  forget: boolean;
  /** The page is being left: there is no time to ask first. */
  leaving: boolean;
  /** The store refused, or did not answer, since it last did what it was asked. */
  failed: boolean;
  /** The version that is not in the editor, until the reader chooses one. */
  other?: Other | undefined;
  /** Told how each work of the writer ended. */
  heard(error?: unknown): void;
}

/** Adds `one` to a set that keeps the last eight. */
function remember(last: Set<string>, one: string): void {
  last.delete(one);
  last.add(one);
  for (const old of last) if (last.size > 8) last.delete(old);
}

/** This page knows `program`: it may be replaced. */
const know = (place: Place, program: string): void => remember(place.known, program);

/** Brings the store to the wish, and to a newer one if it is called again meanwhile. */
function bring(place: Place): Promise<void> {
  place.due = true;
  place.writer ??= (async () => {
    while (place.due) {
      place.due = false;
      try {
        await carry(place);
        place.heard();
      } catch (error) {
        place.heard(error);
      }
    }
    place.writer = undefined;
  })();
  return place.writer;
}

/** What the store holds now. Rejects where it does not say. */
async function look(place: Place): Promise<Entry> {
  const found = await place.store.load(place.key);
  if (!found) place.entry = {};
  else {
    const { version, ...program } = own(found);
    place.entry = { program: program as Program, version };
    if (place.forget) know(place, markOf(place.entry.program as Program));
  }
  return place.entry;
}

/** Whether `entry` holds what this page never showed. */
function isNews(place: Place, { program, version }: Entry): boolean {
  if (!program || (version !== undefined && place.mine.has(version))) return false;
  const found = markOf(program);
  if (place.known.has(found)) return false;
  // Without a version only the text can say that it is this page's own save, which a store may write its way.
  return !place.unnamed || ![...place.known].some((known) => isRewritten(known, found));
}

/** Whether `found` is `known` but for white space at the end, or what the store has no place for: an input, an example. */
function isRewritten(known: string, found: string): boolean {
  const [code, ...beside] = JSON.parse(known) as [string, ...unknown[]];
  const [text, ...kept] = JSON.parse(found) as [string, ...unknown[]];
  const same = kept.every(
    (its, i) => its === null || JSON.stringify(its) === JSON.stringify(beside[i]),
  );
  return same && code.trimEnd() === text.trimEnd();
}

/** The program that a playground of this page gave a store last, by key. */
const given = new Map<string, { readonly by: Place; readonly program: string }>();

/** Says so where `news` is what another playground of this page saved: they have one key, and need one each. */
function tellShared(place: Place, news: Program): void {
  const last = given.get(place.key);
  if (last && last.by !== place && last.program === markOf(news))
    console.warn(
      `paidia: two playgrounds of this page keep their edits under ${place.key}: give each an id or a storageKey of its own`,
    );
}

/** Whose a kept program is: the reader's own only by a key of its own that says so (D115). */
const whose = (program: Program): Provenance =>
  Object.hasOwn(program, "provenance") && program.provenance === "reader" ? "reader" : "foreign";

const versionOf = (place: Place, program: Program): Other => ({
  text: lineFeeds(program.files[0]?.text ?? ""),
  provenance: whose(program),
  // The framework's own stores keep every input: with none there, there was none.
  input:
    (Object.hasOwn(program, "input") ? program.input : undefined) ?? (place.ours ? {} : undefined),
  example: exampleOf(program),
});

/** How often the writer looks again at an entry that changes as it saves. */
const TRIES = 3;

async function carry(place: Place): Promise<void> {
  const { wish } = place;
  if (place.other || wish === "as it is") return;
  if (wish instanceof Taken && !wish.undone) {
    if (!place.forget) {
      const entry = await look(place);
      // What another tab saved stays.
      const news = isNews(place, entry);
      // What it takes: Resets before it that the store has not heard of took nothing yet.
      let { was } = wish;
      while (was instanceof Taken && !was.gone && !was.undone) was = was.was;
      if (!was || typeof wanted(was) !== "object") {
        // With nothing there, a Reset before this one may still be undone.
        if (entry.program && !news) wish.was = entry.program;
        else if (was === "as it is") wish.was = undefined;
      }
      if (news) wish.gone = true;
    }
    if (!wanted(wish) && !wish.gone) {
      wish.gone = true;
      try {
        await place.store.delete(place.key);
      } catch (error) {
        wish.gone = false;
        throw error;
      }
      place.forget = false;
      place.entry = {};
    }
  }
  const program = wanted(wish);
  if (typeof program !== "object") return;
  know(place, markOf(program));
  // Foreign text is kept also where it says what the page's does: whose it is would be lost.
  const same = program.provenance !== "foreign" && markOf(program) === place.page();
  for (let tries = 1; ; tries++) {
    // A store that gives no version cannot refuse a save: it is asked before each.
    const known =
      !same &&
      place.entry &&
      (place.leaving || (place.entry.version && !isNews(place, place.entry)));
    const entry = known && place.entry ? place.entry : await look(place);
    if (same) {
      if (entry.program && !isNews(place, entry)) {
        await place.store.delete(place.key);
        place.entry = {};
      }
      break;
    }
    if (isNews(place, entry)) {
      // Unless a Reset came meanwhile.
      if (place.wish === wish) {
        place.other = versionOf(place, entry.program as Program);
        tellShared(place, entry.program as Program);
      }
      return;
    }
    try {
      place.entry = await save(place, program);
      break;
    } catch (error) {
      if ((error as Error | undefined)?.name !== "Conflict" || tries === TRIES) throw error;
      place.entry = undefined;
    }
  }
  place.agreed = markOf(program);
  if (place.wish !== wish) return;
  place.wish = "as it is";
  place.forget = false;
}

/** Gives the store `program`, over the version it is known to hold. What it holds then. */
async function save(place: Place, program: Program): Promise<Entry> {
  place.sent = program;
  // Only the framework's own stores are told "reader": a site's backend may hand the entry to
  // another user, to whom it must not say so.
  const { provenance, ...rest } = program;
  const says = provenance === "foreign" || (provenance && place.ours) ? { provenance } : {};
  const { entry } = place;
  const expected = entry?.program ? entry.version : null;
  const saved = await place.store.save(place.key, { ...rest, ...says }, expected);
  given.set(place.key, { by: place, program: markOf(program) });
  place.unnamed = saved?.version === undefined;
  if (saved?.version !== undefined) remember(place.mine, saved.version);
  return { program, version: saved?.version };
}

/** Whether the store was not given yet what it is to hold. */
const isOwed = ({ wish }: Place): boolean =>
  typeof wanted(wish) === "object" || (wish instanceof Taken && !wish.undone && !wish.gone);

export const storage = coreFeature({
  name: "storage",
  install: (host, core): StorageApi => {
    const model = host.model;
    const options = host.options();
    let store = storageOf(options.storage);
    /** The store is one of the framework's own (`local`, `session`, `indexeddb`): this reader's alone. */
    let ours = typeof options.storage === "string";
    let ownKey = keyOf(options.storageKey, options.id);
    /** The key of what is open: the playground's own, or the one that `openKey()` or an example opened. */
    const keyIn = ({ id, key }: Opened) =>
      key ?? (ownKey && id !== undefined ? `${ownKey}:${id}` : ownKey);
    /** What opens, until its text is there: until then the reader sees the one before, and types into it. */
    let opening: Opened | undefined;
    let places = new Map<string, Place>();
    let saveTimer: ReturnType<typeof setTimeout> | undefined;
    /** The reader's last edit waits to be saved, and nobody has set the code since. */
    let pending = false;
    let pageListeners: (() => void) | undefined;
    /** `refresh()` waits for the store: one at a time. */
    let refreshing = false;
    /** The code changes by `showOther()`: no edit to keep. */
    let swapping = false;
    let disposed = false;
    /** What `lookup` gave last, until it is the code. */
    let offered: { readonly open: Place; readonly program: Program } | undefined;
    /** The reasons the console has. */
    const said = new Set<string>();

    const changed = core.says(() => {
      if (place()?.other) return { notKept: "conflict" };
      return [...places.values()].some((its) => its.failed) ? { notKept: "failed" } : {};
    });

    /** Says why something is not kept: to the console once for each reason, and in the state. */
    function heard(open: Place, error?: unknown): void {
      const edits = typeof wanted(open.wish) === "object";
      // A reader who blocks the site's data knows: they are told once there is something to lose.
      open.failed = error !== undefined && (edits || !isRefusal(error));
      if (error !== undefined) {
        const why = error instanceof Error ? error.message : String(error);
        if (!said.has(why)) console.warn(`paidia: the edits of ${open.key} are not kept: ${why}`);
        said.add(why);
      }
      if (!disposed) changed();
    }

    /**
     * Saves at once when the page becomes hidden, and on `pagehide`: the last events a page reliably sees. Asks the
     * store again once the page is shown, or the browser is online.
     */
    function watchPage(): void {
      if (pageListeners || !store || typeof document === "undefined") return;
      const seen = () => {
        if (document.visibilityState === "hidden") leave();
        else if (document.visibilityState === "visible") again();
      };
      const leave = () => {
        const open = place();
        if (open) open.leaving = true;
        void flush();
        if (!open?.writer || open.other || !open.entry || isNews(open, open.entry)) return;
        // The answer it waits for may come after the page is gone: the program goes out now as well.
        const program = wanted(open.wish);
        if (typeof program !== "object" || program === open.sent) return;
        know(open, markOf(program));
        // The writer brings it again if the page stays.
        save(open, program).catch(() => {});
      };
      document.addEventListener("visibilitychange", seen);
      window.addEventListener("pagehide", leave);
      window.addEventListener("pageshow", again);
      const online = () => {
        offOnline = onceOnline(online);
        again();
      };
      let offOnline = onceOnline(online);
      pageListeners = () => {
        document.removeEventListener("visibilitychange", seen);
        window.removeEventListener("pagehide", leave);
        window.removeEventListener("pageshow", again);
        offOnline();
      };
    }

    /** The page is shown, or online: what a store did not take is given to it again, and what another tab saved is shown. */
    function again(): void {
      for (const open of places.values()) {
        open.leaving = false;
        if (isOwed(open)) void bring(open);
      }
      void refresh();
    }

    /** Takes what another tab saved, where nobody changed anything in this one since it had the same. */
    async function refresh(): Promise<void> {
      const open = place();
      if (open?.agreed === undefined || opening || refreshing || open.other) return;
      if (isOwed(open) || model.readOnly) return;
      refreshing = true;
      try {
        await core.loadStored(true);
      } finally {
        refreshing = false;
      }
    }

    /** `name` in the store there is now; nothing without a store or a key. */
    function place(name = keyIn(core.opened())): Place | undefined {
      if (!store || !name) return undefined;
      let open = places.get(name);
      if (!open) {
        const made: Place = {
          store,
          key: name,
          ours,
          page: () => mark(host.options().code ?? ""),
          wish: "as it is",
          due: false,
          known: new Set(),
          mine: new Set(),
          unnamed: false,
          forget: false,
          leaving: false,
          failed: false,
          heard: (error) => heard(made, error),
        };
        open = made;
        places.set(name, open);
      }
      return open;
    }

    /** The reader's program as it is now. */
    const program = (): Program => ({
      language: model.language?.id ?? options.language,
      files: [{ name: "main", text: model.code }],
      input: model.installed("input")?.carried(),
      example: core.opened().example,
      // Foreign text stays foreign through the reader's edits, also across a visit (D115).
      provenance: model.provenance === "foreign" ? "foreign" : "reader",
    });

    /** The program on the screen. */
    const now = (): string => markOf(program());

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
    const settle = (open: Place) => (isOwed(open) ? bring(open) : open.writer);

    /** Empties the key, and gives what makes it `was` again. */
    async function empty(
      open: Place | undefined,
      was?: Wish,
    ): Promise<(() => Promise<void>) | undefined> {
      clearTimeout(saveTimer);
      pending = false;
      if (!open) return undefined;
      open.other = undefined;
      const taken = new Taken(was);
      open.wish = taken;
      changed();
      await bring(open);
      return async () => {
        taken.undone = true;
        await bring(open);
      };
    }

    /**
     * Reads the key of `next`; whether it holds a program, which is open then. Until it is there, what the reader
     * types belongs to the text they see. Nothing waits for the key before, whose store may never answer. Undefined
     * where another one was asked for since. `parts` are of the text that the key starts with if it holds none: on
     * their way they hold up that one.
     */
    async function move(
      next: Opened,
      asked = false,
      parts?: Promise<void>,
    ): Promise<boolean | undefined> {
      opening = next;
      const before = keyIn(core.opened());
      void flush();
      const found = await core.loadStored(true, asked);
      if (!found) await parts;
      if (opening !== next) return undefined;
      const left = place(before);
      opening = undefined;
      pending = false;
      if (left) void settle(left);
      return found;
    }

    /** Switches to `next`, which starts as `fallback` with `stdin` where nothing is kept of it yet. */
    async function start(
      next: Opened,
      fallback: string,
      stdin: string | undefined,
      asked: boolean,
    ): Promise<void> {
      const { example } = next;
      const open = place(keyIn(next));
      if (open)
        open.page = () => (stdin === undefined ? mark(fallback, undefined, example) : undefined);
      if ((await move(next, asked, exampleParts(model, example))) !== false) return;
      // Only a reader's edit saves it.
      core.fallback(fallback, asked, stdin, next);
      if (!open || open !== place()) return;
      const page = now();
      open.page = () => page;
      open.agreed = page;
      know(open, page);
    }

    async function keepThis(): Promise<void> {
      const open = place();
      if (!open?.other) return;
      open.other = undefined;
      // The reader has seen that it is there.
      const held = open.entry?.program && markOf(open.entry.program);
      if (held !== undefined) know(open, held);
      clearTimeout(saveTimer);
      pending = false;
      open.wish = held === now() ? "as it is" : program();
      open.agreed = now();
      changed();
      await settle(open);
    }

    async function showOther(options: { by?: By } = {}): Promise<boolean> {
      const { by } = own(options);
      const open = place();
      const other = open?.other;
      if (!open || !other) return false;
      await exampleParts(model, other.example);
      if (open.other !== other || open !== place()) return false;
      const input = model.installed("input");
      const here = {
        text: model.code,
        provenance: model.provenance,
        input: input?.carried() ?? {},
        example: core.opened().example,
      };
      swapping = true;
      try {
        const next = { ...core.opened(), example: other.example };
        if (!core.replace(other.text, by, other.provenance, next)) return false;
      } finally {
        swapping = false;
      }
      if (other.input !== undefined) input?.take(other.input);
      clearTimeout(saveTimer);
      pending = false;
      open.other = here;
      open.wish = program();
      changed();
      return true;
    }

    // A stored program is the reader's own only where its entry says so, by a key of its own; an
    // entry that says nothing is foreign, whichever store it came from (D115).
    core.source({
      rank: 1,
      keeps: true,
      async lookup(names, force) {
        const asked = opening;
        const next = asked ?? core.opened();
        const open = place(keyIn(next));
        if (!open) return undefined;
        // The undo of a Reset follows on the writer's last answer.
        while (open.writer) {
          await open.writer;
          await new Promise((resolve) => setTimeout(resolve));
        }
        // `refresh()`: no key opens, and what the playground starts with was looked up before.
        const newer = force && !asked;
        const unkept = wanted(open.wish);
        let program = newer || typeof unkept !== "object" ? undefined : unkept;
        let entry: Entry | undefined;
        // An edit that the store did not take is the newest there is of its key.
        if (!program) {
          try {
            entry = await look(open);
            program = entry.program;
            heard(open);
          } catch (error) {
            if (!newer) heard(open, error);
          }
        }
        if (program && names.has(program.language)) await exampleParts(model, exampleOf(program));
        // Another key was asked for since, or is open by now.
        if (opening !== asked || (!asked && open.key !== keyIn(core.opened()))) return undefined;
        const page = now();
        if (newer) {
          const same = !entry || !isNews(open, entry);
          if (same || pending || isOwed(open) || page !== open.agreed) return undefined;
        } else if (!asked) {
          know(open, page);
          // The page's own text, and nothing or nobody to say otherwise: what the store gives later may take its place.
          if (page === open.page() && model.provenance === "site") open.agreed = page;
        }
        if (!program || !names.has(program.language)) return undefined;
        const { files } = program;
        if (files[0]?.text === undefined) return undefined;
        offered = entry ? { open, program } : undefined;
        const { input, example, ...its } = versionOf(open, program);
        const rest = { ...its, newer, opened: { ...next, example } };
        if (!newer) return { ...rest, input };
        tellShared(open, program);
        // What the reader typed in a field stays where the entry says nothing of it.
        return input === undefined ? rest : { ...rest, input };
      },
      taken() {
        if (!offered) return;
        const { open, program } = offered;
        offered = undefined;
        know(open, markOf(program));
        open.agreed = now();
        know(open, open.agreed);
      },
      async open(id, code, { stdin, example }) {
        if (!place()) return undefined;
        const next = { id, example };
        await start(next, code, stdin, true);
        return keyIn(core.opened()) === keyIn(next);
      },
    });
    // The reader typed in a field: it is kept like an edit of the code.
    model.addEventListener("playground-input", edited);
    host.document.onCode((change) => {
      if (swapping) return;
      if (change.from === "editor" && change.by !== "foreign") edited();
      else pending = false;
    });
    host.onReset(() => {
      const open = place();
      const { other, wish } = open ?? {};
      const undo = empty(open, wish);
      if (!open || !other) return undo;
      // Two versions, and the reader has not chosen: what the store holds stays, and the undo asks again.
      return Promise.resolve(async () => {
        open.wish = wish as Wish;
        open.other = other;
        changed();
      });
    });
    // A pending save is not lost: it is written before the model goes, with the code the editor
    // had (`dispose()` keeps it).
    host.onDispose(() => {
      disposed = true;
      void flush();
      pageListeners?.();
    });
    watchPage();
    // What the reader typed before this file was there is an edit as any other.
    if (core.edited()) edited();
    host.onOptions((names) => {
      const now = host.options();
      if (names.has("storage")) {
        store = storageOf(now.storage);
        ours = typeof now.storage === "string";
        places = new Map();
        changed();
        pageListeners?.();
        pageListeners = undefined;
        watchPage();
      }
      if (names.has("storageKey")) {
        // The text on the screen is under the key before until the other's is there.
        core.reopen({ ...core.opened(), id: undefined, key: keyIn(core.opened()) });
        ownKey = keyOf(now.storageKey, now.id);
        void move({}).then((found) => {
          if (found === false) core.reopen({ example: core.opened().example });
        });
      }
    });

    return {
      get key() {
        return ownKey;
      },
      flush,
      async clearStored() {
        const open = place();
        if (open) {
          open.forget = true;
          open.entry = undefined;
        }
        await empty(open);
      },
      keepThis,
      showOther,
      async openKey(key, fallback, options = {}) {
        const { by, stdin } = own(options);
        // An example's key that the page made itself is the one that `open()` makes.
        const its = `${ownKey}:`;
        const at = ownKey && key.startsWith(its) ? { id: key.slice(its.length) } : { key };
        // Judged now: the store may answer long after the press.
        await start(key === ownKey ? {} : at, fallback, stdin, isReaderPress(by));
      },
    };
  },
});
