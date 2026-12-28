import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { HOST_READING } from "../build/fixtures.ts";
import { FRAME_HEADERS, policies, renderPolicy } from "../sandbox/frame/policy.ts";
import { ISOLATION_HEADERS } from "../sandbox/threads/build.ts";
import {
  DENY_ALL_FEATURES,
  hasSiteFile,
  headersAt,
  headersData,
  HOSTS,
  mergeCsp,
  pageAdditions,
  pagePolicy,
  patternMatches,
  type RenderOptions,
  renderFor,
  rulesFor,
  siteRules,
  toApache,
  toCaddy,
  toHeadersFile,
  toJson,
  toNginx,
  validateHeadersData,
} from "./index.ts";

const frames = {
  wasm: {
    header:
      "default-src 'none'; script-src 'sha256-AAAA' blob: 'wasm-unsafe-eval'; worker-src blob:; base-uri 'none'; form-action 'none'; sandbox allow-scripts",
  },
  eval: {
    header:
      "default-src 'none'; script-src 'sha256-AAAA' blob: 'wasm-unsafe-eval' 'unsafe-eval'; worker-src blob:; base-uri 'none'; form-action 'none'; sandbox allow-scripts",
  },
};
const data = headersData({ frames });
const fixture = rulesFor(data, { base: "/paidia" });

/** The renderers' output against golden files; UPDATE_GOLDEN=1 rewrites them. */
const golden = (name: string, text: string) => {
  const path = join(import.meta.dirname, "golden", name);
  if (process.env["UPDATE_GOLDEN"]) writeFileSync(path, text);
  expect(text).toBe(readFileSync(path, "utf8"));
};

