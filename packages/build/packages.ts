/**
 * The packages of a built playgrounds directory, driven under Node.js by the build of a site's pages
 * (`pages.ts`): a language's package found by its id or an alias, its directory with its worker files
 * in place (unpacked from `blobs/` if the directory has them, D68), and its workers, started once
 * with `startPackage` (D155) and kept until `close`, once more for each choice of variants that a
 * playground makes (`variant`, D160). One package does one job at a time, and several
 * packages work side by side (`turn`, D195). Not an npm entry.
 */
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { availableParallelism, tmpdir } from "node:os";
import { join } from "node:path";
import {
  type PackageClient,
  type RemoteOptions,
  type StartFeatures,
  type StartOptions,
  startPackage,
} from "../conformance/index.ts";
import { filesThatSpeak } from "../data/locale-chain.ts";
import { titledIn } from "../data/titles.ts";
import { type VariantOption, variantsLeft } from "../data/variant.ts";
import {
  formatIssues,
  l10nFile,
  type Manifest,
  manifestSchema,
  PlaygroundError,
  type Role,
  validate,
  variantCount,
} from "../protocol/index.ts";
import { materialize } from "./blobs.ts";
import { quoted } from "./page.ts";

/** A playground the build cannot run as the page wrote it: the build fails with it. */
export class PageError extends Error {
  override name = "PageError";
}

/**
 * A language the directory has no package for, or a package whose workers do not start here: its
 * playgrounds are left as they are, and the build says so.
 */
export class NoWorkers extends Error {
  override name = "NoWorkers";
}

/** What the build of a page's playgrounds says. */
export interface Hears {
  /** Something the site's author should know; the build goes on. */
  warn(message: string): void;
  /** What is wrong with the page: the build fails once every page is done. */
  fail(message: string): void;
  /** The playground `name` is left as it is: `why` it does not run here. */
  leave(name: string, why: string): void;
  /** The playground `name` ran, and was held to what its page says. */
  ran(name: string): void;
  /** The playground `name` is not run, as its page asks (`untested`). */
  untested(name: string): void;
  /** The playground `name` got the states of its proof (D199). */
  stated(name: string): void;
}

/** What `work` gives for the playground `name`; undefined once `hears` was told why it gives nothing. */
export async function hearing<T>(
  name: string,
  hears: Partial<Hears>,
  work: () => Promise<T>,
): Promise<T | undefined> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof NoWorkers) hears.leave?.(name, error.message);
    else if (error instanceof PageError) hears.fail?.(`${name}: ${error.message}`);
    else throw error;
    return undefined;
  }
}

/** Keeps what is said until `say`, so that work side by side is heard in one order. */
export function held(hears: Partial<Hears>): Hears & { say(): void } {
  const said: (() => void)[] = [];
  return {
    warn: (message) => said.push(() => hears.warn?.(message)),
    fail: (message) => said.push(() => hears.fail?.(message)),
    leave: (name, why) => said.push(() => hears.leave?.(name, why)),
    ran: (name) => said.push(() => hears.ran?.(name)),
    untested: (name) => said.push(() => hears.untested?.(name)),
    stated: (name) => said.push(() => hears.stated?.(name)),
    say: () => {
      for (const one of said.splice(0)) one();
    },
  };
}

/**
 * What `work` gives for each item, all of them under way at once. `hears` is told what each said
 * in the order of the items, whichever ends first.
 */
export async function inOrder<T, R>(
  items: readonly T[],
  hears: Partial<Hears>,
  work: (item: T, hears: Hears) => Promise<R>,
): Promise<R[]> {
  const own = items.map(() => held(hears));
  const results = await Promise.all(items.map((item, i) => work(item, own[i] as Hears)));
  for (const { say } of own) say();
  return results;
}

/** A package of the directory's `index.json`. */
export interface Entry {
  id: string;
  aliases: string[];
  path: string;
  /** The files of titles that `paidia site --titles` made, by language (D205). */
  l10n?: Record<string, { path: string }>;
}

/** Whose packages, and how their workers start. */
export interface PackagesOptions {
  /** The built playgrounds directory. */
  playgrounds: string;
  /** How long the workers may take to start, in ms. */
  timeoutMs: number;
  /** The remote that runs the packages it holds; the others run in this process. */
  remote?: RemoteOptions | undefined;
  /** The host features they are named (none by default). */
  features?: StartFeatures;
  /** The roles whose workers start (by default every role). */
  roles?: readonly Role[] | undefined;
  /** How many packages work at the same time (default: one less than the processor's cores, 1 to 4). */
  jobs?: number | undefined;
}

