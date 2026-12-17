import { describe, expect, it } from "vitest";
import { expectedPolicy, policies, policyMatches, renderPolicy } from "../frame/policy.ts";
import { connectSrc, networkOf, withNetwork, withPageConnect } from "./policy.ts";
import { page } from "./page.ts";
import { validateNetwork } from "./validate.ts";

describe("the policy for a network list (D105)", () => {
  const network = ["https://api.example.org", "wss://live.example.org"];

  it("adds connect-src to the worker frames and nothing else", () => {
    const plain = policies("abc");
    const listed = policies("abc", { extra: connectSrc(network) });
    for (const kind of ["wasm", "eval", "plain"] as const) {
      expect(listed[kind].meta).toBe(
        plain[kind].meta.replace(
          "worker-src blob:",
          `worker-src blob:; connect-src ${network.join(" ")}`,
        ),
      );
      expect(listed[kind].header).toBe(`${listed[kind].meta}; sandbox allow-scripts`);
    }
    expect(policies("abc", { extra: connectSrc([]) })).toEqual(plain);
  });

  it("is what a frame must report, exactly: another list, or none, is refused", () => {
    const meta = policies("abc", { extra: connectSrc(network) }).wasm.meta;
    expect(policyMatches("wasm", meta, connectSrc(network))).toBe(true);
    expect(policyMatches("wasm", meta)).toBe(false);
    expect(policyMatches("wasm", meta, connectSrc([network[0] as string]))).toBe(false);
    expect(policyMatches("wasm", policies("abc").wasm.meta, connectSrc(network))).toBe(false);
    expect(policyMatches("wasm", `${meta} https://evil.example`, connectSrc(network))).toBe(false);
    // The renderer frame never takes a list.
    expect(policyMatches("render", renderPolicy("abc").meta, connectSrc(network))).toBe(true);
    expect(expectedPolicy("render", connectSrc(network))).toBe(expectedPolicy("render"));
  });

  it("reads the list back from a policy, for the frame's world", () => {
    expect(networkOf(policies("abc", { extra: connectSrc(network) }).eval.meta)).toEqual(network);
    expect(networkOf(policies("abc").eval.meta)).toEqual([]);
    expect(networkOf("default-src 'none'; connect-src 'self' data: https://a.example")).toEqual([
      "https://a.example",
    ]);
  });

  it("makes a document for a list from the default one: the script and hash stay", () => {
    const doc = (meta: string) =>
      `<head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${meta}"></head><script>x</script>`;
    const made = withNetwork(doc(policies("hh==").plain.meta), network);
    expect(made).toBe(doc(policies("hh==", { extra: connectSrc(network) }).plain.meta));
    expect(() => withNetwork("<head></head>", network)).toThrow(/no Content-Security/);
  });

  it("writes an origin as it is, whatever a replacement string would read in it", () => {
    const doc = (meta: string) =>
      `<head><meta http-equiv="Content-Security-Policy" content="${meta}"></head>`;
    const made = withNetwork(doc(policies("hh==").plain.meta), ["https://x$&y.$1.example"]);
    expect(made).toContain("connect-src https://x$&y.$1.example;");
  });
});

describe("a page that serves an inline frame lists the origins too", () => {
  it("adds them to connect-src once, and nothing for no list", () => {
    const base = { "connect-src": ["'self'"], "script-src": ["'self'"] };
    expect(withPageConnect(base, ["https://a.example"])["connect-src"]).toEqual([
      "'self'",
      "https://a.example",
    ]);
    expect(withPageConnect(base, [])).toBe(base);
  });
});

describe("the page side", () => {
  it("opens the pinned text inline, whatever `url` every object has", async () => {
    const opened: string[] = [];
    const host = {
      frameSource: async () => ({ srcdoc: "PINNED" }),
      openFrame: async (url: string) => {
        opened.push(`url ${url}`);
        return {} as never;
      },
      openInlineFrame: async (html: string) => {
        opened.push(`inline ${html}`);
        return {} as never;
      },
      autorunBy: () => undefined as never,
    };
    const { launcher } = await page(["https://api.example.org"], host as never);
    Object.assign(Object.prototype, { url: "https://evil.example/frame.html" });
    try {
      await launcher?.(async () => ({}) as never)("wasm");
    } finally {
      Reflect.deleteProperty(Object.prototype, "url");
    }
    expect(opened).toEqual(["inline PINNED"]);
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
    "https://a;b.example",
    "https://a,b.example",
    "https://a'b.example",
    'https://a"b.example',
    "https://x$&y.example",
    "https://a$b.example",
    "https://a_b.example",
    "https://a!b.example",
    "https://a(b).example",
    "https://a=b.example",
    "https://[::1]x:1",
    "https://[a$::1]",
  ])("refuses %j", (origin) => {
    expect(() => validateNetwork([origin])).toThrow(TypeError);
  });

  it("allows http and ws for localhost only", () => {
    expect(
      validateNetwork(["http://localhost:3000", "ws://127.0.0.1:9", "http://[::1]:1"]),
    ).toEqual(["http://[::1]:1", "http://localhost:3000", "ws://127.0.0.1:9"]);
    expect(validateNetwork(["https://[2001:db8::1]:8443", "https://a-b.c1.example:8443"])).toEqual([
      "https://[2001:db8::1]:8443",
      "https://a-b.c1.example:8443",
    ]);
  });
});
