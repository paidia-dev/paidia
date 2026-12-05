import { describe, expect, it } from "vitest";
import {
  expectedPolicy,
  networkOf,
  policies,
  policyMatches,
  renderPolicy,
  validateNetwork,
  withNetwork,
} from "./policy.ts";

describe("the policy for a network list (D105)", () => {
  const network = ["https://api.example.org", "wss://live.example.org"];

  it("adds connect-src to the worker frames and nothing else", () => {
    const plain = policies("abc");
    const listed = policies("abc", { network });
    for (const kind of ["wasm", "eval", "plain"] as const) {
      expect(listed[kind].meta).toBe(
        plain[kind].meta.replace(
          "worker-src blob:",
          `worker-src blob:; connect-src ${network.join(" ")}`,
        ),
      );
      expect(listed[kind].header).toBe(`${listed[kind].meta}; sandbox allow-scripts`);
    }
    expect(policies("abc", { network: [] })).toEqual(plain);
  });

  it("is what a frame must report, exactly: another list, or none, is refused", () => {
    const meta = policies("abc", { network }).wasm.meta;
    expect(policyMatches("wasm", meta, network)).toBe(true);
    expect(policyMatches("wasm", meta)).toBe(false);
    expect(policyMatches("wasm", meta, [network[0] as string])).toBe(false);
    expect(policyMatches("wasm", policies("abc").wasm.meta, network)).toBe(false);
    expect(policyMatches("wasm", `${meta} https://evil.example`, network)).toBe(false);
    // The renderer frame never takes a list.
    expect(policyMatches("render", renderPolicy("abc").meta, network)).toBe(true);
    expect(expectedPolicy("render", network)).toBe(expectedPolicy("render"));
  });

  it("reads the list back from a policy, for the frame's world", () => {
    expect(networkOf(policies("abc", { network }).eval.meta)).toEqual(network);
    expect(networkOf(policies("abc").eval.meta)).toEqual([]);
    expect(networkOf("default-src 'none'; connect-src 'self' data: https://a.example")).toEqual([
      "https://a.example",
    ]);
  });

  it("makes a document for a list from the default one: the script and hash stay", () => {
    const doc = (meta: string) =>
      `<head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${meta}"></head><script>x</script>`;
    const made = withNetwork(doc(policies("hh==").plain.meta), "plain", network);
    expect(made).toBe(doc(policies("hh==", { network }).plain.meta));
    expect(() => withNetwork("<head></head>", "plain", network)).toThrow(/no Content-Security/);
  });
});

describe("validateNetwork", () => {
  it("returns the origins sorted, once each", () => {
    expect(
      validateNetwork(["https://b.example", "https://a.example", "https://b.example"]),
    ).toEqual(["https://a.example", "https://b.example"]);
    expect(validateNetwork([])).toEqual([]);
  });

  it.each([
    "*",
    "https:",
    "https://",
    "'self'",
    "'none'",
    "data:",
    "blob:",
    "https://a.example/",
    "https://a.example/x",
    "https://a.example?q",
    "https://a.example#f",
    "https://u@a.example",
    "https://*.a.example",
    "http://a.example",
    "ws://a.example",
    "ftp://a.example",
    "a.example",
    "https://a.example:443",
    "HTTPS://A.EXAMPLE",
    "",
  ])("refuses %j", (origin) => {
    expect(() => validateNetwork([origin])).toThrow(TypeError);
  });

  it("allows http and ws for localhost only", () => {
    expect(
      validateNetwork(["http://localhost:3000", "ws://127.0.0.1:9", "http://[::1]:1"]),
    ).toEqual(["http://[::1]:1", "http://localhost:3000", "ws://127.0.0.1:9"]);
  });
});
