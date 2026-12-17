import { describe, expect, it } from "vitest";
import * as core from "./index.ts";

/**
 * `@paidia/core`'s export list (D69, D137). The core's port is no export: no function that makes
 * a feature the core's own, and not its type. A built-in feature exported here is the core's own
 * object, so a site that bundles it and calls `use()` installs the same feature.
 */
const CORE_EXPORTS = [
  "METHOD",
  "PlaygroundError",
  "addStyleSheet",
  "argvFeature",
  "autorunFeature",
  "browserStorage",
  "catalog",
  "cellsFeature",
  "configure",
  "createModel",
  "createPlayground",
  "decodeProgram",
  "defaultBase",
  "degradationsFeature",
  "diagnoseSandbox",
  "diffFeature",
  "encodeProgram",
  "examplesFeature",
  "httpStorage",
  "inputFeature",
  "inputLiveFeature",
  "lspFeature",
  "marksFeature",
  "noStorage",
  "remoteFeature",
  "sessionFeature",
  "setDefaultStyles",
  "shareFeature",
  "splitArgv",
  "storageFeature",
  "webStorage",
];

describe("@paidia/core's entry (D137)", () => {
  it("exports exactly its list, nothing of the core's port among it", () => {
    expect(Object.keys(core).sort()).toEqual(CORE_EXPORTS);
    expect(Object.keys(core).filter((name) => /^(core|isCore)/.test(name))).toEqual([]);
    // @ts-expect-error: the core's port is not a type of the entry.
    const port: core.CorePort | undefined = undefined;
    // @ts-expect-error: nor is what a feature of the core's own is.
    const made: core.CoreFeature | undefined = undefined;
    expect([port, made]).toEqual([undefined, undefined]);
  });
});
