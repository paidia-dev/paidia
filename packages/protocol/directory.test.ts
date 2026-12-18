// SPDX-License-Identifier: MIT OR Apache-2.0
import { describe, expect, it } from "vitest";
import { validateIndex } from "./directory.ts";
import { MAX_LICENSE_LENGTH } from "./manifest.ts";

const index = {
  paidia: 2,
  blobs: "blobs/",
  packages: [
    {
      id: "echo",
      name: "Echo",
      aliases: [],
      path: "packages/echo.0123456789ab/",
      license: "0BSD",
      outputs: [],
      variants: [],
    },
  ],
  frames: {
    wasm: "frame/wasm/0123456789ab.html",
    eval: "frame/eval/0123456789ab.html",
    plain: "frame/plain/0123456789ab.html",
    render: "frame/render/0123456789ab.html",
  },
  messages: { "pt-BR": { path: "messages/pt-BR.js", hash: "00" } },
};

describe("index.json's paths stay inside its directory (D51)", () => {
  it("takes the paths a build writes", () => {
    expect(validateIndex(index)).toBe(index);
  });

  it.each([
    "https://evil.example/x/",
    "//evil.example/x/",
    "/x/",
    "../x/",
    "a/../../x/",
    "./x/",
    "a//b/",
    "a\\b/",
    "%2e%2e/x/",
    "x?y",
    "",
  ])("refuses %j as blobs, a package's path and a catalogue's path", (path) => {
    expect(() => validateIndex({ ...index, blobs: path })).toThrow(/blobs/);
    expect(() => validateIndex({ ...index, packages: [{ ...index.packages[0], path }] })).toThrow(
      /packages\[0\]\.path/,
    );
    expect(() => validateIndex({ ...index, messages: { de: { path, hash: "00" } } })).toThrow(
      /messages\.de\.path/,
    );
  });

  it("takes a package's license as its manifest does, up to MAX_LICENSE_LENGTH (D163)", () => {
    const entry = (license: string) => ({
      ...index,
      packages: [{ ...index.packages[0], license }],
    });
    expect(validateIndex(entry("A".repeat(MAX_LICENSE_LENGTH))).packages[0]?.license).toHaveLength(
      MAX_LICENSE_LENGTH,
    );
    expect(() => validateIndex(entry("A".repeat(MAX_LICENSE_LENGTH + 1)))).toThrow(
      /packages\[0\]\.license: longer than 1024/,
    );
  });

  it("leaves a package directory's frames to the elements' own directory: any string passes here", () => {
    // The page never reads another directory's frames (core/frames.ts); `verify` checks a build's.
    const frames = { ...index.frames, wasm: "https://evil.example/frame.html" };
    expect(validateIndex({ ...index, frames }).frames.wasm).toBe(frames.wasm);
  });
});
