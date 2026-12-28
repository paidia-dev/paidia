/**
 * The rules of a playgrounds directory in `vercel.json` and `firebase.json` (docs/plan.md D254): what a join
 * changes and leaves, what it refuses, and which paths a site's own rule is read to be for.
 */
import { describe, expect, it } from "vitest";
import { type Rule, type SiteFileHost, siteRules } from "../headers/index.ts";
import { joinRules, readRules } from "./site-file.ts";

const COMMON = {
  "X-Content-Type-Options": "nosniff",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Cache-Control": "public",
};
const rulesAt = (host: SiteFileHost, policy = "new") => {
  const list: Rule[] = [
    {
      pattern: "/p/frame/wasm/*",
      detach: [],
      set: { ...COMMON, "Content-Security-Policy": policy },
    },
    { pattern: "/p/index.json", detach: [], set: COMMON },
  ];
  return siteRules(host, list);
};
const join = (host: SiteFileHost, text: string | undefined) => {
  const site = { host, file: "/site/file.json", dir: "/site/dist/p", render: { base: "/p/" } };
  return joinRules(site, text, rulesAt(host));
};

describe("joining a directory's rules into the site's file", () => {
  it("puts them after the site's own, in place of an earlier run's, and leaves every other setting", () => {
    const old = rulesAt("vercel", "old");
    const [, index] = old;
    const extra = { key: "Timing-Allow-Origin", value: "*" };
    // For paths of the directory, but none of them as the build writes one.
    const own = [
      { ...index, headers: index?.headers.slice(1) },
      { ...index, headers: [...(index?.headers ?? []), extra] },
      { ...index, has: [{ type: "host", value: "a.example" }] },
      { ...index, source: "/p/packages/mine/(.*)" },
      { ...index, source: "/pp/index.json" },
    ];
    // The frame of a build with other options, and the embed's page of one that had it.
    const gone = ["/p/frame/other/(.*)", "/p/embed"].map((source) => ({ ...old[0], source }));
    const headers = [own[0], ...old, ...own.slice(1), ...gone];
    const { text } = join("vercel", JSON.stringify({ cleanUrls: true, headers, a: 1 }));
    expect(text).toBe(
      JSON.stringify({ cleanUrls: true, headers: [...own, ...rulesAt("vercel")], a: 1 }, null, 2),
    );
  });

  it("starts a file, keeps one's indentation, line breaks and last line, and leaves a joined one as it is", () => {
    const rules = rulesAt("vercel");
    expect(join("vercel", undefined).text).toBe(`${JSON.stringify({ headers: rules }, null, 2)}\n`);
    const { text } = join("vercel", '{\r\n\t"a": 1\r\n}\r\n');
    expect(text).toBe(
      `${JSON.stringify({ a: 1, headers: rules }, null, "\t")}\n`.replaceAll("\n", "\r\n"),
    );
    const formatted = text.replace(/\{\s+("key"[^\n]*)\s+("value"[^\r\n]*)\s+\}/g, "{ $1 $2 }");
    expect(formatted).not.toBe(text);
    expect(join("vercel", formatted).text).toBe(formatted);
  });

  it("gives them to each Firebase site whose folder holds the directory, and to no other", () => {
    const hosting = [
      { target: "live", public: "dist" },
      { target: "blog", public: "blog" },
      { site: "next", public: "dist/" },
    ];
    const { text, sites } = join("firebase", JSON.stringify({ hosting }));
    const headers = rulesAt("firebase");
    expect(JSON.parse(text)).toEqual({
      hosting: [{ ...hosting[0], headers }, hosting[1], { ...hosting[2], headers }],
    });
    expect(sites.map(({ name }) => name)).toEqual(["live", "next"]);
    // One that stands alone is meant, wherever its folder is.
    expect(join("firebase", '{ "hosting": { "public": "out" } }').sites).toHaveLength(1);
  });

  it("refuses a file that it cannot read, or that has no place for them", () => {
    const refused: [SiteFileHost, string, RegExp][] = [
      ["firebase", '{\n  // ours\n  "hosting": {}\n}', /no JSON \(.*line 2.*or has comments/],
      ["vercel", "[]", /no object/],
      ["vercel", '{ "headers": {} }', /"headers" is no list/],
      ["firebase", '{ "hosting": "hosting.json" }', /neither the settings of a site nor a list/],
      [
        "firebase",
        '{ "hosting": [{ "public": "a" }, { "site": "b" }] }',
        /no site of "hosting" has/,
      ],
    ];
    for (const [host, text, error] of refused) expect(() => join(host, text), text).toThrow(error);
  });
});

describe("the paths of a rule in the site's file", () => {
  // As path-to-regexp 6 (strict, case-sensitive) and minimatch in the Firebase CLI's server read them.
  it("are read as the host reads them, or not at all", () => {
    const paths = ["/", "/a", "/a/", "/a/b", "/A", "/a.html", "/a+b", "/a/.b"];
    const cases: [SiteFileHost, Record<string, unknown>, string[] | undefined][] = [
      ["vercel", { source: "/a/(.*)" }, ["/a/", "/a/b", "/a/.b"]],
      ["vercel", { source: "/:path*" }, ["/a", "/a/b", "/A", "/a.html", "/a+b", "/a/.b"]],
      ["vercel", { source: "/:page.html" }, ["/a.html"]],
      ["vercel", { source: "/a\\+b" }, ["/a+b"]],
      ["vercel", { source: "/a+b" }, undefined],
      ["vercel", { source: "/((?!api).*)" }, undefined],
      ["vercel", { source: "/a", has: [] }, undefined],
      ["firebase", { source: "**" }, ["/", "/a", "/a/", "/a/b", "/A", "/a.html", "/a+b"]],
      ["firebase", { source: "/a/**" }, ["/a/", "/a/b"]],
      ["firebase", { source: "/**/*.html" }, ["/a.html"]],
      ["firebase", { glob: "/a/*" }, ["/a/b"]],
      ["firebase", { regex: "^/a/" }, ["/a/", "/a/b", "/a/.b"]],
      ["firebase", { source: "/{a,b}" }, undefined],
      ["firebase", { regex: "\\Aa" }, undefined],
    ];
    for (const [host, rule, expected] of cases) {
      const { rules, unread } = readRules(host, { headers: [{ ...rule, headers: [] }] });
      const taken = rules[0] && paths.filter((path) => rules[0]?.paths?.test(path));
      expect([taken, unread.length], JSON.stringify(rule)).toEqual([expected, expected ? 0 : 1]);
    }
  });
});
