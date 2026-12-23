import { expect, test } from "vitest";
import { fileName } from "./library.ts";

test("a file of the server's own is called by the path in its address, on one line", () => {
  expect(
    [
      "playground://outside/fmt/print.go",
      "lib:std/a%20b.toy",
      "lib:a%0Ab%E2%80%AEc",
      "lib:%",
      "playground://outside/",
      "no address",
    ].map(fileName),
  ).toEqual([
    "fmt/print.go",
    "std/a b.toy",
    "a bc",
    "lib:%",
    "playground://outside/",
    "no address",
  ]);
});
