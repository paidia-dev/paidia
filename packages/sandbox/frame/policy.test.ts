import { describe, expect, it } from "vitest";
import { expectedPolicy, type FrameKind, policies, policyMatches, renderPolicy } from "./policy.ts";

const KINDS: FrameKind[] = ["wasm", "eval", "plain", "render"];
const metaOf = (kind: FrameKind, hash: string) =>
  kind === "render" ? renderPolicy(hash).meta : policies(hash)[kind].meta;

describe("the policy a frame reports (D105)", () => {
  it.each(KINDS)("%s: accepts its own policy under any script hash", (kind) => {
    expect(policyMatches(kind, metaOf(kind, "abc+/=123"))).toBe(true);
    expect(policyMatches(kind, expectedPolicy(kind))).toBe(true);
  });

  it.each(KINDS)("%s: refuses every other kind's policy", (kind) => {
    for (const other of KINDS)
      if (other !== kind) expect(policyMatches(kind, metaOf(other, "abc"))).toBe(false);
  });

  it("refuses a policy with a source added, removed or reordered", () => {
    const wasm = metaOf("wasm", "abc");
    expect(policyMatches("wasm", `${wasm}; connect-src https://evil.example`)).toBe(false);
    expect(policyMatches("wasm", wasm.replace("default-src 'none'", "default-src *"))).toBe(false);
    expect(policyMatches("wasm", wasm.replace(" 'wasm-unsafe-eval'", ""))).toBe(false);
    expect(policyMatches("wasm", wasm.replace("blob:", "blob: 'unsafe-eval'"))).toBe(false);
    expect(policyMatches("wasm", wasm.split("; ").reverse().join("; "))).toBe(false);
  });

  it("refuses an empty policy, no script hash, or two", () => {
    expect(policyMatches("wasm", "")).toBe(false);
    expect(policyMatches("wasm", metaOf("wasm", "abc").replace(/'sha256-[^']*' /, ""))).toBe(false);
    expect(
      policyMatches("wasm", metaOf("wasm", "abc").replace("blob:", "blob: 'sha256-def'")),
    ).toBe(false);
  });

  it("holds no network source and no eval but the eval frame's own", () => {
    for (const kind of KINDS) {
      const policy = expectedPolicy(kind);
      expect(policy).toContain("default-src 'none'");
      expect(policy).not.toMatch(/connect-src|\*/);
      expect(policy.includes("'unsafe-eval'")).toBe(kind === "eval");
    }
  });
});
