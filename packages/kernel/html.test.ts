// SPDX-License-Identifier: MIT OR Apache-2.0
// The HTML sink's Trusted Types policy (docs/plan.md D122) with a fake `trustedTypes`: the
// browser tests (tests/trusted-types.spec.ts) show it under a real page's enforcement.
import { afterEach, describe, expect, it, vi } from "vitest";

type Rules = { createHTML(input: string): string };

afterEach(() => {
  Reflect.deleteProperty(globalThis, "trustedTypes");
  vi.resetModules();
});

const frame = () => ({}) as HTMLIFrameElement;

describe("the paidia policy", () => {
  it("is made once, answers only inside the sink's own call, and is never default", async () => {
    const made: { name: string; rules: Rules }[] = [];
    Object.assign(globalThis, {
      trustedTypes: {
        createPolicy: (name: string, rules: Rules) => {
          made.push({ name, rules });
          return { createHTML: (text: string) => `typed:${rules.createHTML(text)}` };
        },
      },
    });
    const { setFrameDocument } = await import("./html.ts");
    const iframe = frame();
    setFrameDocument(iframe, "<p>one");
    setFrameDocument(iframe, "<p>two");
    expect(iframe.srcdoc).toBe("typed:<p>two");
    expect(made.map((m) => m.name)).toEqual(["paidia"]);
    // Any other caller of the policy's function is refused.
    expect(() => made[0]?.rules.createHTML("<img onerror=x>")).toThrow(TypeError);
  });

  it("is not made without Trusted Types, and its refusal says what the page must list", async () => {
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
    expect(() => again.setFrameDocument(frame(), "<p>x")).toThrow(/trusted-types.*paidia/);
  });
});
