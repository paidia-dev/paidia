// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, it } from "vitest";
import { encodeFrame, type Manifest } from "../protocol/index.ts";
import { readFrame } from "./inputs.ts";

const manifest = {
  outputs: [
    { id: "run", takes: ["stdin"] },
    { id: "plain" },
    { id: "either", options: [{ id: "mode", title: "Mode", values: [{ id: "fast" }] }] },
  ],
} as unknown as Manifest;
const run = (params: object) =>
  JSON.stringify({ jsonrpc: "2.0", id: 7, method: "playground/produce", params });

it("passes a run on that brings what its output declares, and answers another in the worker's place", () => {
  const good = run({ output: "run", stdin: "1 2" });
  expect(readFrame(manifest, good)).toEqual({ pass: encodeFrame(good) });
  for (const [params, why] of [
    [{ output: "plain", stdin: "x" }, "output plain does not take stdin"],
    [{ output: "run", argv: ["-x"] }, "output run does not take argv"],
    [{ output: "run", session: "s" }, "output run keeps no session"],
    [{ output: "either", options: { mode: "slow" } }, "option mode of either has no value slow"],
    [{ output: "ghost" }, "no output ghost"],
    [{ output: 7 }, "output is not a string"],
  ] as const)
    expect(readFrame(manifest, run(params))).toEqual({
      answer: JSON.stringify({ jsonrpc: "2.0", id: 7, error: { code: -32602, message: why } }),
    });
  // As a notification it has no answer, and does not go on either.
  expect(readFrame(manifest, run({ output: "ghost" }).replace('"id":7,', ""))).toEqual({
    answer: undefined,
  });
});

it("answers whatever a run's values are, and never at the length of what was sent", () => {
  const answer = (params: string) => {
    const read = readFrame(
      manifest,
      `{"jsonrpc":"2.0","id":7,"method":"playground/produce","params":${params}}`,
    );
    return (read as { answer: string }).answer;
  };
  // What JSON carries and `String` cannot show: an object without a text, a list nested deep.
  const deep = `${"[".repeat(4000)}${"]".repeat(4000)}`;
  for (const mode of ['{"toString":1,"valueOf":1}', deep])
    expect(JSON.parse(answer(`{"output":"either","options":{"mode":${mode}}}`))).toMatchObject({
      error: { code: -32602, message: "option mode of either is not a string" },
    });
  const long = "x".repeat(1_000_000);
  for (const params of [
    `{"output":"${long}"}`,
    `{"output":"either","options":{"${long}":"fast"}}`,
    `{"output":"either","options":{"mode":"${long}"}}`,
    `{"output":"either","options":{"mode":[${"1e20,".repeat(200_000)}1]}}`,
  ])
    expect(answer(params).length).toBeLessThan(300);
});

it("gives the worker the message it checked, however the page wrote it", () => {
  const method = (name: string) => `"method":"${name}"`;
  const twice = `{"jsonrpc":"2.0","id":1,${method("playground/produce")},${method("shutdown")},"params":{"output":"plain","argv":[]}}`;
  expect(readFrame(manifest, twice)).toEqual({
    pass: encodeFrame(
      '{"jsonrpc":"2.0","id":1,"method":"shutdown","params":{"output":"plain","argv":[]}}',
    ),
  });
  const escaped = run({ output: "plain", argv: [] }).replace("produce", "pro\\u0064uce");
  expect(readFrame(manifest, escaped)).toHaveProperty("answer");
});

it("takes no frame that is no message", () => {
  // Under a key that is a number: Node.js 26 writes most other nestings at any depth.
  const deep = `{"1":${"[".repeat(500_000)}${"]".repeat(500_000)}}`;
  const nested = `{"jsonrpc":"2.0","method":"x","params":${deep}}`;
  for (const text of ["x", "7", `[${run({ output: "run" })}]`, nested])
    expect(readFrame(manifest, text)).toBeUndefined();
});
