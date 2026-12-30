/**
 * What a page shares between its playgrounds (docs/plan.md D5, D12, D69): the
 * **engines**, per base and scope. The index, manifests, grammars, renderers
 * and frame documents are the package index's (./package-index.ts), one per base; a
 * registry adds one engine per package, made when first asked for. A package
 * and its alias are one entry in the package index, so they share an engine.
 *
 * One engine runs the code of every playground of its package in its
 * registry, and its workers keep what that code leaves in them: playgrounds
 * whose authors do not trust each other must not share one. A registry is per
 * base, scope (D63), remote (D93: an engine's workers run where its registry's
 * remote says) and choice of variants (D160). Whoever gets a package's engine holds it from that
 * moment (`Registry.hold`), and an engine nobody holds is stopped after a grace period. One opened
 * under a `sandbox` setting that `configure()` has since made stricter is given to nobody new, and
 * stops as soon as nobody holds it (D226).
 *
 * Internal to the kernel (D111): a page reaches an engine only through a `Connection`
 * (`connection.ts`).
 */
import {
  IndexReader,
  type PackageEntry,
  indexReader,
  defaultBase,
  releaseFrames,
  useRendererGate,
} from "./package-index.ts";
import { PlaygroundError } from "../protocol/error.ts";
import { freeze, own } from "../protocol/freeze.ts";
import type { Manifest } from "../protocol/index.ts";
import { mintAutorun } from "./admit.ts";
import type { FrameOpener } from "../sandbox/switch.ts";
import {
  asStrict,
  fetchOf,
  onConfigure,
  type RemoteSettings,
  sandboxSettings,
  siteVariants,
} from "./config.ts";
import { type Ahead, type EngineCode, EngineHandle } from "./engine/handle.ts";
import { ENGINE_CODE } from "./engine/load.ts";
import { frameSource } from "./frames.ts";
import { whyNotLoaded } from "../data/not-loaded.ts";
import { type Allowed, allowedBy, type Isolation } from "./engine/requirements.ts";
import {
  autorunGate as gate,
  framesReachOut,
  isolationRefused,
  networkHooks,
  openIsolated,
  rendererAllowed,
  rendererHooks,
  wasmRendererFrame,
  unaskedRefused,
} from "./switches.ts";
import type { PageHost } from "../sandbox/switch.ts";

useRendererGate(rendererAllowed, wasmRendererFrame);

/** The remote's launcher, loaded on the first worker that goes to the remote (D93). */
const REMOTE_LAUNCH = Object.freeze({ load: () => import("./launch-remote.ts") });

/**
 * What a switch's page side may use of the kernel: the frames, nothing else (D119). Opening one
 * is the engine's code, loaded by then (D141).
 */
const host: PageHost = {
  frameSource: async (kind, variant) => frameSource(kind, await releaseFrames(), variant),
  openFrame: async (url, options) => (await ENGINE_CODE.load()).openFrame(url, options),
  openInlineFrame: async (html, options) =>
    (await ENGINE_CODE.load()).openInlineFrame(html, options),
  autorunBy: mintAutorun,
};

/** The autorun switch's rules for a playground that carries the mark, or none when the site turned autorun off (D123). */
export const autorunGate = (): ReturnType<typeof gate> => gate(host);

/**
 * How an engine of the site's own code gets a frame whose workers share memory (D160): refused by the
 * page's settings, else tried in a frame that is closed again. Foreign code's registry gives none.
 */
const ISOLATION: Isolation = Object.freeze({
  refused: () => isolationRefused(),
  probe: () =>
    openIsolated(host, "wasm").then(
      (launcher) => {
        launcher.close();
        return undefined;
      },
      (error: unknown) => (error instanceof Error ? error.message : String(error)),
    ),
});

/**
 * `manifest` with no file lazy (D189): a start fetches them all. For a package from elsewhere: which
 * lazy files a program asks for would tell the server that holds them, its author's, of the reader's text.
 */
const withNoneLazy = (manifest: Manifest): Manifest =>
  freeze({
    ...manifest,
    workers: manifest.workers.map((w) => ({
      ...w,
      variants: w.variants.map((v) => ({
        ...v,
        files: v.files.map(({ lazy: _, ...file }) => file),
      })),
    })),
  });

/** The engines that asked the site's remote for a worker and have not stopped since. */
const onRemote = new Set<EngineHandle>();

/**
 * A page that leaves for the back/forward cache must not hold a socket open: engines that use the
 * remote stop, and the reader's next Run starts them again (4001 `hidden`).
 */
