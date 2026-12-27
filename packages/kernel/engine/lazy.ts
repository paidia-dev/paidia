/**
 * A worker's lazy files (docs/plan.md D189): those its variant marks `lazy`, which no start fetches
 * and the worker gets when it first reads one. The page fetches; the frame and the worker have no
 * network.
 *
 * - **By the list alone.** The worker names a path. What is fetched is the entry of the manifest at that
 *   path, by its address and checked by its sha256, and only if this worker's variant marks it
 *   lazy (`LazyFiles.paths`).
 * - **Once.** A file that came is kept for as long as the engine lives, for each of its workers and
 *   every restart. One that did not come is asked for again by the next run, and by itself only
 *   after `MISSED_MS`: a program that asks in a loop makes no loop of requests.
 * - **Limits stand still** for a worker that waits for one (`Peer.wait`), the language server's watchdog
 *   too: how long a file takes says nothing of what the worker does.
 */

import { ROLES, variantsAt, workersFor } from "../../protocol/index.ts";
import type { LazyFiles } from "../sandbox.ts";
import { bring, keyOf } from "./files.ts";
import type { Generation } from "./generation.ts";
import type { EngineParts } from "./parts.ts";

/** How long a file that did not come is not asked for again, in ms, unless a run is sent. */
export const MISSED_MS = 30_000;

/** The lazy files of the worker at `i`, in the variant that runs; undefined if it has none. */
export function lazyFiles(me: EngineParts, mine: Generation, i: number): LazyFiles | undefined {
  const { manifest } = me.engine;
  const variant = variantsAt(manifest, me.files.variant)[i];
  const files = new Map(variant?.files.filter((f) => f.lazy).map((f) => [f.path, f]));
  if (files.size === 0) return undefined;
  const roles = ROLES.filter((role) => workersFor(manifest, [role]).includes(i));
  return {
    paths: [...files.keys()],
    async get(path) {
      const file = files.get(path);
      if (!file) throw new Error(`${path} is no lazy file of this worker`);
      const { missed } = me.files;
      const last = missed.get(keyOf(file));
      if (last && performance.now() - last.at < MISSED_MS) throw last.error;
      const go = me.peer.wait(roles);
      const look = () => {
        for (const clock of me.runs.watch.values()) clock.look();
      };
      const done = () => {
        go();
        mine.router?.line.woke();
        look();
      };
      look();
      // The next workers wait for no file of these: they ask for themselves.
      mine.signal.addEventListener("abort", done, { once: true });
      try {
        return await bring(me, [file])(file);
      } catch (error) {
        // A close or a restart that ended this says nothing of the file.
        if (!mine.signal.aborted) missed.set(keyOf(file), { error, at: performance.now() });
        throw error;
      } finally {
        mine.signal.removeEventListener("abort", done);
        done();
      }
    },
  };
}