describe("headers", () => {
  it("give each frame policy one rule over its directory, framed only by its site", () => {
    const [wasm, evaluates] = fixture;
    expect(wasm?.pattern).toBe("/paidia/frame/wasm/*");
    expect(evaluates?.pattern).toBe("/paidia/frame/eval/*");
    expect(wasm?.detach).toEqual([
      "Content-Security-Policy",
      "Cross-Origin-Resource-Policy",
      "Cross-Origin-Embedder-Policy",
      "Document-Isolation-Policy",
    ]);
    expect(wasm?.set["Content-Security-Policy"]).toMatch(/; frame-ancestors 'self'$/);
    expect(wasm?.set["Content-Security-Policy"]).toContain("sandbox allow-scripts");
    expect(
      fixture.some((r) => "X-Frame-Options" in r.set || r.detach.includes("X-Frame-Options")),
    ).toBe(false);
  });

  it("give an isolated frame's headers to its own directory alone, for every host, and none when threads are off (D160)", () => {
    const headers = { "Document-Isolation-Policy": "isolate-and-require-corp" };
    const isolated = headersData({
      frames: { ...frames, "threads/wasm": { ...frames.wasm, headers } },
    });
    const carry = (threads?: "off") =>
      rulesFor(isolated, { base: "/paidia", ...(threads ? { threads } : {}) })
        .filter((rule) => "Document-Isolation-Policy" in rule.set)
        .map((rule) => rule.pattern);
    expect(carry()).toEqual(["/paidia/frame/threads/wasm/*"]);
    expect(carry("off")).toEqual([]);
    for (const host of HOSTS.filter((one) => one !== "none"))
      expect(
        renderFor(host, isolated, { base: "/paidia" }).match(/isolate-and-require-corp/g),
        host,
      ).toHaveLength(1);
  });

  it("replace what the site sends of an isolated frame's headers, and leave none when threads are off (D160)", () => {
    const COEP = "Cross-Origin-Embedder-Policy";
    const CORP = "Cross-Origin-Resource-Policy";
    const data = headersData({
      frames: { ...frames, "threads/wasm": { ...frames.wasm, headers: ISOLATION_HEADERS } },
    });
    const sites = {
      pattern: "/*",
      detach: [],
      set: { [COEP]: "require-corp", [CORP]: "same-site" },
    };
    const sent = (options: Partial<RenderOptions> = {}) =>
      headersAt("/frame/threads/wasm/a.html", [
        sites,
        ...rulesFor(data, { base: "/", ...options }),
      ]);
    expect(sent()).toMatchObject(ISOLATION_HEADERS);
    expect(sent({ threads: "off" })).toEqual({
      ...headersAt("/frame/wasm/a.html", rulesFor(data, { base: "/" })),
    });
    const off = rulesFor(data, { base: "/", threads: "off" });
    expect(toCaddy(off)).toContain(`\nheader @paidia2 -${COEP}\n`);
    expect(toNginx(off)).not.toContain(COEP);
  });

  it("take the site's isolation away from every frame, and from nothing else (D7, D109 row 25)", () => {
    const isolating = {
      "Cross-Origin-Embedder-Policy": "require-corp",
      "Document-Isolation-Policy": "isolate-and-require-corp",
    };
    const kinds = { ...frames, render: frames.wasm, "network/wasm": frames.wasm };
    const all = rulesFor(headersData({ frames: kinds }), { base: "/" });
    const sites = { pattern: "/*", detach: [], set: isolating };
    for (const kind of Object.keys(kinds)) {
      const sent = headersAt(`/frame/${kind}/a.html`, [sites, ...all]);
      for (const name of Object.keys(isolating)) expect(sent, kind).not.toHaveProperty(name);
    }
    expect(headersAt("/blobs/a", [sites, ...all])).toMatchObject(isolating);
    for (const name of Object.keys(isolating)) {
      expect(toHeadersFile(all).split(`  ! ${name}\n`)).toHaveLength(5);
      // For the host that takes no header off a path (docs/plan.md D218).
      expect(
        toHeadersFile(all).match(new RegExp(`^  ${name}: (?:unsafe-)?none$`, "gm")),
      ).toHaveLength(4);
      expect(toCaddy(all)).toContain(`\nheader @paidia0 -${name}\n`);
      // A location that sets a header inherits none.
      expect(toNginx(all)).not.toContain(name);
    }
  });

  it("deny every feature to a frame document, and only to those (D105)", () => {
    for (const rule of fixture) {
      const policy = rule.set["Permissions-Policy"];
      if (!rule.pattern.includes("/frame/")) {
        expect(policy, rule.pattern).toBeUndefined();
        continue;
      }
      // Each directive is `feature=()`: an empty allowlist, no origin, no `*`, no `self`.
      expect(policy, rule.pattern).toBeDefined();
      const directives = (policy as string).split(", ");
      expect(directives).toHaveLength(DENY_ALL_FEATURES.length);
      for (const directive of directives) expect(directive).toMatch(/^[a-z-]+=\(\)$/);
      for (const feature of ["camera", "microphone", "geolocation", "sync-xhr", "payment"])
        expect(directives).toContain(`${feature}=()`);
    }
  });

  it("open no connection from the renderer's frame, and limit no other (D232)", () => {
    const render = headersData({ frames: { ...frames, render: { header: "default-src 'none'" } } });
    expect(
      render.rules.flatMap(({ pattern, set }) =>
        "Connection-Allowlist" in set ? [[pattern, set["Connection-Allowlist"]]] : [],
      ),
    ).toEqual([["frame/render/*", "()"]]);
    // Of two values that a host joins, Chromium reads the first: the site's list is taken off this frame alone.
    expect(
      render.rules.flatMap(({ pattern, detach }) =>
        detach.includes("Connection-Allowlist") ? [pattern] : [],
      ),
    ).toEqual(["frame/render/*"]);
  });

  it("are in the name of every frame document, so that a changed one reaches a reader who holds the old", () => {
    const kinds = policies("HASH");
    const isolated = Object.entries(kinds).map(([kind, { header }]) => [
      `threads/${kind}`,
      { header, headers: ISOLATION_HEADERS },
    ]);
    const all = headersData({
      frames: { ...kinds, render: renderPolicy("HASH"), ...Object.fromEntries(isolated) },
    });
    const sent = toHeadersFile(
      rulesFor(all, { base: "/" }).filter((r) => r.pattern.includes("/frame/")),
    );
    expect(
      FRAME_HEADERS,
      "a frame's header changed: set FRAME_HEADERS to the hash expected here",
    ).toBe(createHash("sha256").update(sent).digest("hex").slice(0, 12));
  });

  it("take frame-ancestors and X-Frame-Options at render time", () => {
    const [frame] = rulesFor(data, {
      base: "/",
      frameAncestors: "'self' https://example.org",
      xFrameOptions: "detach",
    });
    expect(frame?.set["Content-Security-Policy"]).toMatch(
      /; frame-ancestors 'self' https:\/\/example\.org$/,
    );
    expect(frame?.detach).toContain("X-Frame-Options");
    // Other rules never touch it.
    const others = rulesFor(data, { base: "/", xFrameOptions: "detach" }).slice(2);
    expect(others.some((r) => r.detach.includes("X-Frame-Options"))).toBe(false);
  });

  it("detach CORP before setting it, and never X-Content-Type-Options", () => {
    for (const rule of fixture) {
      // A joined `same-origin, same-origin` is no valid policy: it would switch CORP off.
      expect(rule.detach, rule.pattern).toContain("Cross-Origin-Resource-Policy");
      // Fetch reads only the first value; a host may reserve the header and refuse a detach.
      expect(rule.detach, rule.pattern).not.toContain("X-Content-Type-Options");
      expect(rule.set["X-Content-Type-Options"]).toBe("nosniff");
    }
  });

  it("render the same rules for Cloudflare and Netlify, nginx, Caddy, Apache and a server framework", () => {
    golden("_headers", toHeadersFile(fixture));
    golden("nginx.conf", toNginx(fixture));
    golden("Caddyfile", toCaddy(fixture));
    // As the directory holds it: with the handler of its files, which the rules alone do not name.
    golden("htaccess", renderFor("apache", data, { base: "/paidia" }));
    expect(toApache(fixture)).not.toContain("SetHandler");
    golden("headers.json", toJson(fixture));
  });

  it("serve compressed siblings from nginx and Caddy when precompressed, under a nested base", () => {
    const nested = rulesFor(headersData({ frames, precompressed: true }), {
      base: "/chat/paidia/",
    });
    expect(nested.map((r) => r.pattern)).toEqual([
      "/chat/paidia/frame/wasm/*",
      "/chat/paidia/frame/eval/*",
      "/chat/paidia/blobs/*",
      "/chat/paidia/packages/*",
      "/chat/paidia/index.json",
      "/chat/paidia/element/*",
      "/chat/paidia/chunks/*",
    ]);
    // `_headers` hosts compress by themselves: the same file as without.
    expect(toHeadersFile(nested)).toBe(toHeadersFile(rulesFor(data, { base: "/chat/paidia/" })));
    golden("nginx-precompressed.conf", toNginx(nested));
    golden("Caddyfile-precompressed", toCaddy(nested));
  });

  it("leave the site's own files to it where the directory is the site's root", () => {
    const rules = rulesFor(data, { base: "/" });
    expect(toCaddy(rules)).toContain(
      `\n@paidia path ${rules.map((r) => r.pattern).join(" ")}\nhandle @paidia {\n\tfile_server\n}\n`,
    );
  });

  it("keep headers.json valid, and refuse one that is not", () => {
    expect(validateHeadersData(JSON.parse(JSON.stringify(data)))).toEqual(data);
    expect(() => validateHeadersData({ headers: 2 })).toThrow(/headers\.json/);
  });

  // Each is written into a host's file as it is: a line break or a space adds a line, a header or
  // a directive there; `:x`, a `*` before the end and `%` are read differently by each host; a
  // name that starts with `'`, `#` or `!` is a string, a comment or a detach there.
  const csp = "default-src 'none'; sandbox allow-scripts";
  const at = (i: number, change: object) => ({
    ...data,
    rules: data.rules.map((rule, j) => (j === i ? { ...rule, ...change } : rule)),
  });
  const plus = (rule: object) => ({ ...data, rules: [...data.rules, rule] });
  it.each([
    ["a line break", at(2, { pattern: "blobs/*\n/*" }), /rules\[2\]\.pattern: .* not a path/],
    ["a rooted pattern", at(2, { pattern: "/blobs/*" }), /rules\[2\]\.pattern/],
    ["a .. segment", at(2, { pattern: "blobs/../*" }), /rules\[2\]\.pattern/],
    ["a placeholder", at(2, { pattern: "docs/:lang/*" }), /rules\[2\]\.pattern/],
    ["a splat in the middle", at(2, { pattern: "docs/*/print" }), /rules\[2\]\.pattern/],
    ["a % escape", at(2, { pattern: "blobs/%2e%2e/*" }), /rules\[2\]\.pattern/],
    [
      "a line break in a detach",
      at(2, { detach: ["X-A\n  X-B"] }),
      /rules\[2\]\.detach\[0\]: .* not a header name/,
    ],
    [
      "a name that starts with '",
      at(2, { set: { "X-A": "1", "'a": "v" } }),
      /rules\[2\]\.set: "'a" is not a header name/,
    ],
    ["a name that starts with #", at(2, { set: { "#b": "v" } }), /rules\[2\]\.set/],
    ["a name that starts with !", at(2, { set: { "!X-Frame-Options": "v" } }), /rules\[2\]\.set/],
    [
      "a name set twice in two cases",
      at(1, { set: { ...data.rules[1]?.set, "content-security-policy": "frame-ancestors *" } }),
      /rules\[1\]\.set: "Content-Security-Policy" and "content-security-policy" name one header/,
    ],
    [
      "a line break in a value",
      at(2, { set: { "X-A": "1\r\nX-B: 2" } }),
      /rules\[2\]\.set\.X-A: .* not printable ASCII/,
    ],
    ["NUL", at(2, { set: { "X-A": "1\0" } }), /rules\[2\]\.set\.X-A/],
    ["DEL", at(2, { set: { "X-A": "1\x7f" } }), /rules\[2\]\.set\.X-A/],
    ["non-ASCII", at(2, { set: { "X-A": "café " } }), /rules\[2\]\.set\.X-A/],
    // `rulesFor` adds `frame-ancestors` to the policy the rule sets: with none it wrote `undefined`.
    [
      "a frame rule with no policy",
      at(1, { set: { "X-A": "1" } }),
      /rules\[1\]: its set has no "Content-Security-Policy"/,
    ],
    [
      "a frame rule with frame-ancestors",
      at(1, { set: { "Content-Security-Policy": `frame-ancestors *; ${csp}` } }),
      /rules\[1\]: .* has frame-ancestors/,
    ],
    [
      "a frame rule with frame-ancestors last",
      at(1, { set: { "Content-Security-Policy": `${csp}; frame-ancestors *` } }),
      /rules\[1\]: .* has frame-ancestors/,
    ],
    [
      "a frame rule with frame-ancestors after a comma",
      at(1, { set: { "Content-Security-Policy": `${csp}, frame-ancestors *` } }),
      /rules\[1\]: .* has frame-ancestors/,
    ],
    [
      "an embed rule with frame-ancestors after a comma",
      plus({
        pattern: "embed/*",
        embed: true,
        detach: [],
        set: { "Content-Security-Policy": `${csp},frame-ancestors *` },
      }),
      /rules\[7\]: .* has frame-ancestors/,
    ],
    [
      "a frame rule elsewhere",
      at(2, { frame: true, set: { "Content-Security-Policy": csp } }),
      /rules\[2\]: a frame document's rule is at/,
    ],
    [
      "a rule under frame/ that is not a frame's",
      plus({ pattern: "frame/eval/6e96*", detach: [], set: { "X-A": "1" } }),
      /rules\[7\]: a frame document's rule is at/,
    ],
    [
      "a frame rule at a document",
      at(1, { pattern: "frame/eval/6e96*" }),
      /rules\[1\]: "frame\/eval\/6e96\*" is not/,
    ],
    [
      "an embed rule elsewhere",
      plus({
        pattern: "nothing",
        embed: true,
        detach: [],
        set: { "Content-Security-Policy": csp },
      }),
      /rules\[7\]: the embed page's rule is "embed\/\*"/,
    ],
    [
      "a frame and embed rule",
      at(1, { embed: true }),
      /rules\[1\]: a rule is a frame's or the embed page's, not both/,
    ],
    [
      "an embed rule under embed/ but not embed/*",
      plus({
        pattern: "embed/page.js",
        embed: true,
        detach: [],
        set: { "Content-Security-Policy": csp },
      }),
      /rules\[7\]: "embed\/page\.js" is not "embed\/\*"/,
    ],
    [
      "two rules on one exact path",
      plus({ pattern: "index.json", detach: [], set: {} }),
      /rules\[\d\] \("index\.json"\) and rules\[7\]/,
    ],
    [
      "two rules on one path",
      plus({ pattern: "blobs/a", detach: [], set: { "X-A": "1" } }),
      /rules\[2\] \("blobs\/\*"\) and rules\[7\] \("blobs\/a"\) match the same paths/,
    ],
    [
      "a page source weaker than the build's",
      { ...data, page: { ...data.page, "script-src": ["'self'", "'unsafe-eval'"] } },
      /page\.script-src/,
    ],
    [
      "another page source",
      { ...data, page: { ...data.page, "frame-src": ["*"] } },
      /page\.frame-src: \["\*"\] is not \["'self'"\]/,
    ],
    [
      "a page connect source that is no origin",
      { ...data, page: { ...data.page, "connect-src": ["'self'", "*"] } },
      /page\.connect-src: .* is not "'self'" and http\(s\) or ws\(s\) origins/,
    ],
    [
      "a page connect-src without 'self'",
      { ...data, page: { ...data.page, "connect-src": ["https://run.example.org"] } },
      /page\.connect-src/,
    ],
  ])("refuse %s", (_, changed, error) => {
    expect(() => validateHeadersData(changed)).toThrow(error);
  });

  it("take a tab in a value, paths apart, an origin to connect to, and every pattern headersData writes", () => {
    const rules = [
      { pattern: "a/x", detach: [], set: { "X-A": "a\tb" } },
      { pattern: "a/xy", detach: [], set: {} },
    ];
    expect(validateHeadersData({ ...data, rules }).rules).toEqual(rules);
    const remote = headersData({ frames, connectSrc: ["wss://run.example.org:8443"] });
    expect(validateHeadersData(JSON.parse(JSON.stringify(remote)))).toEqual(remote);
    const all = headersData({
      frames,
      precompressed: true,
      embed: { header: "default-src 'none'" },
    });
    expect(validateHeadersData(JSON.parse(JSON.stringify(all)))).toEqual(all);
  });

  it("take further connect-src sources as data, only origins", () => {
    expect(pageAdditions({ connectSrc: ["https://run.example.org"] })["connect-src"]).toEqual([
      "'self'",
      "https://run.example.org",
    ]);
    expect(headersData({ frames, connectSrc: ["https://run.example.org"] }).page).toEqual(
      pageAdditions({ connectSrc: ["https://run.example.org"] }),
    );
    // A source is written into the policy as it is, and `headers.json` holds only origins.
    const form = "an http(s) or ws(s) origin (lower case, no default port)";
    for (const source of [
      "https://run.example.org/api",
      "https://x; script-src *",
      "*",
      "'self'",
      "https:",
      "https://Run.example.org",
      "https://run.example.org:443",
      "https://run.example.org:99999",
      "https://[:]",
    ]) {
      expect(() => pageAdditions({ connectSrc: [source] }), source).toThrow(
        new TypeError(`pageAdditions: connectSrc holds ${JSON.stringify(source)}, not ${form}`),
      );
      expect(() => headersData({ frames, connectSrc: [source] }), source).toThrow(
        new TypeError(`headersData: connectSrc holds ${JSON.stringify(source)}, not ${form}`),
      );
    }
    const local = ["http://localhost:8080", "wss://run.example.org:8443", "https://[::1]:8443"];
    expect(pageAdditions({ connectSrc: local })["connect-src"]).toEqual(["'self'", ...local]);
    expect(() => pageAdditions({ connectSrc: "https://run.example.org" as never })).toThrow(
      new TypeError(`pageAdditions: connectSrc is "https://run.example.org", not an array`),
    );
  });

  it("never write a headers.json its reader refuses", () => {
    expect(() =>
      headersData({ frames: { eval: { header: "default-src 'none', frame-ancestors *" } } }),
    ).toThrow(/^headersData: rules\[0\]: .* has frame-ancestors/);
    expect(() => headersData({ frames, embed: { header: "default-src 'none'\nX-A: 1" } })).toThrow(
      /^headersData: rules\[\d\]\.set\.Content-Security-Policy: .* not printable ASCII/,
    );
  });

  it("merge a page's additions into its own policy", () => {
    expect(
      mergeCsp("default-src 'none'; script-src 'self' 'sha256-x'; img-src 'self'", pageAdditions()),
    ).toBe(
      "default-src 'none'; script-src 'self' 'sha256-x'; img-src 'self' blob:; frame-src 'self'; connect-src 'self'",
    );
  });

  it("read a page's policy as a browser does when they merge into it", () => {
    const merged = (policy: string) => mergeCsp(policy, pageAdditions());
    // The first of two equal directives counts, whatever the case of its name.
    expect(merged("script-src 'self'; script-src *")).toBe("script-src 'self'; frame-src 'self'");
    expect(merged("Script-Src https://a.example; script-src *")).toBe(
      "script-src https://a.example 'self'; frame-src 'self'",
    );
    // `child-src` stands in for `frame-src` before `default-src` does.
    expect(merged("default-src 'self'; child-src https://video.example")).toBe(
      "default-src 'self'; child-src https://video.example; frame-src https://video.example 'self'; connect-src 'self'; script-src 'self'; img-src 'self' blob:",
    );
    // What the policy does not limit stays so, but for the frames.
    expect(merged("frame-ancestors 'none'")).toBe("frame-ancestors 'none'; frame-src 'self'");
    expect(merged("img-src 'NONE'")).toBe("img-src blob:; frame-src 'self'");
    expect(() => merged("default-src 'self', script-src *")).toThrow(/two policies/);
  });

  it("give one host's file: the policy a page needs, as a comment, then the rules", () => {
    const options = { base: "/p/" };
    const policy = pagePolicy(data.page);
    // The line that docs/hosts.md gives to copy, and all that `verify` asks a page's policy for.
    const page = readFileSync(new URL("../../docs/hosts.md", import.meta.url), "utf8");
    expect(/## The page's policy\n[^`]*`[^`]*`[^`]*```text\n(.*)\n```/.exec(page)?.[1]).toBe(
      policy,
    );
    expect(page.split(policy).length, "the page's one line, in each host's block").toBe(9);
    expect(mergeCsp(policy, data.page)).toBe(policy);
    for (const host of HOSTS.filter((one) => one !== "none" && !hasSiteFile(one))) {
      const lines = renderFor(host, data, options).split("\n");
      expect(lines).toContain(`#   Content-Security-Policy: ${policy}`);
      expect(
        lines.findIndex((line) => !line.startsWith("#")),
        host,
      ).toBe(3);
    }
    expect(
      renderFor("nginx", data, options).endsWith(`\n\n${toNginx(rulesFor(data, options))}`),
    ).toBe(true);
    expect(renderFor("none", data, options)).toBe("");
  });

  it("give Vercel and Firebase Hosting a whole JSON file, whose sources match what the patterns do (D254)", () => {
    const options = { base: "/a+b/" };
    const [vercel, firebase] = (["vercel", "firebase"] as const).map((host) =>
      JSON.parse(renderFor(host, data, options)),
    );
    const sources = (rules: { source: string }[]) => rules.map(({ source }) => source);
    expect(sources(vercel.headers)).toContain("/a\\+b/frame/wasm/(.*)");
    expect(sources(firebase.hosting.headers)).toContain("/a+b/frame/wasm/**");
    // Neither takes a header off: the neutral value takes the place of the site's.
    const wasm = vercel.headers.find(({ source }: { source: string }) => source.includes("wasm"));
    expect(wasm.headers).toContainEqual({ key: "Document-Isolation-Policy", value: "none" });
    const valued = (value: string) => [{ pattern: "/x", detach: [], set: { "X-A": value } }];
    expect(() => siteRules("vercel", valued("a$1"))).toThrow(/Vercel cannot send X-A at \/x/);
    expect(siteRules("firebase", valued("a$1"))[0]?.headers).toEqual([
      { key: "X-A", value: "a$1" },
    ]);
  });

  it("refuse a _headers line over the hosts' limit", () => {
    expect(() =>
      toHeadersFile([{ pattern: "/x", detach: [], set: { "X-Long": "a".repeat(2000) } }]),
    ).toThrow(/2,000/);
  });

  // nginx reads `$name` in a value as a variable and matches the decoded path; Caddy reads `{name}`
  // as a placeholder, and `\"` in a quoted token as a quote (nginx 1.30, Caddy 2.11; the
  // `host-configs` check sends these through both). Apache reads `%x` as a format and `${NAME}` as a
  // variable.
  const valued = (value: string) => [{ pattern: "/x", detach: [], set: { "X-A": value } }];

  it("write a value nginx sends as it is, and a location it matches, or refuse them", () => {
    expect(toNginx(valued('a\\"b'))).toContain('add_header X-A "a\\\\\\"b" always;');
    expect(() => toNginx(valued("a$host"))).toThrow(/nginx cannot send X-A at \/x/);
    const encoded = [{ pattern: "/caf%C3%A9/blobs/*", detach: [], set: {} }];
    expect(toNginx(encoded)).toContain('location ^~ "/caf\u00e9/blobs/" {');
    expect(toNginx([{ pattern: "/a%20b/x", detach: [], set: {} }])).toContain(
      'location = "/a b/x" {',
    );
    for (const [pattern, error] of [
      ["/a%0A/blobs/*", /decodes to a control character/],
      ["/a%7F/blobs/*", /decodes to a control character/],
      ["/a%ff/blobs/*", /not UTF-8/],
    ] as const)
      expect(() => toNginx([{ pattern, detach: [], set: {} }]), pattern).toThrow(error);
  });

  // The rows the `host-configs` check serves through real nginx, Caddy and Apache (modules/dev/checks.nix):
  // each server must send each value as it is, under a base with a `%` escape.
  it("write the servers' rows as golden files", () => {
    const set = {
      "X-Back": "a\\b\\\\c",
      "X-Quote": `q"q's`,
      "X-Mix": "'self'; #c t\tb",
      "X-Semi": "a; b, c # d",
      "X-Percent": "100% %t",
    };
    const rules = rulesFor(
      { headers: 1, page: pageAdditions(), rules: [{ pattern: "lit/*", detach: [], set }] },
      { base: "/caf%C3%A9/" },
    );
    golden("literal/nginx.conf", toNginx(rules));
    golden("literal/Caddyfile", toCaddy(rules));
    golden("literal/htaccess", toApache(rules));
    golden(
      "literal/expected",
      Object.entries(set)
        .map(([name, value]) => `${name}: ${value}\n`)
        .join(""),
    );
  });

  it("write a value Apache sends as it is, and a path it matches, or refuse them", () => {
    expect(toApache(valued('a\\"b 5%'))).toContain('Header always set X-A "a\\\\\\\\\\"b 5%%"');
    for (const value of [`\${HOME}`, "expr=%{HTTP_HOST}"])
      expect(() => toApache(valued(value)), value).toThrow(/Apache cannot send X-A at \/x/);
    for (const pattern of ["/it%27s/x", "/a%25b/*", "/a%2A/x"])
      expect(() => toApache([{ pattern, detach: [], set: {} }]), pattern).toThrow(
        /Apache cannot match/,
      );
  });

  it("write a value Caddy sends as it is, or refuse it", () => {
    expect(toCaddy(valued('a"b\\c'))).toContain('>X-A "a\\"b\\c"');
    for (const value of ["{http.request.host}", "{env.HOME}", "a}", 'a\\"', "a\\"])
      expect(() => toCaddy(valued(value)), value).toThrow(/Caddy cannot send X-A at \/x/);
  });
});

