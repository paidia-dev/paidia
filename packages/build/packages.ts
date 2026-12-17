/**
 * The packages of a built playgrounds directory, driven under Node.js by a build step
 * (`precompute`, `annotate`): a language's package found by its id or an alias, its directory with
 * its worker files in place (unpacked from `blobs/` if the directory has them, D68), and its
 * workers, started once with `startPackage` (D155) and kept until `close`. Not an npm entry.
 */
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type PackageClient, startPackage } from "../conformance/index.ts";
import { materialize } from "./blobs.ts";

/** A package of the directory's `index.json`. */
export interface Entry {
  id: string;
  aliases: string[];
  path: string;
}

export class Packages {
  readonly #playgrounds: string;
  readonly #timeoutMs: number;
  #index: Promise<Entry[]> | undefined;
  readonly #clients = new Map<string, Promise<PackageClient>>();
  /** Packages unpacked from `blobs/` for the workers, removed by `close`. */
  readonly #unpacked: string[] = [];

  /** `timeoutMs`: how long a step may take (`startPackage`'s). */
  constructor(playgrounds: string, timeoutMs: number) {
    this.#playgrounds = playgrounds;
    this.#timeoutMs = timeoutMs;
  }

  /** The package of `language` (its id or an alias), or undefined. */
  async entry(language: string): Promise<Entry | undefined> {
    this.#index ??= readFile(join(this.#playgrounds, "index.json"), "utf8").then(
      (text) => (JSON.parse(text) as { packages: Entry[] }).packages,
    );
    return (await this.#index).find((p) => p.id === language || p.aliases.includes(language));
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
      client = this.#directory(entry).then((dir) =>
        startPackage(dir, { timeoutMs: this.#timeoutMs }),
      );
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
