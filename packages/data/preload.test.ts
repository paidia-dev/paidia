// SPDX-License-Identifier: MIT OR Apache-2.0
import { expect, it } from "vitest";
import { parsePreload } from "./preload.ts";

it("reads the attribute: absent is unset, alone it is files, and any other word is none (D175)", () => {
  const words = [null, "", "true", "files", "engine", "none", "false", "auto"];
  expect(words.map(parsePreload)).toEqual([
    undefined,
    "files",
    "files",
    "files",
    "engine",
    "none",
    "none",
    "none",
  ]);
});
