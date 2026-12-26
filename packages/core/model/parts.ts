/**
 * What one model is made of (docs/plan.md D137): its options, its public object and the state
 * each module of the model keeps. The modules are functions over this record; nothing outside
 * this directory gets it, a feature and a view least of all (it holds the kernel's connection).
 */

import type { PackageIndex } from "../../kernel/index.ts";
import type { AgainState } from "./again.ts";
import type { DocumentState } from "./document.ts";
import type { AttachState } from "./editor-attach.ts";
import type { HostsState } from "./hosts.ts";
import type { ModelCore } from "./model.ts";
import type { OutputsState } from "./outputs.ts";
import type { SessionState } from "./session.ts";
import type { SnapshotState } from "./state.ts";
import type { TokensState } from "./tokens.ts";
import type { PlaygroundOptions } from "./types.ts";

/** What one model is made of: the argument every function of the model's modules takes first. */
export interface Parts {
  /** The public object. A module calls a public member through it, so a subclass's override holds. */
  readonly model: ModelCore;
  readonly options: PlaygroundOptions;
  readonly packages: PackageIndex;
  readonly id: number;
  disposed: boolean;
  readonly session: SessionState;
  readonly document: DocumentState;
  readonly outputs: OutputsState;
  readonly attach: AttachState;
  readonly tokens: TokensState;
  readonly state: SnapshotState;
  readonly hosts: HostsState;
  readonly again: AgainState;
}