describe("the framed embed's page (D101)", () => {
  // A policy as the page's: the rule carries whatever the build gives it.
  const policy = "default-src 'none'; script-src 'self'";
  const embedded = headersData({ frames, embed: { header: policy } });
  const site = { "Content-Security-Policy": "frame-ancestors 'none'", "X-Frame-Options": "DENY" };

  it("has a rule only in a directory that holds it", () => {
    expect(data.rules.some((r) => r.pattern.startsWith("embed"))).toBe(false);
    expect(embedded.rules.slice(0, -1)).toEqual(data.rules);
    expect(validateHeadersData(JSON.parse(JSON.stringify(embedded)))).toEqual(embedded);
  });

  it("is framed by any site by default, by the sites of embedAncestors when given, and so are the frames in it", () => {
    // A browser checks every ancestor of a frame: the frames allow the page's ancestors too.
    for (const [ancestors, expected, frame] of [
      [undefined, "*", "*"],
      ["https://docs.example 'self'", "https://docs.example 'self'", "'self' https://docs.example"],
    ] as const) {
      const rules = rulesFor(embedded, {
        base: "/paidia/",
        ...(ancestors === undefined ? {} : { embedAncestors: ancestors }),
      });
      // Its path with and without `index.html`, and its script: the site's policy detached.
      for (const path of ["/paidia/embed/", "/paidia/embed/index.html", "/paidia/embed/page.js"]) {
        const sent = headersAt(path, rules, site);
        expect(sent["Content-Security-Policy"], path).toBe(
          `${policy}; frame-ancestors ${expected}`,
        );
        expect(sent["Cache-Control"], path).toBe("public, max-age=0, must-revalidate");
      }
      expect(
        headersAt("/paidia/frame/wasm/x.html", rules, site)["Content-Security-Policy"],
      ).toMatch(new RegExp(`; frame-ancestors ${frame.replace("*", "\\*")}$`));
      expect(headersAt("/paidia/index.json", rules, site)["Content-Security-Policy"]).toBe(
        site["Content-Security-Policy"],
      );
    }
  });

  it("detaches the headers of a site that isolates its pages, with which it would load no frame", () => {
    const isolating = {
      ...site,
      "Cross-Origin-Embedder-Policy": "require-corp",
      "Document-Isolation-Policy": "isolate-and-require-corp",
    };
    const sent = headersAt("/embed/", rulesFor(embedded, { base: "/" }), isolating);
    expect(Object.keys(sent)).not.toEqual(
      expect.arrayContaining([expect.stringMatching(/Embedder-Policy|Isolation-Policy/)]),
    );
  });

  it("detaches X-Frame-Options only when asked, as the frames do", () => {
    const [kept, detached] = (["keep", "detach"] as const).map(
      (xFrameOptions) =>
        rulesFor(embedded, { base: "/", xFrameOptions }).find((r) => r.pattern === "/embed/*")
          ?.detach,
    );
    expect(kept).not.toContain("X-Frame-Options");
    expect(detached).toContain("X-Frame-Options");
  });

  it("refuses a base that would end a line, a pattern or a block, or add a wildcard", () => {
    for (const wrong of ["/a b/", "/a\nX-Evil: 1/", "/a*/", "/:x/", "/a;/", "/a{/", "/a'/"])
      expect(() => rulesFor(data, { base: wrong }), wrong).toThrow(
        expect.objectContaining({ name: "TypeError", message: expect.stringContaining("base") }),
      );
    for (const base of ["/", "paidia", "/chat/paidia/", "/p%C3%A9/", "/v1.2_x~y@z+w-/"])
      expect(() => rulesFor(data, { base })).not.toThrow();
  });

  it("refuses ancestors that would end the directive, for the page and the frames alike", () => {
    for (const key of ["embedAncestors", "frameAncestors"] as const)
      for (const wrong of [
        "*; script-src *",
        "'self'; x",
        "https://a.example, https://b.example",
        "a\nb",
        "a\rb",
        "a\0b",
        " ",
      ])
        for (const dir of [embedded, data])
          expect(() => rulesFor(dir, { base: "/", [key]: wrong })).toThrow(
            expect.objectContaining({ name: "TypeError", message: expect.stringContaining(key) }),
          );
  });
});

