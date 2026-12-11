/**
 * Where each of an engine's workers runs (docs/plan.md D93, D125): in the sandbox, or on the site's
 * remote.
 *
 * - One with no variant runs only on the remote, and fails alone if it refuses.
 * - With `prefer: "remote"` every worker tries it first, and a browser variant takes over if the
 *   remote refuses.
 * - With `prefer: "local"` a package no browser variant runs on is offered the remote at the next
 *   start.
 *
 * A worker goes to the remote only when `allowed()` says the reader (or the site) consented: the
 * start asks (`startWorkers`, `./workers.ts`).
 */

import { type PlaygroundError, ROLES } from "../../protocol/index.ts";
import type { EngineParts } from "./parts.ts";

/** Which workers go to the remote, and which of them it refused. */
export class PlacementState {
  /**
   * Which workers (by index in the manifest) go to the remote though they have a browser variant:
   * with `prefer: "remote"`, and once no browser variant runs here, every one whose roles the
   * remote takes (D125). A refusal clears only the workers of the start it ended.
   */
  away!: boolean[];
  /** Why each worker that runs only on the remote was refused there, until it runs. */
  readonly refusals = new Map<number, PlaygroundError>();
}

/**
 * Whether the remote takes each worker's roles (D125), in the manifest's order. A worker that
 * also serves a role it does not take stays: that role would leave too.
 */
export function takenByRemote(me: EngineParts): boolean[] {
  const { roles = ROLES } = me.options.remote ?? {};
  return me.engine.manifest.workers.map((w) => w.serves.every((r) => roles.includes(r)));
}

/**
 * Where each worker runs now, in the manifest's order: `true` on the remote. A worker with no
 * variant always does; the others do while they are `away`.
 */
export function placementOf(me: EngineParts): boolean[] {
  return me.engine.manifest.workers.map(
    (w, i) => w.variants.length === 0 || me.placement.away[i] === true,
  );
}

export function remoteWorkers(me: EngineParts): string[] {
  const placement = placementOf(me);
  return me.engine.manifest.workers.filter((_, i) => placement[i]).map((w) => w.id);
}