/** Whether a start failed because the remote holds no engine of the package's build. */
const isNotHeld = (error: unknown): boolean =>
  error instanceof PlaygroundError &&
  error.code === "remote-refused" &&
  error.message.includes("unknown-build");

/** Why a package's workers do not start, and what to do where a remote would run them. */
function whyNot({ id }: Entry, error: unknown, remote: boolean): string {
  const code = error instanceof PlaygroundError ? error.code : undefined;
  if (code === "remote-unavailable")
    return remote
      ? `${id} runs only on a remote, and the one given holds no engine of this build of it`
      : `${id} runs only on a remote: --engines or --remote (\`remote\`) names one`;
  const said = error instanceof Error ? error.message : String(error);
  return `the workers of ${id} do not start here: ${said}`;
}

/** What the workers of a package are kept by: its id, and the choice of variants they were started for. */
const clientKey = (id: string, option: VariantOption) => JSON.stringify([id, option]);

export class Packages {
  readonly #playgrounds: string;
  readonly #start: StartOptions;
  readonly #remote: RemoteOptions | undefined;
  #index: Promise<Entry[]> | undefined;
  readonly #manifests = new Map<string, Promise<Manifest>>();
  readonly #clients = new Map<string, Promise<PackageClient>>();
  /** What is said of each package that did not start by its first variant, by its id. */
  readonly fallbacks = new Map<string, string>();
  /** Packages unpacked from `blobs/` for the workers, removed by `close`. */
  readonly #unpacked: string[] = [];
  /** The last job of each package, by its id. */
  readonly #last = new Map<string, Promise<unknown>>();
  /** How many more packages may work now, and the jobs that wait for one that does. */
  #free: number;
  readonly #waiting: (() => void)[] = [];

  constructor({ playgrounds, timeoutMs, remote, features, roles, jobs }: PackagesOptions) {
    this.#playgrounds = playgrounds;
    this.#start = { timeoutMs, ...(features ? { features } : {}), ...(roles ? { roles } : {}) };
    this.#remote = remote;
    this.#free = jobs ?? Math.max(1, Math.min(4, availableParallelism() - 1));
  }

  /** The package of `language` (its id or an alias), or undefined. */
  async find(language: string): Promise<Entry | undefined> {
    this.#index ??= readFile(join(this.#playgrounds, "index.json"), "utf8").then(
      (text) => (JSON.parse(text) as { packages: Entry[] }).packages,
    );
    return (await this.#index).find((p) => p.id === language || p.aliases.includes(language));
  }

  /** The package of `language`; without one it throws `NoWorkers`. */
  async entry(language: string): Promise<Entry> {
    const entry = await this.find(language);
    if (!entry) throw new NoWorkers(`the playgrounds have no package for ${quoted(language)}`);
    return entry;
  }

  /** The first of `languages` that another package runs than `entry` (an alias is its package, D92). */
  async stranger(entry: Entry, languages: readonly string[]): Promise<string | undefined> {
    for (const language of languages)
      if ((await this.find(language))?.id !== entry.id) return language;
    return undefined;
  }

  /** The manifest of a language's package, if there is one. */
  async manifestOf(language: string): Promise<Manifest | undefined> {
    const entry = await this.find(language);
    return entry && this.manifest(entry);
  }

