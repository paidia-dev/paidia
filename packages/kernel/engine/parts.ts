/**
 * What one engine is made of (docs/plan.md D133): its options, its public object, the state every
 * job reads, and the state each job keeps. The jobs are modules of functions over this record
 * (`engine.ts` lists them). Nothing outside this directory and `engine.ts` gets it.
 */

import type { Engine, EngineOptions, EngineState } from "../engine.ts";
import type { Peer } from "../peer.ts";
import type { DocumentsState } from "./documents.ts";
import type { FilesState } from "./files.ts";
import type { PlacementState } from "./placement.ts";
import type { RunsState } from "./runs.ts";
import type { WorkersState } from "./workers.ts";

/** What one engine is made of: the argument every function of the engine's modules takes first. */
export interface EngineParts {
  /** The public object. A function calls a public member through it. */
  readonly engine: Engine;
  readonly options: EngineOptions;
  /** What the kernel itself says to the workers and hears from them; it outlives a restart. */
  readonly peer: Peer;
  /** Changed by `setState` alone, which tells the listeners. */
  state: EngineState;
  readonly stateListeners: Set<(state: EngineState) => void>;
  /** What made the engine fail last, as thrown. */
  failure: unknown;
  /** Counts `close()`s: a restart that began before one stops itself. */
  epoch: number;
  readonly files: FilesState;
  readonly placement: PlacementState;
  readonly workers: WorkersState;
  readonly documents: DocumentsState;
  readonly runs: RunsState;
}

export function setState(me: EngineParts, state: EngineState): void {
  me.state = state;
  for (const h of [...me.stateListeners]) h(state);
}
