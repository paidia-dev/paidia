// SPDX-License-Identifier: MIT OR Apache-2.0
import { describe, expect, it } from "vitest";
import type { Item } from "../protocol/outputs.ts";
import { outputFile, outputNamed } from "./output-file.ts";

const declared = {
  outputs: [
    { id: "run", parts: [{ id: "stderr", kinds: ["text/x-ansi"], stream: "stderr" }] },
    { id: "ast" },
  ],
} as unknown as Parameters<typeof outputNamed>[0];

const ansi = (stream: string, text: string): Item => ({
  kind: "text/x-ansi",
  data: { stream, text },
});
const table = (rows: (string | null)[][]): Item => ({
  kind: "application/vnd.playground.table+json",
  data: { columns: ["a"], rows },
});

describe("a file that is an output (D262)", () => {
  const file = (name: string, items: Item[]) => {
    const shown = outputNamed(declared, name);
    return shown && outputFile(shown, items);
  };

  it("is the last table as CSV, each cell as it is", () => {
    expect(
      file("run", [ansi("stdout", "2 rows\n"), table([["1"]]), table([["=x"], [null], [""]])]),
    ).toBe('a\n=x\n\n""\n');
  });

  it("is what a program printed, without a word about the run, unless that part is named", () => {
    const items = [
      ansi("stdout", "one\n"),
      ansi("stderr", "a warning\n"),
      { kind: "application/vnd.playground.diagnostics+json", data: [{ message: "unused" }] },
      ansi("stdout", "two\n"),
    ] as Item[];
    expect(file("run", items)).toBe("one\ntwo\n");
    expect(file("run.stderr", items)).toBe("a warning\n");
  });

  it("is none for a name that no output has, or for two outputs", () => {
    expect(file("rnu", [])).toBeUndefined();
    expect(file("run ast", [])).toBeUndefined();
  });
});
