// SPDX-License-Identifier: MIT OR Apache-2.0
// The HTML sink's Trusted Types policy (docs/plan.md D122) with a fake `trustedTypes`: the
// browser tests (tests/trusted-types.spec.ts) show it under a real page's enforcement.
import { afterEach, describe, expect, it, vi } from "vitest";

type Rules = { createHTML(input: string): string };

afterEach(() => {
  Reflect.deleteProperty(globalThis, "trustedTypes");
  vi.unstubAllGlobals();
  vi.resetModules();
});

const frame = () => ({}) as HTMLIFrameElement;

describe("the paidia policy", () => {
  it("is made once and is never default", async () => {
    const made: string[] = [];
    Object.assign(globalThis, {
      trustedTypes: {
        createPolicy: (name: string, rules: Rules) => {
          made.push(name);
          return { createHTML: (text: string) => `typed:${rules.createHTML(text)}` };
        },
      },
    });
    const { setFrameDocument } = await import("./html.ts");
    const iframe = frame();
    setFrameDocument(iframe, "<p>one");
    setFrameDocument(iframe, "<p>two");
    expect(iframe.srcdoc).toBe("typed:<p>two");
    expect(made).toEqual(["paidia"]);
  });

  it("is not made without Trusted Types, and the browser's refusal says what to list", async () => {
    const { setFrameDocument } = await import("./html.ts");
    const iframe = frame();
    setFrameDocument(iframe, "<p>plain");
    expect(iframe.srcdoc).toBe("<p>plain");

    vi.resetModules();
    Object.assign(globalThis, {
      trustedTypes: {
        createPolicy: () => {
          throw new TypeError("Policy with name paidia disallowed");
        },
      },
    });
    const again = await import("./html.ts");
    const set = () => again.setFrameDocument(frame(), "<p>x");
    expect(set).toThrow(/Policy with name paidia/);
    expect(set).toThrow(/`trusted-types` directive must list `paidia`/);
    expect(set).toThrow(expect.objectContaining({ cause: expect.any(TypeError) }));

    // An engine's inline frame also says what needs no policy.
    vi.stubGlobal("document", { createElement: () => ({ setAttribute: () => {} }) });
    const { openInlineFrame } = await import("./sandbox.ts");
    await expect(openInlineFrame("<p>x", { policy: "wasm" })).rejects.toThrow(
      /must list `paidia`.*configure\(\{ frames: <their URL> \}\)/,
    );
  });

  it("is not made from an element named `trustedTypes`: the markup goes in as text", async () => {
    // Where the browser has no Trusted Types, an element whose id is `trustedTypes` is found under
    // that name on the window.
    Object.assign(globalThis, { trustedTypes: { id: "trustedTypes", tagName: "DIV" } });
    const { setFrameDocument } = await import("./html.ts");
    const iframe = frame();
    setFrameDocument(iframe, "<p>plain");
    expect(iframe.srcdoc).toBe("<p>plain");
  });
});