  /** The package's manifest, as its file says: no worker starts for it. */
  manifest(entry: Entry): Promise<Manifest> {
    let manifest = this.#manifests.get(entry.id);
    if (!manifest) {
      const path = join(this.#playgrounds, entry.path, "manifest.json");
      manifest = readFile(path, "utf8").then((text) => {
        const read = validate(manifestSchema, JSON.parse(text));
        if (!read.ok) throw new Error(`${path}: ${formatIssues(read.issues)}`);
        return read.value;
      });
      this.#manifests.set(entry.id, manifest);
    }
    return manifest;
  }

  /** The manifest with its titles in the language of a page (D205), as the page's elements show them. */
  async titled(entry: Entry, lang: string): Promise<Manifest> {
    const manifest = await this.manifest(entry);
    const from = entry.l10n ? "" : entry.path;
    const files = filesThatSpeak<{ path: string }>(entry.l10n ?? manifest.l10n ?? {}, lang);
    // Of the directory's own the first has all that it has for the language, as on a page.
    const read = files.slice(0, entry.l10n ? 1 : undefined).map(async ({ $lang, path }) => {
      const file = join(this.#playgrounds, from, path);
      const titles = validate(l10nFile, JSON.parse(await readFile(file, "utf8")));
      if (!titles.ok) throw new Error(`${file}: ${formatIssues(titles.issues)}`);
      return [$lang, titles.value] as const;
    });
    return titledIn(manifest, lang, [Object.fromEntries(await Promise.all(read))]);
  }

  /** The package's directory with its worker files in place: the package's own, or unpacked from `blobs/`. */
  async #directory(entry: Entry): Promise<string> {
    const index = JSON.parse(await readFile(join(this.#playgrounds, "index.json"), "utf8")) as {
      blobs?: string;
    };
    if (index.blobs === undefined) return join(this.#playgrounds, entry.path);
    const target = await mkdtemp(join(tmpdir(), "paidia-package-"));
    this.#unpacked.push(target);
    await materialize(this.#playgrounds, entry.path, target);
    return target;
  }

  /**
   * Starts the package's workers: through the remote if it holds them, else in this process, by the first
   * variant that `option` leaves and that starts. What `option` leaves is the browser's, so a remote takes it
   * only where nothing is left, as on a page.
   */
  async #launch(entry: Entry, option: VariantOption): Promise<PackageClient> {
    const dir = await this.#directory(entry);
    const manifest = await this.manifest(entry);
    // A package that runs only on a remote has no variant to leave out.
    const left =
      option === "auto" || manifest.workers.every((w) => w.variants.length === 0)
        ? undefined
        : variantsLeft(manifest, option);
    const remote = this.#remote;
    if (remote && !left?.length)
      try {
        return await startPackage(dir, { ...this.#start, remote });
      } catch (error) {
        if (!isNotHeld(error)) throw error;
      }
    if (!left) return this.#told(entry, 0, await startPackage(dir, this.#start));
    let why: unknown;
    for (const variant of left)
      try {
        const started = await startPackage(dir, { ...this.#start, variant });
        return this.#told(entry, left[0] ?? 0, started);
      } catch (error) {
        why ??= error;
      }
    throw (
      why ??
      new PageError(
        `its variant ${quoted(typeof option === "string" ? option : option.join(" "))} leaves none of the ${variantCount(manifest)} variants of ${entry.id}, so nothing runs it on the page either`,
      )
    );
  }

  /** `started`, once what is to be said of it is kept: that it is not the variant `first`. */
  #told(entry: Entry, first: number, started: PackageClient): PackageClient {
    const { variant, manifest } = started;
    if (variant > first)
      this.fallbacks.set(
        entry.id,
        `its variant ${variant + 1} of ${variantCount(manifest)} ran here, not ${first === 0 ? "the first" : `variant ${first + 1}`}, which does not start under Node.js`,
      );
    return started;
  }

  /**
   * The package's workers for what `option` leaves of its variants, started once and kept until `close` or
   * `drop`. Rejects with `NoWorkers` if they do not start, which is not tried again, and with a `PageError` if
   * the option leaves no variant.
   */
  start(entry: Entry, option: VariantOption = "auto"): Promise<PackageClient> {
    const key = clientKey(entry.id, option);
    let client = this.#clients.get(key);
    if (!client) {
      client = this.#launch(entry, option).catch((error: unknown) => {
        if (error instanceof PageError) throw error;
        throw new NoWorkers(whyNot(entry, error, this.#remote !== undefined));
      });
      this.#clients.set(key, client);
    }
    return client;
  }

  /** Stops the workers that `start` gave and forgets them: workers that failed or timed out are not used again. */
  drop(id: string, option: VariantOption = "auto"): void {
    const key = clientKey(id, option);
    const client = this.#clients.get(key);
    this.#clients.delete(key);
    void client?.then((c) => c.close()).catch(() => {});
  }

  /**
   * Does `job` when it is the package's turn: after the package's earlier jobs, in the order they
   * were given, and while fewer than `jobs` packages work. A job must not wait for another turn.
   */
  turn<T>(id: string, job: () => Promise<T>): Promise<T> {
    const done = (this.#last.get(id) ?? Promise.resolve()).then(async () => {
      if (this.#free > 0) this.#free--;
      else await new Promise<void>((go) => this.#waiting.push(go));
      try {
        return await job();
      } finally {
        // The place goes to the job that has waited longest.
        const next = this.#waiting.shift();
        if (next) next();
        else this.#free++;
      }
    });
    this.#last.set(
      id,
      done.catch(() => {}),
    );
    return done;
  }

  async close(): Promise<void> {
    const clients = [...this.#clients.values()];
    this.#clients.clear();
    await Promise.all(clients.map((c) => c.then((x) => x.close()).catch(() => {})));
    for (const dir of this.#unpacked.splice(0)) await rm(dir, { recursive: true, force: true });
  }
}
