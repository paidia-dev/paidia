// SPDX-License-Identifier: MIT OR Apache-2.0
import { expect, it } from "vitest";
import { keepsStop, placesHelp, STOCK_TOOLBAR, TESTS_TOOLBAR, toolbarNames } from "./toolbar.ts";

it("adds to the stock toolbar, takes from it, or names every control (D228)", () => {
  const names = (words: string, stock = STOCK_TOOLBAR) =>
    toolbarNames(words.split(" ").filter(Boolean), stock).join(" ");
  expect(names("")).toBe("run stop reset");
  expect(names("default copy")).toBe("run stop reset copy");
  expect(names("copy default", TESTS_TOOLBAR)).toBe("copy run check stop reset");
  expect(names("default -reset")).toBe("run stop");
  expect(names("-reset -acme.submit")).toBe("run stop");
  expect(names("run copy run")).toBe("run copy");
  expect(names("none")).toBe("");
});

it("gives Stop to a list whose controls lack it, and leaves another as it is (D228)", () => {
  const kept = (words: string) => keepsStop(words.split(" ").filter(Boolean)).join(" ");
  for (const has of ["", "default copy", "copy stop", "-reset", "default -reset"])
    expect(kept(has)).toBe(has);
  expect(kept("none")).toBe("stop");
  expect(kept("run")).toBe("run stop");
  expect(kept("-stop")).toBe("default");
  expect(kept("default -stop copy")).toBe("default copy");
  expect(kept("run -stop")).toBe("run stop");
  expect(kept("none -stop -reset")).toBe("-reset stop");
});

it("leaves an exercise's row of Hint and Solution but where the list says where they stand (D172)", () => {
  const places = (words: string) => placesHelp(words.split(" "));
  expect(["", "default copy", "run", "-reset"].some(places)).toBe(false);
  expect(["hint run", "default solution", "-hint", "none"].every(places)).toBe(true);
});
