/**
 * The remote's code (`packages/remote`), loaded where it is present: `paidia serve --engines`
 * runs it, and `startEngines` starts it on loopback over an engines directory for `paidia check
 * --engines` and the tests. It is AGPL-3.0-or-later while the rest is MIT OR Apache-2.0, so
 * `@paidia/core` does not include it (it is `@paidia/remote`). The specifier is computed so that
 * the npm build does not pull it in; this is the one file that loads it, and biome.json exempts it
 * from the rule that an import names its module by a literal.
 */
import type { RemoteOptions } from "./remote-host.ts";

/**
 * Loads `packages/remote/<entry>`, or throws `missing`: what to do with the npm packages, where
 * it is not.
 */
export async function loadRemote<T>(entry: "index" | "testing", missing: string): Promise<T> {
  const extension = import.meta.url.endsWith(".js") ? ".js" : ".ts";
  const specifier = new URL(`../remote/${entry}${extension}`, import.meta.url).href;
  try {
    return (await import(specifier)) as T;
  } catch {
    throw new Error(missing);
  }
}

/** A remote started on loopback over an engines directory, and how to stop it. */
export interface StartedEngines {
  /** The remote as the options name one: its URL, a ticket for each connection, the directory. */
  remote: RemoteOptions;
  close(): Promise<void>;
}

/** What this module uses of `packages/remote/testing.ts`. */
interface EngineServerModule {
  startEngineServer(options: { engines: string[]; origins: string[] }): Promise<{
    url: string;
    ticket(): Promise<string>;
    close(): Promise<void>;
  }>;
}

/**
 * Starts the remote's supervisor on a loopback port over `engines` (`paidia engines`), with the
 * unsafe-process sandbox and a ticket secret of its own (D71): what `paidia check --engines` runs
 * on. It takes only a client that sends no `Origin`, as Node's.
 */
export async function startEngines(engines: string): Promise<StartedEngines> {
  const module = await loadRemote<EngineServerModule>(
    "testing",
    "an engines directory needs packages/remote, which @paidia/core does not include (it is AGPL-3.0-or-later): run it from the repository, or start a remote (paidia-remote, or startEngineServer of @paidia/remote/testing) and name its URL (--remote, or startPackage's remote)",
  );
  const server = await module.startEngineServer({ engines: [engines], origins: [] });
  return {
    remote: { url: server.url, ticket: () => server.ticket(), engines },
    close: () => server.close(),
  };
}
