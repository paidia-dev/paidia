// SPDX-License-Identifier: MIT OR Apache-2.0
import { describe, expect, test } from "vitest";
import type { Item } from "../protocol/outputs.ts";
import { type DeclaredOutputs, outputCopies, tabsRoom } from "./static-outputs.ts";

const text = (data: string): Item => ({ kind: "text/plain", data });
const say = (stream: "stdout" | "stderr", words: string): Item => ({
  kind: "text/x-ansi",
  data: { stream, text: words },
});

const declared: DeclaredOutputs = {
  outputs: [
    { id: "check", title: "Verdict", triggers: ["run"], kinds: ["text/plain"] },
    {
      id: "run",
      title: "Output",
      triggers: ["run"],
      kinds: ["text/x-ansi"],
      parts: [
        { id: "stdout", title: "Printed", kinds: ["text/x-ansi"], stream: "stdout" },
        { id: "stderr", title: "Errors", kinds: ["text/x-ansi"], stream: "stderr" },
      ],
    },
    { id: "lines", title: "Lines", triggers: ["change"], kinds: ["text/plain"] },
  ],
  groups: [{ id: "result", title: "Result", shows: ["check", "run"] }],
};
const outputs = [
  { output: "check", items: [text("fine")] },
  { output: "run", items: [say("stdout", "a"), say("stderr", "b")] },
  { output: "lines", items: [text("1")] },
];
/** Each copy's slot and what it holds as text, `|` between its elements. */
const read = (html: string): string[] =>
  html
    .split('<div slot="output-')
    .slice(1)
    .map((one) =>
      one
        .replace(/" class="pg-static-output">/, ": ")
        .replace(/<[^>]*>/g, "|")
        .replace(/\|+/g, "|")
        .replace(/\|$/, ""),
    );

describe("the static copies of outputs", () => {
  test("are one for each output, first the one that the element shows, with no groups or parts named", () => {
    const plain = ["check: |fine", "run: |a|Error output:|b", "lines: |1"];
    const [check, run, lines] = plain;
    expect(read(outputCopies(outputs))).toEqual(plain);
    expect(read(outputCopies(outputs, { declared: { outputs: declared.outputs } }))).toEqual(plain);
    expect(read(outputCopies(outputs, { declared, tabs: "run" }))).toEqual([run, check, lines]);
    // One that a build could not compute keeps the place, empty as the element shows it.
    expect(read(outputCopies(outputs.slice(0, 1), { declared, tabs: "lines" }))).toEqual([
      "lines: ",
      check,
    ]);
    expect(outputCopies([], { declared, tabs: "lines" })).toBe("");
    // Also where nobody says what the package declares.
    expect(read(outputCopies(outputs, { tabs: "lines" }))).toEqual([lines, check, run]);
    expect(read(outputCopies(outputs, { declared, tabs: "none" }))).toEqual(plain);
  });

  test("start with the group or the part the element shows first (D174)", () => {
    for (const tabs of [undefined, "all", "lines result"])
      expect(read(outputCopies(outputs, { declared, tabs }))).toEqual([
        "result: |Verdict|fine|Output|a|Error output:|b",
        "lines: |1",
      ]);
    expect(read(outputCopies(outputs, { declared, tabs: "run.stderr" }))[0]).toBe(
      "run.stderr: |Error output:|b",
    );
    // An output with nothing computed has no section, and a group of none no copy.
    expect(read(outputCopies(outputs.slice(1, 2), { declared }))).toEqual([
      "result: |Output|a|Error output:|b",
    ]);
    expect(read(outputCopies(outputs.slice(2), { declared }))).toEqual(["lines: |1"]);
    // A part with a view is a section beside its output, in the room of that view.
    const tune: DeclaredOutputs = {
      outputs: [
        {
          id: "tune",
          title: "Tune",
          triggers: ["run"],
          kinds: ["audio/wav"],
          parts: [{ id: "wave", title: "Wave", kinds: ["audio/wav"], view: "wave" }],
        },
      ],
      groups: [{ id: "heard", title: "Heard", shows: ["tune", "tune.wave"] }],
    };
    const beep = { kind: "audio/wav", data: { base64: "UklGRiQAAABXQVZF", alt: "A beep" } };
    const html = outputCopies([{ output: "tune", items: [beep] }], { declared: tune });
    expect(read(html)).toEqual(["heard: |Tune|A beep|Wave|A beep"]);
    expect(html.split("pg-item-wave")).toHaveLength(2);
    // A group of that part alone is a tab and a copy of its own, before the output's (D271).
    const alone = { ...tune, groups: [{ id: "seen", title: "Seen", shows: ["tune.wave"] }] };
    const copies = outputCopies([{ output: "tune", items: [beep] }], { declared: alone });
    expect(read(copies)).toEqual(["seen: |A beep", "tune: |A beep"]);
    expect(copies.indexOf("pg-item-wave")).toBeLessThan(copies.indexOf("output-tune"));
    expect(tabsRoom(alone, undefined, false).match(/(?<=room=")[^"]+/g)).toEqual(["Seen", "Tune"]);
  });

  test("leave a name the page has its own copy of, and put no markup in a name or a title", () => {
    expect(read(outputCopies(outputs, { declared, has: (name) => name === "result" }))).toEqual([
      "lines: |1",
    ]);
    const html = outputCopies([{ output: 'x"><b>', items: [text("1")] }]);
    expect(html).toContain('<div slot="output-xb" class');
    const groups = [{ id: "result", title: "<i>", shows: ["check", "run"] }];
    const first = { ...declared.outputs[0], title: "<b>&" } as DeclaredOutputs["outputs"][number];
    expect(
      outputCopies(outputs, {
        declared: { outputs: [first, ...declared.outputs.slice(1)], groups },
      }),
    ).toContain('<div class="pg-section-title">&lt;b&gt;&amp;</div>');
  });
});
