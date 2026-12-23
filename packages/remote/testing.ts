// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A remote for tests and for the kit's `--engines`: the supervisor on a
 * loopback port with the `unsafeProcess` sandbox and a secret made at start
 * (docs/plan.md D71). Never for a public listener.
 */
import type { Constants } from "./limits.ts";
import { type Listening, type ListenOptions, listenWith } from "./listen.ts";
import { unsafeProcess } from "./sandbox.ts";

export interface EngineServerOptions extends Partial<Omit<ListenOptions, "engines">> {
  /** Directories of `<id>.<build>/` (./engines.ts). */
  engines: string[];
  /** Some of the numbers that are no settings, for a test that cannot wait for them. */
  constants?: Partial<Constants>;
}

export interface EngineServer {
  /** `ws://127.0.0.1:<port>/`. */
  url: string;
  /** The ticket secret, as the harness needs it. */
  secret: Uint8Array;
  /** A fresh ticket: pass it as the hello's `ticket`. */
  ticket(options?: { subject?: string; ttlSeconds?: number }): Promise<string>;
  /** Sessions open now. */
  sessions(): number;
  /** Maintenance on or off (D93). */
  setMaintenance(on: boolean): void;
  close(): Promise<void>;
}

export async function startEngineServer(options: EngineServerOptions): Promise<EngineServer> {
  const { engines, constants = {}, ...rest } = options;
  const listening: Listening = await listenWith(
    { origins: [], sandbox: unsafeProcess(), ...rest, engines },
    { constants },
  );
  const secret = listening.secret;
  if (!secret) throw new Error("an engine server needs a ticket secret");
  return {
    url: listening.url,
    secret,
    ticket: listening.ticket,
    sessions: () => listening.remote.status().sessions,
    setMaintenance: (on) => listening.remote.setMaintenance(on),
    close: listening.close,
  };
}
