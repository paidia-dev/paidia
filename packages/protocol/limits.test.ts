// SPDX-License-Identifier: MIT OR Apache-2.0
import { expect, test } from "vitest";
import * as layer from "./internal.ts";

/** The numbers the protocol exports that are versions, not limits. */
const VERSIONS = new Set(["PROTOCOL_VERSION", "REMOTE_PROTOCOL", "REMOTE_PROTOCOL_2"]);

// One convention for the protocol's limits (docs/plan.md D163); the API baseline holds which of
// them `@paidia/protocol` publishes.
test("every number the protocol exports is a version or a limit named MAX_* (MIN_* for a least)", () => {
  const named = Object.entries(layer)
    .filter(([name, value]) => typeof value === "number" && !VERSIONS.has(name))
    .map(([name]) => name);
  expect(named.filter((name) => !/^(MAX|MIN)_[A-Z0-9_]+$/.test(name))).toEqual([]);
});
