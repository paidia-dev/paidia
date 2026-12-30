import { describe, expect, it } from "vitest";
import {
  expectedPolicy,
  policies,
  policyMatches,
  type PolicyKind,
  renderPolicy,
} from "./policy.ts";
import { withWasm } from "../renderers/policy.ts";

const KINDS: PolicyKind[] = ["wasm", "eval", "plain", "render", "render-wasm"];
const metaOf = (kind: PolicyKind, hash: string) =>
  kind === "render" || kind === "render-wasm"
    ? renderPolicy(hash, kind === "render-wasm").meta
    : policies(hash)[kind].meta;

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
      expect(policy.includes("'wasm-unsafe-eval'")).toBe(kind !== "plain" && kind !== "render");
    }
  });

  it("makes the frame for a renderer's WebAssembly from the default document, which differs in that word alone (D273)", () => {
    const html = (policy: string) =>
      `<meta http-equiv="Content-Security-Policy" content="${policy}"><script>1</script>`;
    const made = withWasm(html(metaOf("render", "a+b/c=")));
    expect(made).toBe(html(metaOf("render-wasm", "a+b/c=")));
    expect(made.replace(" 'wasm-unsafe-eval'", "")).toBe(html(metaOf("render", "a+b/c=")));
    for (const other of [html(metaOf("plain", "abc")), made, "<head></head>"])
      expect(() => withWasm(other)).toThrow(/not the renderer frame's policy/);
  });
});
