/**
 * The packages of a built playgrounds directory, driven under Node.js by a build step
 * (`precompute`, `annotate`): a language's package found by its id or an alias, its directory with
 * its worker files in place (unpacked from `blobs/` if the directory has them, D68), and its
 * workers, started once with `startPackage` (D155) and kept until `close`. Not an npm entry.
 */
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type PackageClient,
  type RemoteOptions,
  type StartFeatures,
  startPackage,
} from "../conformance/index.ts";
import { formatIssues, type Manifest, manifestSchema, validate } from "../protocol/index.ts";
import { materialize } from "./blobs.ts";

/** A playground the build cannot run as the page wrote it: the build fails with it. */
export class PrecomputeError extends Error {
  override name = "PrecomputeError";
}

/** A package of the directory's `index.json`. */
export interface Entry {
  id: string;
  aliases: string[];
  path: string;
}

/** Whose packages, and how their workers start. */
export interface PackagesOptions {
  /** The built playgrounds directory. */
  playgrounds: string;
  /** How long the workers may take to start, in ms. */
  timeoutMs: number;
  /** The remote they run through, instead of in this process. */
  remote?: RemoteOptions;
  /** The host features they are named (none by default). */
  features?: StartFeatures;
}

export class Packages {
  readonly #playgrounds: string;
  readonly #start: Pick<PackagesOptions, "features" | "remote" | "timeoutMs">;
  #index: Promise<Entry[]> | undefined;
  readonly #clients = new Map<string, Promise<PackageClient>>();
  /** Packages unpacked from `blobs/` for the workers, removed by `close`. */
  readonly #unpacked: string[] = [];

  constructor({ playgrounds, timeoutMs, remote, features }: PackagesOptions) {
    this.#playgrounds = playgrounds;
    this.#start = { timeoutMs, ...(remote ? { remote } : {}), ...(features ? { features } : {}) };
  }

  /** The package of `language` (its id or an alias), or undefined. */
  async entry(language: string): Promise<Entry | undefined> {
    this.#index ??= readFile(join(this.#playgrounds, "index.json"), "utf8").then(
      (text) => (JSON.parse(text) as { packages: Entry[] }).packages,
    );
    return (await this.#index).find((p) => p.id === language || p.aliases.includes(language));
  }

  /** The first of `languages` that another package runs than `entry` (an alias is its package, D92). */
  async stranger(entry: Entry, languages: readonly string[]): Promise<string | undefined> {
    for (const language of languages)
      if ((await this.entry(language))?.id !== entry.id) return language;
    return undefined;
  }

  /** The package's manifest, as its file says: no worker starts for it. */
  async manifest(entry: Entry): Promise<Manifest> {
    const path = join(this.#playgrounds, entry.path, "manifest.json");
    const read = validate(manifestSchema, JSON.parse(await readFile(path, "utf8")));
    if (!read.ok) throw new Error(`${path}: ${formatIssues(read.issues)}`);
    return read.value;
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

  /** The package's workers, started once and kept until `close`. */
  start(entry: Entry): Promise<PackageClient> {
    let client = this.#clients.get(entry.id);
    if (!client) {
      client = this.#directory(entry).then((dir) => startPackage(dir, this.#start));
      this.#clients.set(entry.id, client);
    }
    return client;
  }

  /** Stops the package's workers and forgets them: workers that failed or timed out are not used again. */
  drop(id: string): void {
    const client = this.#clients.get(id);
    this.#clients.delete(id);
    void client?.then((c) => c.close()).catch(() => {});
  }

  async close(): Promise<void> {
    const clients = [...this.#clients.values()];
    this.#clients.clear();
    await Promise.all(clients.map((c) => c.then((x) => x.close()).catch(() => {})));
    for (const dir of this.#unpacked.splice(0)) await rm(dir, { recursive: true, force: true });
  }
}