const stopRemote = (): void => {
  for (const engine of [...onRemote]) if (engine.remoteWorkers.length > 0) engine.close();
};

/** What ends each kept engine that nobody holds, if the page's `sandbox` got stricter than the one it runs under. */
const settling = new Set<() => void>();

/** After a `configure()`: an engine that the next playground may not be given waits for nobody (D226). */
const settle = (): void => {
  for (const one of [...settling]) one();
};

/** A package as a registry knows it: the package index's entry and its engine, made when first read. */
export interface Language extends PackageEntry {
  /** The package's engine, made on first read (this registry's scope); its code loads at its first start (D141). */
  readonly engine: EngineHandle;
  /**
   * The reader agreed that code goes to this registry's remote (the connection calls this after a
   * press through an element that names the host, D115): the engine may then start workers
   * there, and each playground's text goes once the reader turned to it (`agrees`). In a registry
   * of foreign code the agreement is for the document with hash `hash`
   * alone, and a replaced text asks again. The site's own `sandbox.consent: "site"` needs no
   * call, and never covers foreign code. Nothing without a remote. `check`: they agreed to have the
   * code checked there, not run (`agreedToRun`); of a foreign text the connection keeps that.
   */
  allowRemote(hash?: string, check?: boolean): void;
  /** The reader, in one of the language's playgrounds, or the site agreed that page code goes to the remote. Never for foreign code. */
  readonly agreed: boolean;
  /** Whether that covers more than checks: the site agreed, or the reader to a run, in one of the playgrounds. */
  readonly agreedToRun: boolean;
  /**
   * Whether every text of a page's playground may go to the remote: by the site's agreement, or by
   * the reader's once they `turned` to the playground (D249).
   */
  agrees(turned: boolean): boolean;
  /**
   * The site's autorun sends the page's text kept under `key` (`admissionKey`) to the remote
   * (D109 row 4, D123): that text may go there without the reader's agreement, and
   * every other page text is weighed by its key (`weighs`). Forgotten when the engine
   * stops, and by the function returned, for a start that failed: it forgets a key this call
   * added, never one kept before. Nothing in a registry of foreign code.
   */
  autoran(key: string): () => void;
  /**
   * Whether a text of a page's playground must be weighed by its key before it goes toward the
   * remote: another text went there, by an autorun or by the reader's agreement in another
   * playground, and nothing covers all of this one's (`agrees`).
   */
  weighs(turned: boolean): boolean;
  /**
   * With `hash`: whether that text alone was agreed to (an autorun's key lets its own text be
   * told there, and the connection lets only the autorun's own reason run it). Without: whether a
   * worker may start there now. In a page's registry the reader or the site agreed for the
   * language; else every text the engine holds was agreed to (`holds`), so that a start there replays no other.
   */
  remoteAllowed(hash?: string): boolean;
  /** The engine holds a document's text, kept under `key`; undefined: no longer (D115). */
  holds(uri: string, key: string | undefined): void;
  /**
   * A value kept for the engine until it stops (the language-server clients, D85): made by
   * `make` on first ask, closed by `close` when the engine goes idle.
   */
  shared<T>(key: string, make: () => T, close?: (value: T) => void): T;
  /** Forgets what `shared` kept under `key`, if it is still `value` (a start that failed is made again). */
  unshare(key: string, value: unknown): void;
}

export interface RegistryOptions {
  /** The package index to use (default: a new one; `registry()` passes the page's, shared by every scope of a base). */
  packages?: IndexReader;
  /** How long an engine nobody holds lives on, in ms (default 30 s): a redraw that re-attaches keeps it. */
  releaseAfterMs?: number;
  /**
   * The registry of foreign code (D105): its engines run at the default sandbox, with no
   * network, whatever the page's `sandbox.network` lists. `Registry.foreign()` makes it.
   */
  foreign?: boolean;
  /** The site's remote this registry's engines may use (D93), as `chooseRemote` found it. */
  remote?: RemoteSettings;
  /** Which variants its playgrounds chose (D160); absent: what the site's setting says at the first start. */
  variants?: Allowed | undefined;
}

/** A package's engine in a registry, and who holds it. */
interface Kept {
  /** The package index's entry it was made from. */
  readonly entry: PackageEntry;
  readonly language: Language;
  /** Whether the page's `sandbox` got stricter since the engine first opened a frame or the remote. */
  readonly outgrown: () => boolean;
  /** Ends it if it is outgrown and nobody holds it. */
  readonly settle: () => void;
  holders: number;
  /** Stops it, unless somebody holds it before. */
  dropping?: ReturnType<typeof setTimeout>;
}