describe("a host's reading of a rule", () => {
  it("matches a splat anywhere and a placeholder for one segment; the rest is itself", () => {
    expect(patternMatches("*", "")).toBe(true);
    expect(patternMatches("/a/*", "/a/b/c")).toBe(true);
    expect(patternMatches("/a/:x/c", "/a/b/c")).toBe(true);
    expect(patternMatches("/a/:x/c", "/a/b/d/c")).toBe(false);
    expect(patternMatches("/a.b", "/axb")).toBe(false);
  });

  it("applies rules in order, detaching before setting, and joins repeated values", () => {
    const rules = [
      { pattern: "/a/*", detach: ["X"], set: { Y: "1", Z: "a" } },
      { pattern: "/a/b", detach: [], set: { z: "b" } },
      { pattern: "/c", detach: [], set: { Y: "no" } },
    ];
    expect(headersAt("/a/b", rules, { x: "site", Z: "site" })).toEqual({
      Y: "1",
      z: "site, a, b",
    });
    expect(headersAt("/a/b", rules, { x: "site" })).not.toHaveProperty("x");
    expect(headersAt("/a/b", rules, {})["Y"]).toBe("1");
    expect(headersAt("/d", rules, { k: "v" })).toEqual({ k: "v" });
  });

  it.each(HOST_READING.rows)("sends at $path what a host sends", ({ path, headers }) => {
    const rules = rulesFor({ headers: 1, rules: HOST_READING.rules, page: {} }, { base: "/" });
    expect(headersAt(path, rules)).toEqual(headers);
  });

  it("decides twenty splats on a long path at once", () => {
    // A matcher that backtracks takes seconds on 34 characters, and years on 64.
    const pattern = `/${"*a".repeat(20)}*b`;
    for (const length of [34, 10_000]) {
      const before = process.threadCpuUsage();
      expect(patternMatches(pattern, `/${"a".repeat(length)}`)).toBe(false);
      expect(process.threadCpuUsage(before).user).toBeLessThan(1_000_000);
    }
    expect(patternMatches(pattern, `/${"a".repeat(20)}b`)).toBe(true);
  });

  it("stops reading a long path where no rule can match it", () => {
    // A request's path is the client's: 50 of 15,000 slashes each must cost next to nothing.
    const path = `/paidia/${"/".repeat(15_000)}index.json`;
    const before = process.threadCpuUsage();
    for (let i = 0; i < 50; i++) headersAt(path, fixture);
    // In microseconds of work, not of waiting for a busy machine.
    expect(process.threadCpuUsage(before).user).toBeLessThan(25_000);
  });
});

