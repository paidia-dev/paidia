/**
 * What the kernel checks a package, an index and a worker's messages with, frozen when the kernel
 * loads: a page's script that imports the same modules cannot change a schema's `check`, or add
 * to a list a schema compares with.
 *
 * - Here: the protocol's modules that a page loads to highlight code. `protocol/methods.ts`,
 *   `remote.ts`, `roles.ts` and `jsonrpc.ts` freeze their own exports: named here, every page
 *   would load them.
 * - Each is named, the parts of a schema too: a bundle keeps no more of a module than it did.
 *   The test finds a name that is missing.
 * - Not stopped: a script that imported one of the modules below before the kernel did. Only a
 *   schema frozen where it is made (`make()` in `protocol/schema.ts`) stops that. The frame
 *   documents hold that module, so this is owed until their bytes may change.
 */
import { directoryIndex, directoryPath, indexPackage } from "../protocol/directory.ts";
import { featureName, LOCALE_PATTERN, localeTag, RUN_INPUT_LIMITS } from "../protocol/features.ts";
import { freeze } from "../protocol/freeze.ts";
import {
  ENCODINGS,
  fileEntry,
  identifier,
  manifestSchema,
  packagePath,
  partEntry,
  POLICIES,
  PROBES,
  projectDecl,
  remoteDecl,
  SERVES,
  variant,
  workerDecl,
} from "../protocol/manifest.ts";
import {
  action,
  actionParams,
  clientCapability,
  contextFile,
  customKind,
  diagnostic,
  initializeParams,
  item,
  itemsParams,
  KINDS,
  kind,
  outputDecl,
  outputOption,
  position,
  produceParams,
  produceResult,
  range,
  releaseParams,
  TAKES,
  TRIGGERS,
} from "../protocol/outputs.ts";

/** Freezes them. `grammar.ts` calls it when it loads: the catalogue, which checks first, loads it. */
export function freezeChecks(): void {
  freeze([
    [directoryIndex, directoryPath, indexPackage],
    [featureName, LOCALE_PATTERN, localeTag, RUN_INPUT_LIMITS],
    [ENCODINGS, fileEntry, identifier, manifestSchema, packagePath, partEntry, POLICIES, PROBES],
    [projectDecl, remoteDecl, SERVES, variant, workerDecl],
    [action, actionParams, clientCapability, contextFile, customKind, diagnostic],
    [initializeParams, item, itemsParams, KINDS, kind, outputDecl, outputOption, position],
    [produceParams, produceResult, range, releaseParams, TAKES, TRIGGERS],
  ]);
}