/** A package's engine for one holder: `release` lets it go, once. */
export interface Held {
  readonly language: Language;
  release(): void;
}

export class Registry {
  readonly packages: IndexReader;
  /** Each package by id. */
  readonly #kept = new Map<string, Kept>();
  readonly #releaseAfterMs: number;
  readonly #isForeign: boolean;
  readonly #remote: RemoteSettings | undefined;
  readonly #variants: Allowed | undefined;

  constructor(base: string | URL, options: RegistryOptions = {}) {
    // Only what the caller gave: a `remote` on `Object.prototype` is no remote of this registry.
    const { packages, releaseAfterMs, foreign, remote, variants } = own(options);
    this.packages = packages ?? new IndexReader(base);
    this.#releaseAfterMs = releaseAfterMs ?? 30_000;
    this.#isForeign = foreign === true;
    this.#remote = remote;
    this.#variants = variants;
  }

  /**
   * A registry of its own for code that came from elsewhere (D105, D115): the same package index, but
   * its engines open the default frames (no network), and nothing else shares them. A foreign
   * document may go to the site's remote after the blocking question, in this session of its own;
   * a foreign package never does (`remote: false`).
   */
  foreign(options: { remote?: boolean } = {}): Registry {
    return new Registry(this.packages.base, {
      packages: this.packages,
      releaseAfterMs: this.#releaseAfterMs,
      foreign: true,
      variants: this.#variants,
      ...(this.#remote && own(options).remote !== false ? { remote: this.#remote } : {}),
    });
  }

  /**
   * The engine of a package (an id or an alias), held for a playground as it is given: one per
   * package, made when it is first asked for. Once its last holder lets go, it is stopped (its frame
   * and workers end) and dropped, after the grace period (D63).
   *
   * Made again, for this holder and the later ones, where the one there is may not be theirs: it
   * comes from an entry the package index no longer gives (read before `configure()` pinned or listed
   * its directory; it never started, since those settings freeze as the first engine starts), or it
   * runs under a wider `sandbox` than the page's now. Who holds that one keeps it, and it stops with
   * its last holder, with no grace period: at once, where nobody holds it as `configure()` is called.
   */
  async hold(name: string): Promise<Held> {
    const entry = await this.packages.language(name);
    // Nothing waits from here on: to get the engine and to hold it is one act.
    const { id } = entry.manifest;
    let kept = this.#kept.get(id);
    if (kept && (kept.entry !== entry || kept.outgrown())) {
      if (kept.entry !== entry) kept.language.engine.replaced();
      this.#kept.delete(id);
      if (kept.holders === 0) this.#end(id, kept);
      kept = undefined;
    }
    if (!kept) {
      const made: Kept = {
        entry,
        ...this.#make(entry, () => {
          // It opened something: a `configure()` may leave it behind. The same function again is no second listener.
          settling.add(made.settle);
          onConfigure(settle);
        }),
        holders: 0,
        settle: () => {
          if (made.holders === 0 && made.outgrown()) this.#end(id, made);
        },
      };
      this.#kept.set(id, made);
      kept = made;
    }
    const mine = kept;
    clearTimeout(mine.dropping);
    mine.holders++;
    let held = true;
    return {
      language: mine.language,
      release: () => {
        if (!held) return;
        held = false;
        if (--mine.holders > 0) return;
        // Nobody can be given it again: another took its place, or the page's `sandbox` is stricter than it.
        if (this.#kept.get(id) !== mine || mine.outgrown()) return this.#end(id, mine);
        mine.dropping = setTimeout(() => this.#end(id, mine), this.#releaseAfterMs);
      },
    };
  }

  /** Stops `kept`, and forgets it if it is the one kept under `id`. */
  #end(id: string, kept: Kept): void {
    if (this.#kept.get(id) === kept) this.#kept.delete(id);
    clearTimeout(kept.dropping);
    settling.delete(kept.settle);
    kept.language.engine.close();
  }

  /**
   * Refuses to start an engine from `entry` unless the package index still gives it, or an entry of the
   * same build and provenance: a playground that read its package before `configure()` pinned
   * the directory starts nothing from that read (D88, D109 row 19). Asked as an engine opens its
   * first frame or remote, after the settings froze.
   */
  async #current(entry: PackageEntry): Promise<void> {
    const now = await this.packages.language(entry.manifest.id);
    if (now === entry) return;
    if (now.build !== undefined && now.build === entry.build && now.provenance === entry.provenance)
      return;
    throw new PlaygroundError(
      "integrity",
      `${entry.manifest.name} was read before configure() pinned or listed its directory, and the directory now gives another build: nothing starts from the first read`,
      { url: entry.root.href },
    );
  }