describe("cdnAdditions", () => {
  it("names the CDN's script and connect sources, and frames only when the site serves them", async () => {
    const { cdnAdditions } = await import("./index.ts");
    expect(cdnAdditions({ cdn: ["https://cdn.example/npm/pkg@1.0.0"] })).toEqual({
      "script-src": ["https://cdn.example/npm/pkg@1.0.0/"],
      "connect-src": ["https://cdn.example/npm/pkg@1.0.0/"],
      // The page draws images, whoever serves its scripts.
      "img-src": pageAdditions()["img-src"],
    });
    const more = cdnAdditions({
      cdn: ["https://cdn.example/npm/"],
      connect: ["https://cdn.example/npm/", "wss://run.example/"],
      servedFrames: true,
      styles: true,
    });
    expect(more["frame-src"]).toEqual(["'self'"]);
    expect(more["style-src"]).toEqual(["https://cdn.example/npm/"]);
    expect(more["connect-src"]).toContain("wss://run.example/");
    // What the CDN replaces apart, all that a served directory needs.
    expect(Object.keys(more)).toEqual(expect.arrayContaining(Object.keys(pageAdditions())));
    expect(JSON.stringify(more)).not.toContain("unsafe-eval");
    expect(more["script-src"]).not.toContain("blob:");
  });

  it("refuses a source that would add another, or a directive", async () => {
    const { cdnAdditions } = await import("./index.ts");
    for (const cdn of [
      "https://cdn.example/ 'unsafe-eval'",
      "https://a.example/;x",
      "'self'",
      "/cdn/",
      "data:https://cdn.example/",
    ])
      expect(() => cdnAdditions({ cdn: [cdn] }), cdn).toThrow(TypeError);
    for (const connect of ["wss://a.example b", "a;b", "a,b", "a\nb", ""])
      expect(() => cdnAdditions({ cdn: ["https://cdn.example/"], connect: [connect] })).toThrow(
        TypeError,
      );
  });
});