  /** `opens` is called as the engine opens its first frame, or first asks the remote, since it was idle. */
  #make(entry: PackageEntry, opens: () => void): Pick<Kept, "language" | "outgrown"> {
    const { manifest, base } = entry;
    // The directory that lists the package: its blobs (D88). Its frames are never read.
    const { blobs } = entry.index;
    const root = new URL(".", entry.root);
    const files = {
      manifest: entry.provenance === "foreign" ? withNoneLazy(manifest) : manifest,
      base,
      // Asked at each file: `configure` may list the directory after this.
      fetch: (url: URL, init?: RequestInit) => (fetchOf(entry.root) ?? fetch)(url, init),
      ...(blobs === undefined ? {} : { blobs: new URL(blobs, root) }),
    };
    let engine: EngineHandle | undefined;
    /** The page's `sandbox` as the engine first opened a frame or asked the remote: the widest it runs under. */
    let openedUnder: ReturnType<typeof sandboxSettings> | undefined;
    const opening = (): void => {
      if (openedUnder !== undefined) return;
      openedUnder = sandboxSettings();
      opens();
    };
    let remoteAgreed = false;
    let runAgreed = false;
    /** The foreign texts the reader agreed to send; in the page's registry, the texts an autorun sent. */
    const agreedTo = new Set<string>();
    /** The key of each text the engine holds, by document. */
    const held = new Map<string, string>();
    const isForeign = this.#isForeign;
    /** The playgrounds' own choice, else the site's as it is now: it freezes before the engine is made. */
    const variants = (): Allowed | undefined => {
      const site = this.#variants ? undefined : siteVariants(manifest);
      if (site === undefined) return this.#variants;
      const said = JSON.stringify({ [site.name]: site.option });
      return allowedBy(manifest, site.option, `configure({ variants: ${said} })`);
    };
    /** The site agreed for its readers, and for every page text (never for foreign code). */
    const siteAgreed = (): boolean => !isForeign && sandboxSettings().consent === "site";
    const agrees = (turned: boolean): boolean => siteAgreed() || (remoteAgreed && turned);
    const remoteAllowed = (hash?: string): boolean =>
      hash === undefined
        ? agrees(true) ||
          (agreedTo.size > 0 && [...held.values()].every((key) => agreedTo.has(key)))
        : agreedTo.has(hash);
    const remote = this.#remote;
    const shared = new Map<
      string,
      { value: unknown; close?: ((value: never) => void) | undefined }
    >();
    const made = (): EngineHandle => {
      if (!engine) {
        const e = new EngineHandle({
          ...files,
          variants,
          foreign: isForeign,
          ...(isForeign ? {} : { isolation: ISOLATION }),
          ...(remote
            ? {
                remote: {
                  name: remote.name,
                  host: remote.host,
                  prefer: remote.prefer,
                  roles: remote.roles,
                },
              }
            : {}),
          refused: unaskedRefused,
          make: (code, ahead) => engineOf(code, ahead),
        });
        // What was kept for the engine goes with it: the next activation makes it again.
        e.onState((state) => {
          if (state.kind !== "idle") return;
          openedUnder = undefined;
          onRemote.delete(e);
          held.clear();
          // An autorun's text went to workers that stopped: the next start asks again.
          if (!isForeign) agreedTo.clear();
          const kept = [...shared.values()];
          shared.clear();
          for (const { value, close } of kept) close?.(value as never);
        });
        engine = e;
      }
      return engine;
    };
    /** The engine, once its code is here (`EngineHandle`). */
    const engineOf = ({ Engine, openFrame, openInlineFrame }: EngineCode, ahead?: Ahead) =>
      new Engine({
        ...files,
        ahead,
        variants: variants(),
        foreign: isForeign,
        network: !isForeign && framesReachOut(),
        ...(isForeign ? {} : { isolation: ISOLATION }),
        launch: async (policy, isolated) => {
          opening();
          await this.#current(entry);
          // Whatever the engine asks: foreign code has the default's frames and no other (D160).
          if (isolated && isForeign)
            throw new Error("foreign code never runs in an isolated frame");
          // The elements' own frame documents, whatever directory lists the package (D68).
          const byDefault: FrameOpener = async (kind) => {
            const source = await frameSource(kind, await releaseFrames());
            return Object.hasOwn(source, "url")
              ? openFrame((source as { url: string }).url, { policy: kind })
              : openInlineFrame((source as { srcdoc: string }).srcdoc, { policy: kind });
          };
          // Foreign code runs at the default: no network, whatever the page lists (D105).
          if (isForeign) return byDefault(policy);
          // The page's switches (D119); one that cannot load fails the start.
          // A switch that cannot load stops the start, never runs it without (D119).
          await rendererHooks();
          const { launcher } = await networkHooks(host);
          if (isolated) return openIsolated(host, policy);
          return (launcher ? launcher(byDefault) : byDefault)(policy);
        },
        ...(remote
          ? {
              remote: {
                name: remote.name,
                host: remote.host,
                prefer: remote.prefer,
                roles: remote.roles,
                // Nobody pressed anything for an engine started ahead: none opens the remote (D175).
                allowed: () => !made().waits && remoteAllowed(),
                launcher: async () => {
                  opening();
                  onRemote.add(made());
                  // The same function again is no second listener.
                  globalThis.addEventListener?.("pagehide", stopRemote);
                  await this.#current(entry);
                  // The remote holds a build, named by the hash of the manifest the page read.
                  if (entry.build === undefined)
                    throw new PlaygroundError(
                      "remote-unavailable",
                      `the build of ${manifest.name} is unknown, so no remote can be asked for it: this page has no crypto.subtle (use https) and index.json pins no hash`,
                    );
                  const { remoteLauncher } = await REMOTE_LAUNCH.load().catch(
                    async (cause: unknown) => {
                      throw await whyNotLoaded("the code that calls a remote", cause);
                    },
                  );
                  return remoteLauncher(remote, {
                    package: { id: manifest.id, build: entry.build },
                    startMs: (worker) =>
                      manifest.workers.find((w) => w.id === worker)?.remote?.startMs,
                    onQueued: (place) => made().noteQueued(place),
                  });
                },
              },
            }
          : {}),
      });
    const language: Language = {
      ...entry,
      get engine(): EngineHandle {
        return made();
      },
      allowRemote: (hash, check = false) => {
        if (isForeign) {
          if (hash !== undefined) agreedTo.add(hash);
          return;
        }
        remoteAgreed = true;
        runAgreed ||= !check;
      },
      get agreed(): boolean {
        return agrees(true);
      },
      get agreedToRun(): boolean {
        return siteAgreed() || runAgreed;
      },
      agrees,
      autoran: (key) => {
        if (isForeign || agreedTo.has(key)) return () => {};
        agreedTo.add(key);
        return () => void agreedTo.delete(key);
      },
      weighs: (turned) => !isForeign && (remoteAgreed || agreedTo.size > 0) && !agrees(turned),
      remoteAllowed,
      holds: (uri, key) => {
        if (key === undefined) held.delete(uri);
        else held.set(uri, key);
      },
      shared: <T>(key: string, make: () => T, close?: (value: T) => void): T => {
        const kept = shared.get(key);
        if (kept) return kept.value as T;
        const value = make();
        shared.set(key, { value, close: close as ((value: never) => void) | undefined });
        return value;
      },
      unshare: (key, value) => {
        if (shared.get(key)?.value === value) shared.delete(key);
      },
    };
    return {
      language,
      // Foreign code runs at the default, whatever the page sets.
      outgrown: () =>
        !isForeign && openedUnder !== undefined && !asStrict(openedUnder, sandboxSettings()),
    };
  }
}

const registries = new Map<string, Registry>();

/**
 * The page's registry for `base` (default: `defaultBase()`), `scope`
 * (default none), `remote` (default none) and `variants` (default: the site's setting): one for
 * each four, shared. Playgrounds share an engine only within a scope (D63), a remote (D93) and a
 * choice of variants (D160): the site's, or their own that leaves the same ones, however it says
 * so. One of their own that equals the site's is another, since the site's may still change.
 */
export function registry(
  base: string | URL = defaultBase(),
  scope = "",
  remote?: RemoteSettings,
  variants?: Allowed,
): Registry {
  // A choice that leaves nothing is named by its words: each playground is told of its own.
  const own = variants && (variants.indices.join() || variants.said);
  // A remote is part of the key: playgrounds that send code to different places share no engine.
  const key = [base, scope, remote?.name ?? "", own ?? ""].map(String).join("\u0000");
  let r = registries.get(key);
  if (!r) {
    r = new Registry(base, {
      packages: indexReader(base),
      variants,
      ...(remote ? { remote } : {}),
    });
    registries.set(key, r);
  }
  return r;
}