describe("cdnAdditions with an import map (D151)", () => {
  it("adds the map's hash to script-src, and nothing without it", async () => {
    const { cdnAdditions } = await import("./index.ts");
    const cdn = ["https://cdn.example/npm/"];
    const hash = "'sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA='";
    expect(cdnAdditions({ cdn, importMap: { hash } })["script-src"]).toEqual([...cdn, hash]);
    expect(cdnAdditions({ cdn })["script-src"]).toEqual(cdn);
    for (const wrong of ["sha256-AAAA", `${hash} 'unsafe-inline'`, "'unsafe-inline'", 1])
      expect(() => cdnAdditions({ cdn, importMap: { hash: wrong as string } })).toThrow(TypeError);
  });
});

describe("trustedTypesAdditions", () => {
  it("names the framework's two policies and merges without a fetch fallback (D122)", async () => {
    const { mergeCsp, trustedTypesAdditions } = await import("./index.ts");
    expect(trustedTypesAdditions(["site-own"])).toEqual({
      "require-trusted-types-for": ["'script'"],
      "trusted-types": ["paidia", "paidia-loader", "site-own"],
    });
    // `default-src 'self'` is no start for these two directives.
    expect(mergeCsp("default-src 'self'", trustedTypesAdditions())).toBe(
      "default-src 'self'; require-trusted-types-for 'script'; trusted-types paidia paidia-loader",
    );
  });
});
