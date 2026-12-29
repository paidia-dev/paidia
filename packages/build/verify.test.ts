import { createHash, randomBytes } from "node:crypto";
import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  truncate,
  writeFile,
} from "node:fs/promises";
import { createServer, type IncomingMessage, type RequestListener } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createGzip } from "node:zlib";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import {
  type HeadersData,
  type Host,
  headersAt,
  pagePolicy,
  type Rule,
  renderFor,
  rulesFor,
  SERVER_FILES,
  SITE_FILES,
  toHeadersFile,
} from "../headers/index.ts";
import { serveDirectory, toNodeHandler } from "../serve/index.ts";
import { echoPackage, fakeElement, fakeFrames, HOST_READING } from "./fixtures.ts";
import { FRAME_HEADERS } from "../sandbox/frame/policy.ts";
import { readAt, readingsOf } from "./header-readings.ts";
import { run } from "./cli.ts";
import { askSite } from "./online.ts";
import { writeFiles } from "./built-files.ts";
import { assembleSite } from "./site.ts";
import { allows, parseHeadersFile, reaches, type VerifyOptions, verifySite } from "./verify.ts";

const PAGE_POLICY =
  "default-src 'none'; script-src 'self'; connect-src 'self'; frame-src 'self'; img-src 'self' blob:";

/** A site as the Astro integration leaves it: pages, the directory at /paidia/, `_headers`. */
async function site(
  change: (parts: {
    headers: string;
    page: string;
    dir: string;
    root: string;
  }) => Promise<void> | void = () => {},
  build: Partial<Parameters<typeof assembleSite>[0]> = {},
): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "site-"));
  const dir = join(root, "paidia");
  await assembleSite({
    out: dir,
    frames: await fakeFrames(),
    packages: [await echoPackage()],
    ...build,
  });
  const data = JSON.parse(await readFile(join(dir, "headers.json"), "utf8")) as HeadersData;
  const parts = {
    headers: `/*\n  Content-Security-Policy: ${PAGE_POLICY}\n  X-Frame-Options: DENY\n${toHeadersFile(rulesFor(data, { base: "/paidia/" }))}`,
    page: `<!doctype html><meta http-equiv="content-security-policy" content="${PAGE_POLICY.replaceAll("'", "&#39;")}"><paidia-playground language="echo">x</paidia-playground>`,
    dir,
    root,
  };
  await change(parts);
  await writeFiles(dir); // as if the build had written it so
  await writeFile(join(root, "_headers"), parts.headers);
  await mkdir(join(root, "page"), { recursive: true });
  await writeFile(join(root, "page", "index.html"), parts.page);
  return root;
}

/** The framed embed's page (D101) needs the elements; their content is not read here. */
async function embedOptions(): Promise<{ element: string; embedPage: string }> {
  const element = await fakeElement();
  const embedPage = join(element, "embed-page.js");
  await writeFile(embedPage, "page\n");
  return { element, embedPage };
}

/** Over half a million elements in 11 kB: HTML opens each `<b>` again in every paragraph after its own. */
const MANY = `<p>${Array.from({ length: 750 }, (_, i) => `<b id=${i}>`).join("")}</p>${"<p>x".repeat(750)}`;

const failures = async (
  root: string,
  options: Parameters<typeof verifySite>[1] = { base: "/paidia/" },
) => (await verifySite(root, options)).filter((f) => !f.ok);

describe("verifySite", () => {
  it("passes a site whose _headers is the integration's output", async () => {
    const root = await site();
    const findings = await verifySite(root, { base: "/paidia/" });
    expect(findings.filter((f) => !f.ok)).toEqual([]);
    expect(findings.map((f) => f.check)).toContain("pages");
  });

  it("notes X-Frame-Options a frame still carries, and passes once detached", async () => {
    const root = await site();
    const note = (await verifySite(root, { base: "/paidia/" })).find((f) =>
      f.message?.includes("X-Frame-Options: DENY"),
    );
    expect(note?.ok).toBe(true);
    const detached = await site(async (parts) => {
      parts.headers = parts.headers.replaceAll(
        "  ! Cross-Origin-Resource-Policy\n",
        "  ! Cross-Origin-Resource-Policy\n  ! X-Frame-Options\n",
      );
    });
    const findings = await verifySite(detached, { base: "/paidia/", xFrameOptions: "detach" });
    expect(findings.some((f) => f.message?.includes("X-Frame-Options: DENY"))).toBe(false);
  });

  it("fails a frame the site's own policy reaches, and one with two policies", async () => {
    // Without the directory's rules, the site's `/*` policy is the frame's.
    const bare = await site((parts) => {
      parts.headers = `/*\n  Content-Security-Policy: ${PAGE_POLICY}\n`;
    });
    const missing = await failures(bare);
    expect(
      missing.some(
        (f) => f.check.startsWith("frame wasm") && /other than its own/.test(f.message ?? ""),
      ),
    ).toBe(true);
    // The directory's rules first, the site's after: both policies join.
    const joined = await site((parts) => {
      parts.headers = `${parts.headers.replace(/^\/\*[\s\S]*?\n\/paidia/, "/paidia")}\n/*\n  Content-Security-Policy: ${PAGE_POLICY}\n`;
    });
    expect((await failures(joined)).some((f) => /more than one policy/.test(f.message ?? ""))).toBe(
      true,
    );
  });

  it("fails a frame whose header policy headers.json weakened, on every host that sends headers", async () => {
    const weaker = (text: string) =>
      text.replaceAll("sandbox allow-scripts", "sandbox allow-scripts allow-same-origin");
    const root = await site(async (parts) => {
      const file = join(parts.dir, "headers.json");
      await writeFile(file, weaker(await readFile(file, "utf8")));
      parts.headers = weaker(parts.headers);
    });
    for (const host of ["cloudflare", "nginx", "caddy", "apache"] as const)
      expect(
        (await failures(root, { base: "/paidia/", host })).some(
          (f) =>
            f.check.startsWith("frame wasm") &&
            /Content-Security-Policy other than its own/.test(f.message ?? ""),
        ),
        host,
      ).toBe(true);
  });

  it("holds the embed page's served policies to its own, on every host that sends headers", async () => {
    const embed = await embedOptions();
    const embedded = (edit: (rule: Rule) => void = () => {}) =>
      site(async (parts) => {
        const file = join(parts.dir, "headers.json");
        const data = JSON.parse(await readFile(file, "utf8")) as HeadersData;
        const rule = data.rules.find((r) => r.embed);
        if (rule === undefined) throw new Error("no embed rule");
        edit(rule);
        await writeFile(file, JSON.stringify(data));
        parts.headers = `/*\n  Content-Security-Policy: ${PAGE_POLICY}\n${toHeadersFile(rulesFor(data, { base: "/paidia/" }))}`;
      }, embed);
    const hosts = ["cloudflare", "nginx", "caddy", "apache"] as const;
    const onEmbed = async (root: string, host: (typeof hosts)[number]) =>
      (await failures(root, { base: "/paidia/", host }))
        .filter((f) => f.check.startsWith("embed page at /paidia/embed/"))
        .map((f) => f.message);
    const own = await embedded();
    expect(await failures(own)).toEqual([]);
    const wider = await embedded((rule) => {
      rule.set["Content-Security-Policy"] = "default-src *";
    });
    const permissive = await embedded((rule) => {
      rule.set["Permissions-Policy"] = "camera=*";
    });
    for (const host of hosts) {
      expect(await onEmbed(own, host), host).toEqual([]);
      expect(await onEmbed(wider, host), host).toContainEqual(
        expect.stringMatching(/^is served with a Content-Security-Policy other than its own/),
      );
      expect(await onEmbed(permissive, host), host).toContainEqual(
        expect.stringMatching(/^is served with a Permissions-Policy other than its own: camera=\*/),
      );
    }
  });

  it("fails a detach of a reserved header, a pattern the host does not take, and a file over its limits", async () => {
    const reserved = await site((parts) => {
      parts.headers += "\n/x\n  ! X-Content-Type-Options\n";
    });
    expect((await failures(reserved)).map((f) => f.check)).toContain("_headers detach");
    const patterns = await site((parts) => {
      parts.headers += ["/a/*/b/*", "/a/x:lang", "/a/:lang*", "/a/:lang/*", "/times/*:00"]
        .map((pattern) => `\n${pattern}\n  A: b`)
        .join("");
    });
    const refused = async (host: "cloudflare" | "netlify") =>
      (await failures(patterns, { base: "/paidia/", host })).map((f) =>
        f.check === "_headers pattern" ? f.message?.replace(/^line \d+ /, "") : f.check,
      );
    expect(await refused("cloudflare")).toEqual([
      "(/a/*/b/*): cloudflare takes one * in a pattern",
    ]);
    expect(await refused("netlify")).toEqual([
      "(/a/x:lang): netlify takes a placeholder only at the start of a segment",
      "(/a/:lang*): netlify takes no * beside a placeholder in one segment",
    ]);
    const many = await site((parts) => {
      parts.headers += Array.from({ length: 100 }, (_, i) => `\n/r${i}\n  A: b`).join("");
    });
    expect((await failures(many)).map((f) => f.check)).toContain("_headers rules");
    // Netlify has no such limit.
    expect(await failures(many, { base: "/paidia/", host: "netlify" })).toEqual([]);
  });

  it("fails a page whose policy lacks frame-src or connect-src, in its header or its meta element", async () => {
    const narrow = await site((parts) => {
      parts.page = parts.page.replaceAll(
        "frame-src &#39;self&#39;",
        "frame-src https://other.example",
      );
      parts.headers = parts.headers.replace("frame-src 'self'", "frame-src https://other.example");
    });
    const found = await failures(narrow);
    expect(found.filter((f) => f.check === "page /page/").map((f) => f.message)).toEqual([
      "its policy does not allow 'self' in frame-src",
      "its policy does not allow 'self' in frame-src",
    ]);
  });

  it("says ok of the pages it read alone, and judges one that it is given the name of", async () => {
    const drawn = (policy: string) =>
      site((parts) => {
        parts.headers = parts.headers.replaceAll(PAGE_POLICY, policy);
        parts.page = `<!doctype html><meta http-equiv="content-security-policy" content="${policy}"><div id="app"></div>`;
      });
    const refusing = await drawn(PAGE_POLICY.replace("frame-src 'self'", "frame-src 'none'"));
    const about = async (root: string, options: object) =>
      (await verifySite(root, { base: "/paidia/", ...options })).filter((f) =>
        /^pages?\b/.test(f.check),
      );
    const unread = {
      ok: true,
      warning: true,
      message: expect.stringMatching(
        /^the site's one page shows no playground in its HTML.* option `page` \(`--page <path>` of/,
      ),
    };
    expect(await about(refusing, {})).toEqual([{ check: "pages", ...unread }]);
    expect(await about(refusing, { host: "none" })).toEqual([{ check: "pages", ...unread }]);
    const page = ["page/index.html"];
    expect(await about(refusing, { page })).toContainEqual({
      check: "page /page/",
      ok: false,
      message: "its policy does not allow 'self' in frame-src",
    });
    const right = await drawn(PAGE_POLICY);
    await writeFile(join(right, "about.html"), "<p>about");
    expect(await about(right, { page })).toEqual([
      {
        check: "pages",
        ok: true,
        message: expect.stringMatching(
          /^1 of 2 pages \(1 shows no playground in its HTML\) allows/,
        ),
      },
    ]);
    expect(await about(right, { page: ["/page/"] })).toContainEqual({
      check: "page /page/",
      ok: false,
      message: expect.stringContaining("the site has no such page"),
    });
    // The directory alone, served at the root: its own documents are no pages of a site.
    const alone = await about(join(right, "paidia"), { base: "/", host: "none" });
    expect(alone).toEqual([
      {
        check: "pages",
        ok: true,
        message: "the site has no HTML page beside the playgrounds directory's own",
      },
    ]);
  });

  it("says of how many of the site's pages it speaks, one with no policy among them", async () => {
    const root = await site((parts) => {
      parts.headers = parts.headers.replace(/ {2}Content-Security-Policy: [^\n]*\n/, "");
    });
    await writeFile(join(root, "bare.html"), '<paidia-playground language="echo">x');
    await writeFile(join(root, "other.html"), "<p>other");
    const about = (await verifySite(root, { base: "/paidia/" })).filter((f) =>
      /^page/.test(f.check),
    );
    expect(about.map((f) => f.message)).toEqual([
      expect.stringMatching(/^1 of 3 pages \(1 shows no playground in its HTML\) allows/),
      expect.stringMatching(/^\/bare: no Content-Security-Policy/),
    ]);
  });

  it("judges the pages beside a directory at the root of the output, whatever its address", async () => {
    const none = PAGE_POLICY.replace("frame-src 'self'", "frame-src 'none'");
    const root = join(await site(), "paidia");
    const data = JSON.parse(await readFile(join(root, "headers.json"), "utf8")) as HeadersData;
    await writeFile(join(root, "index.html"), '<paidia-playground language="echo">x');
    for (const base of ["/", "/docs/"]) {
      await writeFile(
        join(root, "_headers"),
        `/*\n  Content-Security-Policy: ${none}\n${toHeadersFile(rulesFor(data, { base }))}`,
      );
      const about = async (options: object) =>
        (await failures(root, { base, directory: "/", ...options })).map(
          (f) => `${f.check}: ${f.message}`,
        );
      const refused = [`page ${base}: its policy does not allow 'self' in frame-src`];
      expect(await about({})).toEqual(refused);
      expect(await about({ page: ["index.html"] })).toEqual(refused);
      expect(await about({ host: "none" })).toEqual([
        expect.stringMatching(`^page ${base}: its first head element is not <meta`),
      ]);
    }
  });

  it("fails a page whose policies limit no frame, or let one load from any host", async () => {
    /** The page's failures when its header and its meta element hold `policy` (none: removed). */
    const verdict = async (policy: string | undefined, host?: "nginx") => {
      const root = await site((parts) => {
        parts.headers =
          policy === undefined
            ? parts.headers.replace(/ {2}Content-Security-Policy: [^\n]*\n/, "")
            : parts.headers.replace(PAGE_POLICY, policy);
        parts.page =
          policy === undefined
            ? parts.page.replace(/<meta [^>]*>/, "")
            : parts.page.replace(
                PAGE_POLICY.replaceAll("'", "&#39;"),
                policy.replaceAll("'", "&#39;"),
              );
      });
      const findings = await verifySite(root, { base: "/paidia/", ...(host ? { host } : {}) });
      return {
        failed: findings.filter((f) => !f.ok).map((f) => `${f.check}: ${f.message}`),
        warned: findings.filter((f) => f.warning).map((f) => f.check),
        passed: findings.filter((f) => f.ok && !f.warning).map((f) => f.check),
      };
    };
    expect(await verdict(PAGE_POLICY)).toMatchObject({ failed: [], warned: [] });
    // The line of docs/hosts.md (packages/headers/index.test.ts compares them).
    expect(await verdict(pagePolicy())).toMatchObject({ failed: [], warned: [] });
    /** The page's sources other than frames. */
    const OTHERS = "script-src 'self'; connect-src 'self'; img-src 'self' blob:";
    // A strict list, and `child-src` or `default-src` in frame-src's place.
    for (const strict of [
      "frame-src 'self' https://frames.example",
      "child-src 'self'",
      "default-src 'self'",
      "default-src 'none'; frame-src 'self' data: blob: https://*.example",
    ])
      expect(await verdict(`${OTHERS}; ${strict}`), strict).toMatchObject({
        failed: [],
        warned: [],
      });
    // No policy at all stops no playground: a warning.
    const none = await verdict(undefined);
    expect(none.failed).toEqual([]);
    expect(none.warned).toEqual(["pages' policy"]);
    expect(none.passed).not.toContain("pages");
    // A policy in the body or in a template is none to a browser, and the warning says so.
    for (const around of ["<body><meta $1>", "<template><meta $1></template>"]) {
      const stray = await site((parts) => {
        parts.headers = parts.headers.replace(/ {2}Content-Security-Policy: [^\n]*\n/, "");
        parts.page = parts.page.replace(/<meta ([^>]*)>/, around);
      });
      const warned = (await verifySite(stray, { base: "/paidia/" })).filter((f) => f.warning);
      expect(warned.map((f) => f.message)).toEqual([
        expect.stringContaining("stands in the body or in a <template>"),
      ]);
    }
    expect((await verdict("script-src 'self'")).failed).toEqual([
      expect.stringMatching(
        /^page \/page\/: its policy has no frame-src, child-src or default-src: nothing on the page limits where a frame loads from/,
      ),
    ]);
    for (const [policy, words] of [
      ["frame-src *", "its frame-src allows any host (*)"],
      ["frame-src 'self' https:", "its frame-src allows any host (https:)"],
      ["child-src 'self' https://*", "its child-src allows any host (https://*)"],
      ["default-src 'self' http:", "its default-src allows any host (http:)"],
    ] as const)
      expect((await verdict(`${OTHERS}; ${policy}`)).failed, policy).toContainEqual(
        expect.stringContaining(`page /page/: ${words}`),
      );
    // nginx sends the pages' headers from its own configuration: a warning, not a failure.
    const nginx = await verdict(undefined, "nginx");
    expect(nginx.failed.filter((f) => f.startsWith("page "))).toEqual([]);
    expect(nginx.warned).toEqual(["pages' headers"]);
    // Nor a word that they are as they must be: nobody read them.
    expect(nginx.passed).not.toContain("pages");
    expect((await verdict("frame-src 'self'", "nginx")).passed).toContain("pages");
  });

  it("reads each enforced policy of a page alone: a report-only meta, two rules, a meta out of the head", async () => {
    const OTHERS = "script-src 'self'; connect-src 'self'; img-src 'self' blob:";
    /** The page's failures, with `headers` as its `/*` lines and `page` as its HTML. */
    const pageFailures = async (headers: string, page: string) => {
      const root = await site((parts) => {
        parts.headers = parts.headers.replace(
          `/*\n  Content-Security-Policy: ${PAGE_POLICY}\n`,
          `/*\n${headers}`,
        );
        parts.page = page;
      });
      return (await failures(root))
        .filter((f) => f.check.startsWith("page "))
        .map((f) => f.message);
    };
    const playground = '<paidia-playground language="echo">x</paidia-playground>';
    const meta = (equiv: string, policy: string) =>
      `<meta http-equiv="${equiv}" content="${policy.replaceAll("'", "&#39;")}">`;
    // A report-only policy enforces nothing.
    expect(
      await pageFailures(
        `  Content-Security-Policy: ${OTHERS}\n`,
        `<!doctype html>${meta("Content-Security-Policy-Report-Only", "frame-src 'self'")}${playground}`,
      ),
    ).toEqual([expect.stringMatching(/^its policy has no frame-src/)]);
    // Two rules at one path are two policies, and the browser enforces each.
    expect(
      await pageFailures(
        `  Content-Security-Policy: ${OTHERS}; frame-src 'self' https:\n/page/*\n  content-security-policy: ${OTHERS}\n`,
        `<!doctype html>${playground}`,
      ),
    ).toEqual([expect.stringMatching(/^its frame-src allows any host \(https:\)/)]);
    expect(
      await pageFailures(
        `  Content-Security-Policy: ${OTHERS}\n/page/*\n  CONTENT-SECURITY-POLICY: frame-src 'self'\n`,
        `<!doctype html>${playground}`,
      ),
    ).toEqual([]);
    // A meta policy counts only in the head, outside a comment, `noscript` and `template`.
    for (const page of [
      `<!doctype html><head><!-- ${meta("content-security-policy", "frame-src 'self'")} --></head><body>${playground}`,
      `<!doctype html><head><noscript>${meta("content-security-policy", "frame-src 'self'")}</noscript></head>${playground}`,
      `<!doctype html><head></head><body>${meta("content-security-policy", "frame-src 'self'")}${playground}`,
    ])
      expect(await pageFailures(`  Content-Security-Policy: ${OTHERS}\n`, page), page).toHaveLength(
        1,
      );
    expect(
      await pageFailures(
        `  Content-Security-Policy: ${OTHERS}\n`,
        `<!doctype html><head>${meta("content-security-policy", "frame-src 'self'")}</head><body>${playground}`,
      ),
    ).toEqual([]);
    // `<paidia-output>`, and a code block that `upgrade()` turns into a playground, are playgrounds too.
    for (const page of [
      "<!doctype html><paidia-output></paidia-output>",
      '<!doctype html><script type="module" src="/a.js"></script><pre><code class="language-echo">x</code></pre>',
    ])
      expect(await pageFailures(`  Content-Security-Policy: ${OTHERS}\n`, page), page).toHaveLength(
        1,
      );
    // Whatever stands before it, as in an icon that a program drew.
    const block = '<pre><code class="language-echo">x</code></pre>';
    for (const before of [
      "<svg><title/><path/></svg>",
      "<svg><style/></svg>",
      "<svg><script/></svg>",
    ])
      expect(
        await pageFailures(
          `  Content-Security-Policy: ${OTHERS}\n`,
          `<!doctype html><script type="module" src="/a.js"></script>${before}${block}`,
        ),
        before,
      ).toHaveLength(1);
    // Nor a block with no module on its page. What a template holds is one, since a script of the
    // page shows it: so an island of Astro keeps what it has not rendered yet. So is one after a
    // `<select>` left open, where browsers of today keep it and the parser's standard drops it.
    const element = "<paidia-playground></paidia-playground>";
    for (const [page, failing] of [
      [block, 0],
      [`<astro-island><template data-astro-template>${element}</template></astro-island>`, 1],
      [`<script type="module" src="/a.js"></script><template>${block}</template>`, 1],
      [`<select><option>a${element}`, 1],
    ] as const)
      expect(
        await pageFailures(`  Content-Security-Policy: ${OTHERS}\n`, `<!doctype html>${page}`),
        page,
      ).toHaveLength(failing);
  });

  it("reads a page in time that grows with its length, whatever is in it, or says why it does not", async () => {
    // A reader that starts again at each of these takes seconds for a few hundred KB.
    const again = [
      "<!--",
      "<meta ",
      "<template>",
      "<div>",
      "<pre ",
      '<pre><code class="',
      "<script ",
    ];
    const names = Array.from({ length: 5000 }, (_, i) => ` a${i}`).join("");
    const parts = [
      ...again.map((part) => part.repeat(60_000)),
      // HTML opens the `<b>` again in each paragraph, with its attributes.
      `<b${names}>${"<p>x".repeat(10_000)}`,
      `<b${" ".repeat(200_000)}x>${"<p>x".repeat(20_000)}`,
    ];
    for (const part of parts) {
      const root = await site((made) => {
        made.page = `${made.page}<pre><code class="language-echo">x</code></pre>${part}`;
      });
      expect(await failures(root), part.slice(0, 40)).toEqual([]);
    }
    for (const [more, why] of [
      [MANY, /^holds more than 500000 elements, too many/],
      // Browsers skip it, and the standard ends a head at it.
      ["\0", /^holds a NUL character/],
    ] as const) {
      const root = await site((made) => {
        made.page += more;
      });
      expect(await failures(root)).toEqual([
        { check: "page /page/", ok: false, message: expect.stringMatching(why) },
      ]);
    }
  });

  it("fails a file that is not the one the index or the manifest names, and an index that is not valid", async () => {
    // The build itself wrote it so: `files.json` agrees with the files.
    const grammar = await site(async ({ dir }) => {
      const [name] = (await readdir(join(dir, "packages"))) as [string];
      const file = join(dir, "packages", name, "echo.tmLanguage.json");
      await writeFile(file, `${await readFile(file, "utf8")}\n`);
    });
    const manifest = await site(async ({ dir }) => {
      const [name] = (await readdir(join(dir, "packages"))) as [string];
      const file = join(dir, "packages", name, "manifest.json");
      await writeFile(file, `${await readFile(file, "utf8")}\n`);
    });
    for (const [root, file, by] of [
      [grammar, "echo.tmLanguage.json", "the manifest of echo"],
      [manifest, "manifest.json", "index.json"],
    ] as const)
      expect(await failures(root)).toEqual([
        {
          check: expect.stringMatching(new RegExp(`^file packages/echo\\..*/${file}$`)),
          ok: false,
          message: expect.stringMatching(new RegExp(`^its sha256 is not .*, which ${by} names`)),
        },
      ]);
    const broken = await site();
    await writeFile(join(broken, "paidia", "index.json"), '{"paidia":1}');
    expect((await failures(broken))[0]?.check).toBe("the directory at /paidia/");
  });

  it("fails an index that gives a package other aliases than its manifest", async () => {
    const root = await site();
    const path = join(root, "paidia", "index.json");
    const text = await readFile(path, "utf8");
    await writeFile(path, text.replace(/"aliases": \[[^\]]*\]/, '"aliases": ["other"]'));
    expect(await failures(root)).toMatchObject([
      { check: "package echo", message: expect.stringMatching(/\["other"\], its manifest's \[/) },
      { check: "files", message: "changed since the build: index.json" },
    ]);
  });

  it("holds nginx, Caddy and Apache to the file headers.json renders for the base, and says where it is", async () => {
    const root = await site();
    const dir = join(root, "paidia");
    const data = JSON.parse(await readFile(join(dir, "headers.json"), "utf8")) as HeadersData;
    await rm(join(dir, "headers"), { recursive: true, force: true });
    expect((await failures(root, { base: "/paidia/", host: "nginx" }))[0]?.message).toContain(
      `write it with mkdir -p ${join(dir, "headers")} && paidia headers `,
    );
    await mkdir(join(dir, "headers"));
    for (const [host, name] of Object.entries(SERVER_FILES) as [Host, string][]) {
      const file = join(dir, name);
      const failed = () => failures(root, { base: "/paidia/", host });
      expect(await failed()).toEqual([
        {
          check: name,
          ok: false,
          message: `there is no ${file}: write it with paidia headers ${dir}/ --base /paidia/ --host ${host} > ${file}`,
        },
      ]);
      const text = renderFor(host, data, { base: "/paidia/" });
      await writeFile(file, text);
      expect(await failed(), host).toEqual([]);
      await writeFile(file, `${text}# edited\n`);
      expect((await failed())[0]?.message, host).toContain(`${file} differs`);
    }
    // Apache alone reads one deeper in the directory.
    const planted = join(dir, "packages", ".htaccess");
    await writeFile(planted, "");
    expect((await failures(root, { base: "/paidia/", host: "apache" }))[0]?.message).toContain(
      `${planted} is not the build's`,
    );
  });
});

/** The headers that isolate a page whole, as `_headers` lines for `/page/`. */
const ISOLATED =
  "\n/page/*\n  Cross-Origin-Opener-Policy: same-origin\n  Cross-Origin-Embedder-Policy: require-corp\n";

type Worker = { serves: string[]; variants: { requires?: string[] }[]; remote?: object };
/** The echo package with every variant asking for threads, each worker after `change`. */
const threadedEcho = (change: (worker: Worker) => void = () => {}) =>
  echoPackage((source) => {
    for (const worker of source.workers as Worker[]) {
      for (const variant of worker.variants) variant.requires = ["threads"];
      change(worker);
    }
  });

describe("a page isolated whole (docs/hosts.md, Threads)", () => {
  it("passes with both headers and a frame that loads there, and fails without either", async () => {
    const of = async (lines: string, packages?: string[], options: object = {}) => {
      const root = await site((parts) => {
        parts.headers += lines;
      }, packages && { packages });
      return (await verifySite(root, { base: "/paidia/", ...options }))
        .filter((f) => !f.ok || f.check === "isolated pages")
        .map((f) => `${f.check}: ${f.message}`);
    };
    const threads = [await threadedEcho()];
    expect(await of("", threads)).toEqual([]);
    expect(await of(ISOLATED, threads)).toEqual([
      "isolated pages: 1 page isolated whole, by both headers",
    ]);
    const alone = ISOLATED.replace(/ {2}Cross-Origin-Opener-Policy: .*\n/, "");
    expect(await of(alone, threads)).toEqual([
      expect.stringMatching(
        /^page \/page\/: is sent Cross-Origin-Embedder-Policy: require-corp and Cross-Origin-Opener-Policy: none, which do not isolate it/,
      ),
    ]);
    expect(await of(ISOLATED)).toEqual([
      expect.stringMatching(
        /^page \/page\/: .* no frame that carries it: no playground of echo on it can run$/,
      ),
    ]);
  });

  it("fails no page or embed page whose code or items still show", async () => {
    const embedder = (value: string) => `  Cross-Origin-Embedder-Policy: ${value}\n`;
    const of = async (lines: string, page?: string, build: Parameters<typeof site>[1] = {}) => {
      const root = await site((parts) => {
        parts.page = page ? parts.page.replace(/<paidia-playground.*/, page) : parts.page;
        // Before the directory's rules, which take the header off its own documents.
        parts.headers = `${lines}${parts.headers}`;
      }, build);
      return (await verifySite(root, { base: "/paidia/" }))
        .filter((f) => !f.ok || f.warning)
        .map((f) => `${f.ok ? "warns" : "fails"} ${f.check}: ${f.message}`);
    };
    // The browser's own default says nothing, on a page, a frame or the embed page; nor does a value
    // no browser reads.
    const added = await embedOptions();
    const both = await site((parts) => {
      parts.headers = parts.headers
        .replace("/*\n", `/*\n${embedder("unsafe-none")}`)
        .replace("embed/*\n", `embed/*\n${embedder("require-corp").repeat(2)}`);
    }, added);
    expect(await failures(both)).toEqual([]);

    const remote = await echoPackage((source) => {
      for (const worker of source.workers as Worker[]) worker.remote = { build: "0".repeat(64) };
    });
    const items = '<paidia-output language="echo"></paidia-output>';
    const alone = `\n/page*\n${embedder("require-corp")}`;
    const cases: [string, string | undefined, Parameters<typeof site>[1], RegExp][] = [
      [ISOLATED, items, {}, /: an item that needs a frame, HTML, is not drawn there$/],
      [alone, items, {}, /: an item that needs a frame, HTML, is not drawn there$/],
      [alone, undefined, { packages: [remote] }, /: code runs only on a remote$/],
      // No browser reads the value of two rules, so the page is not isolated, and its frames load.
      [`${alone}${ISOLATED}`, undefined, {}, /require-corp, require-corp, which no browser reads/],
    ];
    for (const [lines, page, build, words] of cases)
      expect(await of(lines, page, build)).toEqual([
        expect.stringMatching(new RegExp(`^warns page /page/: .*${words.source}`)),
      ]);

    // A remote for one language runs no other: the page's own count.
    const away = await echoPackage((source) => {
      Object.assign(source, { id: "away", aliases: ["far"] });
      for (const worker of source.workers as Worker[]) worker.remote = { build: "0".repeat(64) };
    });
    const two = { packages: [await echoPackage(), away] };
    const element = (language: string) =>
      `<paidia-playground language="${language}">x</paidia-playground>`;
    const block =
      '<script type="module"></script><pre><code class="hl language-echo">x</code></pre>';
    const stuck = /^fails page \/page\/: .*: no playground of echo on it can run$/;
    for (const [page, words] of [
      [element("far"), /^warns .*: code runs only on a remote$/],
      [element("echo"), stuck],
      [element("far") + element("echo"), stuck],
      [element("far") + block, stuck],
    ] as const)
      expect(await of(alone, page, two), page).toEqual([expect.stringMatching(words)]);
  });
});

describe("what the live site answers (--online)", () => {
  const base = "/paidia/";
  const listen = async (handler: RequestListener): Promise<string> => {
    const server = createServer(handler);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    onTestFinished(() => {
      server.closeAllConnections();
      server.close();
    });
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  };
  type Change = (answer: Response, path: string) => Response | Promise<Response>;
  /** `root` on a host that serves `x.html` at `x` and reads `headers`, its answers after `change`. */
  const live = async (root: string, change: Change = (answer) => answer, headers?: string) => {
    const text = headers ?? (await readFile(join(root, "_headers"), "utf8"));
    const { blocks } = parseHeadersFile(text);
    const files = serveDirectory(root, {
      htmlHandling: "cloudflare",
      siteHeaders: (path) => headersAt(path, blocks),
    });
    return toNodeHandler(async (request) => {
      const answer = (await files(request)) ?? new Response(null, { status: 404 });
      return change(answer, new URL(request.url).pathname);
    });
  };
  /** A change of the answers whose path matches: their headers, and their text when `edit` gives one. */
  const at =
    (path: RegExp, edit: (headers: Headers, text: string) => unknown): Change =>
    async (answer, asked) => {
      if (answer.status !== 200 || !path.test(asked)) return answer;
      const headers = new Headers(answer.headers);
      const text = await answer.text();
      const edited = edit(headers, text);
      headers.delete("Content-Length");
      // As bytes: a string would bring a type of its own.
      return new Response(Buffer.from(typeof edited === "string" ? edited : text), { headers });
    };
  const found = async (root: string, change?: Change, options: object = {}) =>
    (
      await failures(root, { base, online: await listen(await live(root, change)), ...options })
    ).map((f) => `${f.check}: ${f.message}`);
  let whole: Promise<string> | undefined;
  /** One site with the framed embed's page, a page isolated whole and frames for threads. */
  const wholeSite = () =>
    (whole ??= (async () =>
      site(
        (parts) => {
          parts.headers = parts.headers.replace(/ {2}X-Frame-Options: .*\n/, "") + ISOLATED;
        },
        { packages: [await threadedEcho()], ...(await embedOptions()) },
      ))());

  it("passes the site as it is served, and asks nothing but GET, with no cookie, a few at a time", async () => {
    const root = await wholeSite();
    const asked: IncomingMessage[] = [];
    let running = 0;
    let most = 0;
    // Counted until just before the answer goes out: the next request may come before its end is seen.
    const handler = await live(root, async (answer) => {
      await new Promise((resolve) => setTimeout(resolve, 5)); // requests that may overlap do
      running--;
      return answer;
    });
    const online = await listen((request, response) => {
      asked.push(request);
      most = Math.max(most, ++running);
      response.setHeader("Set-Cookie", "seen=1");
      handler(request, response);
    });
    const findings = await verifySite(root, { base, online });
    expect(findings.filter((f) => !f.ok)).toEqual([]);
    expect(findings.map((f) => f.check)).toEqual(
      expect.arrayContaining(["index.json at /paidia/index.json", `frame headers (${online})`]),
    );
    const { frames, isolatedFrames } = JSON.parse(
      await readFile(join(root, "paidia", "index.json"), "utf8"),
    ) as Record<string, Record<string, string>>;
    const documents = [frames, isolatedFrames].flatMap((listed) =>
      Object.values(listed ?? {}).map((path) => base + path),
    );
    // For how they are cached, one file each of the other rules.
    const cached = /^\/paidia\/(element|chunks|blobs|packages)\//;
    const urls = asked.map((r) => r.url ?? "");
    expect(urls.flatMap((url) => cached.exec(url)?.[1] ?? []).toSorted()).toEqual([
      "blobs",
      "chunks",
      "element",
      "packages",
    ]);
    expect(new Set(urls.filter((url) => !cached.test(url)))).toEqual(
      new Set([
        "/paidia/index.json",
        "/paidia-verify-no-such-page",
        "/page/",
        "/paidia/embed/",
        "/paidia/embed/index.html",
        ...documents,
        ...documents.map((path) => path.replace(".html", "")),
      ]),
    );
    for (const { method, headers } of asked) {
      expect([method, headers["user-agent"]]).toEqual(["GET", "paidia-verify"]);
      expect(Object.keys(headers)).not.toEqual(
        expect.arrayContaining([expect.stringMatching(/^(cookie|authorization|referer)$/)]),
      );
    }
    expect(most).toBeLessThanOrEqual(4);
  });

  const WASM = /^\/paidia\/frame\/wasm\//;
  it.each<[string, Change, RegExp, object?]>([
    [
      "drops a frame's policy",
      at(WASM, (headers) => headers.delete("Content-Security-Policy")),
      /^frame wasm at \/paidia\/frame\/wasm\/\w+(\.html)?: is served with no Content-Security-Policy$/,
    ],
    [
      "sends a second policy with a frame's",
      at(WASM, (headers) => headers.append("Content-Security-Policy", "frame-src https:")),
      /^frame wasm at .*: is served with more than one policy: it adds frame-src https:$/,
    ],
    [
      "adds to the end of a frame's header",
      at(WASM, (headers) => headers.append("Permissions-Policy", "interest-cohort=()")),
      /^frame wasm at .*: is served with a Permissions-Policy other than its own: it adds interest-cohort=\(\)$/,
    ],
    [
      "changes a source of a frame's policy",
      at(WASM, (headers) => {
        const own = headers.get("Content-Security-Policy") ?? "";
        headers.set("Content-Security-Policy", own.replace("worker-src blob:", "worker-src *"));
      }),
      /^frame wasm at .*: is served with a Content-Security-Policy other than its own: it adds worker-src \*; it lacks worker-src blob:$/,
    ],
    [
      "sends a frame's header twice",
      at(WASM, (headers) =>
        headers.append("Permissions-Policy", headers.get("Permissions-Policy") ?? ""),
      ),
      /^frame wasm at .*: is served with a Permissions-Policy other than its own: the same parts, in another order or twice$/,
    ],
    [
      "adds X-Frame-Options where the site has it detached",
      at(WASM, (headers) => headers.set("X-Frame-Options", "SAMEORIGIN")),
      /^frame wasm at .*: is sent X-Frame-Options: SAMEORIGIN, which --x-frame-options detach removes$/,
      { xFrameOptions: "detach" },
    ],
    [
      "drops the header that isolates a frame for threads",
      at(/\/frame\/threads\/plain\//, (headers) => headers.delete("Document-Isolation-Policy")),
      /^frame threads\/plain at .*: is served with no Document-Isolation-Policy: its own is isolate-and-require-corp$/,
    ],
    [
      "drops the header with which the renderer's frame opens no connection",
      at(/\/frame\/render\//, (headers) => headers.delete("Connection-Allowlist")),
      /^frame render at .*: is served with no Connection-Allowlist: its own is \(\)$/,
    ],
    [
      "isolates the embed page, whose frames then do not load",
      at(/\/embed\/$/, (headers) => headers.set("Cross-Origin-Embedder-Policy", "require-corp")),
      /^embed page at \/paidia\/embed\/(index\.html)?: is sent Cross-Origin-Embedder-Policy: require-corp, with which it loads no frame and runs nothing: take the header off \/paidia\/embed\/ \(in _headers: ! Cross-Origin-Embedder-Policy\)$/,
    ],
    [
      "drops both headers that isolate a page whole",
      at(/^\/page\//, (headers) => {
        headers.delete("Cross-Origin-Opener-Policy");
        headers.delete("Cross-Origin-Embedder-Policy");
      }),
      /^page \/page\/: is isolated by _headers, and is sent Cross-Origin-Opener-Policy: none and Cross-Origin-Embedder-Policy: none$/,
    ],
    [
      "puts another policy on a page",
      at(/^\/page\//, (headers) => headers.append("Content-Security-Policy", "frame-src https:")),
      /^page \/page\/: its policy does not allow 'self' in frame-src$/,
    ],
    [
      "rewrites a frame document",
      at(WASM, (_, text) => text.replace("</body>", "<script>x</script><p></p></body>")),
      /^frame wasm at \/paidia\/frame\/wasm\/\w+\.html: is not the directory's frame\/wasm\/\w+\.html, byte for byte/,
    ],
    [
      "sends a frame as text",
      at(WASM, (headers) => headers.set("Content-Type", "text/plain; charset=utf-8")),
      /^frame wasm at .*\.html: is sent as text\/plain, not text\/html: a browser runs nothing in it$/,
    ],
    [
      "sends a frame with no type",
      at(WASM, (headers) => headers.delete("Content-Type")),
      /^frame wasm at .*: is sent as no type, not text\/html: a browser runs nothing in it$/,
    ],
    [
      "sends the embed page as a download",
      at(/\/embed\/$/, (headers) => headers.set("Content-Disposition", 'Attachment; filename="a"')),
      /^embed page at .*: is sent as a download \(Content-Disposition: Attachment\): a browser does not show it$/,
    ],
    [
      "holds another version",
      at(/index\.json$/, (_, text) => `${text}\n`),
      /^index\.json at \/paidia\/index\.json: is not the directory's index\.json, byte for byte/,
    ],
    [
      "answers a page with another",
      at(/^\/page\//, () => "<h1>Moved</h1>"),
      /^page \/page\/: is answered with no playground on it: another version is live$/,
    ],
    [
      "answers a page with status 404, and the page",
      ({ body, headers, status }, path) =>
        new Response(body, { headers, status: path === "/page/" ? 404 : status }),
      /^page \/page\/: is answered with status 404$/,
    ],
  ])("fails a server that %s", async (_, change, words, options) => {
    const failed = await found(await wholeSite(), change, options);
    expect(failed.length).toBeGreaterThan(0);
    for (const line of failed) expect(line).toMatch(words);
  });

  it("fails a file whose Cache-Control, sent once or twice, says otherwise than the build's", async () => {
    const root = await site();
    const index = /\/index\.json$/;
    const blob = /\/blobs\//;
    const rows: [RegExp, string, string?][] = [
      [index, "max-age=31536000, immutable", "max-age=31536000, immutable"],
      [index, "Max-Age=0, s-maxage=600", "s-maxage=600"],
      [index, "no-store"],
      [blob, "no-cache", "no-cache"],
      [blob, "private, max-age=600", "private, max-age=600"],
      [blob, 'no-cache="Set-Cookie", no-transform, max-age=63072000'],
    ];
    for (const [path, more, adds] of rows)
      for (const edit of ["append", "set"] as const) {
        const lines = await found(
          root,
          at(path, (headers) => headers[edit]("Cache-Control", more)),
        );
        expect(lines, `${edit} ${more}`).toEqual(
          adds === undefined
            ? []
            : [expect.stringMatching(new RegExp(`^caching of .*take off what adds ${adds}$`))],
        );
      }
    // The header file is read the same way: Cloudflare joins what two of its rules set.
    const joined = await site((parts) => {
      parts.headers = parts.headers.replace("/*\n", "/*\n  Cache-Control: no-store\n");
    });
    const said = (await failures(joined)).map((f) => f.check);
    expect(said).toContainEqual(expect.stringMatching(/^caching of \/paidia\/blobs\//));
    expect(said).not.toContainEqual(expect.stringMatching(/index\.json/));
  });

  it("judges the caching by files of the build alone, whatever else lies beside them", async () => {
    const root = await site();
    // A host may leave out what an operating system wrote.
    for (const directory of ["blobs", "packages"]) {
      await writeFile(join(root, "paidia", directory, ".DS_Store"), "x");
      await writeFile(join(root, "paidia", directory, "!notes.txt"), "x");
    }
    const none: Change = (answer, path) =>
      /DS_Store|notes/.test(path) ? new Response(null, { status: 404 }) : answer;
    expect(await found(root, none)).toEqual([]);
    const lines = await found(
      root,
      at(/\/blobs\//, (h) => h.set("Cache-Control", "no-store")),
    );
    expect(lines).toEqual([expect.stringMatching(/^caching of \/paidia\/blobs\/(?!!|\.)/)]);
  });

  it("fails an .htaccess that is not the build's, in a directory with none of the build's too", async () => {
    const root = await site();
    const planted = join(root, "paidia", "packages", ".htaccess");
    await writeFile(planted, "");
    expect(await found(root, undefined, { host: "apache" })).toEqual([
      `.htaccess: ${planted} is not the build's: Apache would obey it there, so delete it`,
    ]);
  });

  it("warns of a script the host adds to a document whose policy refuses it", async () => {
    const root = await wholeSite();
    const script = "<script>(() => {})()</script>";
    /** What is found where each document gets `added` before the first `mark`. */
    const of = async (mark: string, added = script, host = "cloudflare") => {
      const change = at(/\/(frame|embed)\//, (_, text) => text.replace(mark, () => added + mark));
      const online = await listen(await live(root, change));
      return (await verifySite(root, { base, online, host: host as "none" })).filter(
        (f) => !f.ok || f.warning,
      );
    };
    const warned = [
      {
        check: "frame documents",
        ok: true,
        warning: true,
        message: expect.stringMatching(
          /adds a script, as Cloudflare's .* to: .*frame wasm, .*embed page\. .*Turn it off for \/paidia\//,
        ),
      },
    ];
    for (const mark of ["<meta", "</head>", "</body>"])
      expect(await of(mark), mark).toEqual(warned);
    // With no header the document's own policy is the only one: it refuses what comes after it.
    const onNone = async (mark: string) =>
      (await of(mark, script, "none")).filter((f) => /frame|embed/.test(f.check));
    expect(await onNone("</body>")).toEqual(warned);
    const before = await onNone("<meta");
    expect(before.length).toBeGreaterThan(0);
    // The embed page's policy lets the site's own files run; and this text hides the script after it.
    const others = [await of("</head>", '<script src="/a.js"></script>')];
    others.push(await of("<script", "<script><!--<script></script>"));
    // A document that is not read has no script that counts, and no policy.
    others.push(await of("</body>", MANY));
    for (const found of [before, ...others])
      expect(found).toContainEqual(
        expect.objectContaining({ ok: false, message: expect.stringMatching(/byte for byte/) }),
      );
  });

  it("follows a redirect within the site only", async () => {
    const root = await site();
    const elsewhere: string[] = [];
    const other = await listen((request, response) => {
      elsewhere.push(request.url ?? "");
      response.end();
    });
    const failed = await found(root, (answer, path) =>
      /\/frame\/plain\//.test(path)
        ? new Response(null, { status: 302, headers: { Location: `${other}${path}` } })
        : answer,
    );
    expect(failed).toHaveLength(2);
    for (const line of failed)
      expect(line).toMatch(
        /^frame plain at .*: redirects to http:\S+, outside http:\S+: not followed$/,
      );
    expect(elsewhere).toEqual([]);
    // Nothing more is asked of a site that answers no index.
    const asked: string[] = [];
    const online = await listen((request, response) => {
      asked.push(request.url ?? "");
      response.writeHead(404).end();
    });
    expect(await failures(root, { base, online })).toEqual([
      {
        check: "the directory at /paidia/",
        ok: false,
        message: `${online}/paidia/index.json is answered with status 404`,
      },
    ]);
    expect(asked).toEqual(["/paidia/index.json"]);
  });

  it("prints an address as its origin and path alone, and always a reason", async () => {
    const root = await site();
    const secret = (host: string) => `http://SECRET:SECRET@${host}/login?token=SECRET#SECRET`;
    const to = (location: string) =>
      found(root, (answer, path) =>
        /\/frame\/plain\/\w+\.html$/.test(path)
          ? new Response(null, { status: 302, headers: { Location: location } })
          : answer,
      );
    for (const [location, words] of [
      [secret("other.example"), /redirects to http:\/\/other\.example\/login, outside /],
      [secret("other.example:99999"), /redirects to no address/],
      ["mailto:SECRET@other.example?SECRET", /redirects to a mailto: address, outside /],
    ] as const) {
      const [message, ...others] = await to(location);
      expect(others).toEqual([]);
      expect(message).toMatch(words);
      expect(message).not.toContain("SECRET");
    }
    const reporting = at(/\/frame\/plain\//, (headers) =>
      headers.append("Content-Security-Policy", `report-uri ${secret("r.example")}`),
    );
    const reported = await found(root, reporting);
    expect(reported.length).toBeGreaterThan(0);
    expect(reported.join()).not.toContain("SECRET");

    // What Node.js words itself.
    const spy = vi.spyOn(globalThis, "fetch");
    onTestFinished(() => spy.mockRestore());
    const refused = Object.assign(new Error(""), { code: "ECONNREFUSED" });
    for (const [cause, words] of [
      [new Error(`Invalid URL: ${secret("a.example")}`), "Invalid URL: http://a.example/login"],
      [
        new AggregateError([new Error("connect ECONNREFUSED ::1:80")], ""),
        "connect ECONNREFUSED ::1:80",
      ],
      [new AggregateError([refused], ""), "ECONNREFUSED"],
      [Object.assign(new AggregateError([], ""), { code: "ETIMEDOUT" }), "ETIMEDOUT"],
      [new Error(""), "fetch failed"],
    ] as const) {
      spy.mockRejectedValueOnce(new TypeError("fetch failed", { cause }));
      await expect(askSite("http://a.example")("/", 1)).rejects.toThrow(
        expect.objectContaining({ message: `gives no answer: ${words}` }),
      );
    }
  });

  it("ends a request that is not answered in time", async () => {
    const silent = await listen(() => {});
    await expect(askSite(silent, { withinMs: 50 })("/", 1)).rejects.toThrow(
      "gives no whole answer within 0.05 s",
    );
  });

  it("reads an answer up to a size, as it unpacks it, and no further", async () => {
    const root = await wholeSite();
    // Bytes that do not pack, so little is on its way beyond what was read.
    const noise = randomBytes(1 << 16);
    let sent = 0;
    /** A server that never ends what it sends at a path of `endless`, packed. */
    const never = async (endless: RegExp) => {
      const rest = await live(root);
      return listen((request, response) => {
        if (!endless.test(request.url ?? "")) return rest(request, response);
        response.writeHead(200, { "Content-Type": "text/html", "Content-Encoding": "gzip" });
        const zip = createGzip();
        zip.pipe(response);
        const more = () => {
          if (response.destroyed) return;
          sent += noise.length;
          zip.write(noise);
        };
        zip.on("drain", more);
        response.on("close", () => zip.destroy());
        more();
      });
    };
    const answer = await askSite(await never(/x/))("/x", 100_000);
    expect(answer).toMatchObject({ cut: true, body: { length: 100_000 } });
    const of = async (endless: RegExp) =>
      (await failures(root, { base, online: await never(endless) })).map(
        (f) => `${f.check}: ${f.message}`,
      );
    expect(await of(/\/frame\/plain\/\w+\.html$/)).toContainEqual(
      expect.stringMatching(
        /^frame plain at .*: is not the directory's .*, byte for byte \(it is over 64 KiB longer: read no further\)/,
      ),
    );
    expect(await of(/^\/page\//)).toEqual(["page /page/: is longer than 25 MiB: read no further"]);
    // Each of the page's two paths up to the size, and what was on its way.
    expect(sent / 2 ** 20).toBeGreaterThan(50);
    expect(sent / 2 ** 20).toBeLessThan(100);
  });

  it("ends the whole run in time, and names what it did not read", async () => {
    const timeout = AbortSignal.timeout.bind(AbortSignal);
    const spy = vi.spyOn(AbortSignal, "timeout");
    spy.mockImplementation((ms) => timeout(ms === 600_000 ? 1000 : ms));
    onTestFinished(() => spy.mockRestore());
    const root = await site(async ({ root: to, page }) => {
      for (let i = 0; i < 20; i++) await writeFile(join(to, `p${i}.html`), page);
    });
    const rest = await live(root);
    const online = await listen((request, response) =>
      /^\/p(\d|age)/.test(request.url ?? "") ? undefined : rest(request, response),
    );
    expect(await failures(root, { base, online })).toEqual([
      {
        check: `the site at ${online}`,
        ok: false,
        message: expect.stringMatching(
          /^the 600 s for the whole run were over with 21 addresses not read: (\/p\S+, ){9}\/p\S+ and 11 more$/,
        ),
      },
    ]);
  });

  it.skipIf(process.getuid?.() === 0)("names a page file it cannot read", async () => {
    const root = await site();
    const online = await listen(await live(root));
    await chmod(join(root, "page", "index.html"), 0);
    for (const options of [{ base }, { base, online }])
      expect(await failures(root, options)).toEqual([
        {
          check: "the directory at /paidia/",
          ok: false,
          message: expect.stringMatching(/^page\/index\.html cannot be read: EACCES/),
        },
      ]);
  });

  it("judges a page that it is given the name of by the answer", async () => {
    const root = await site((parts) => {
      parts.page = "<p>drawn by a script";
      parts.headers = parts.headers.replace("frame-src 'self'", "frame-src 'none'");
    });
    const page = { page: ["page/index.html"] };
    const refused = "page /page/: its policy does not allow 'self' in frame-src";
    expect(await found(root, undefined, page)).toContain(refused);
    const gone: Change = (answer, path) =>
      path.startsWith("/page") ? new Response(null, { status: 404 }) : answer;
    expect(await found(root, gone, page)).toEqual(["page /page/: is answered with status 404"]);
  });

  it("refuses what is no origin", async () => {
    for (const online of ["example.org", "https://example.org/docs/", "https://a:b@example.org"])
      await expect(verifySite("/nowhere", { base, online }), online).rejects.toThrow(TypeError);
  });

  it("needs no header file, and reads what nginx sends the pages", async () => {
    const root = await site();
    const headers = await readFile(join(root, "_headers"), "utf8");
    await rm(join(root, "_headers"));
    const on = async (host: "cloudflare" | "nginx", text: string) =>
      (
        await verifySite(root, {
          base,
          host,
          online: await listen(await live(root, undefined, text)),
        })
      )
        .filter((f) => !f.ok || f.warning)
        .map((f) => `${f.check}: ${f.message}`);
    expect(await on("cloudflare", headers)).toEqual([]);
    expect(await on("nginx", headers)).toEqual([]);
    expect(await on("nginx", headers.replace("frame-src 'self'", "frame-src 'none'"))).toEqual([
      "page /page/: its policy does not allow 'self' in frame-src",
    ]);
  });

  it("tells a page from the one a host gives for unknown paths", async () => {
    const blocked = (html: string) =>
      html.replace(/content="[^"]*"/, "content=\"default-src 'none'\"");
    const root = await site(async ({ root: to, page }) => {
      // Two pages of one shell are both there where the host answers them alike.
      for (const file of ["index.html", "shell.html"])
        await writeFile(join(to, file), page.replace("x</", "home</"));
      await writeFile(join(to, "404.html"), page.replace("x</", "not found</"));
      await writeFile(join(to, "foo.html"), blocked(page));
      await mkdir(join(to, "sub"));
      await writeFile(join(to, "sub", "404.html"), blocked(page));
    });
    const headers = await readFile(join(root, "_headers"), "utf8");
    const home = await readFile(join(root, "index.html"));
    /** A server that knows only the files' own paths, and gives `added()` to each page. */
    const online = async (known: (path: string) => boolean, added = () => "") => {
      const files = await live(root, (answer) => answer, headers);
      return listen((request, response) => {
        const path = request.url ?? "";
        if (/^\/(paidia|page)\//.test(path)) return files(request, response);
        const own = path === "/" ? "/index.html" : path;
        const found = known(own) && readFile(join(root, own)).catch(() => undefined);
        void Promise.resolve(found).then((bytes) => {
          response.writeHead(200, { "Content-Type": "text/html" });
          response.end(`${bytes || home}${added()}`);
        });
      });
    };
    const of = async (server: string) =>
      (await failures(root, { base, host: "nginx", online: server }))
        .map((f) => `${f.check}: ${f.message}`)
        .filter((line) => !/does not allow (?!.* in frame-src)/.test(line));
    const wrong = ["foo", "sub/404"].map(
      (page) => `page /${page}: its policy does not allow 'self' in frame-src`,
    );
    const dead = (page: string) =>
      `page /${page}: is answered with the page the host gives for unknown paths: it is not live`;
    let count = 0;
    // As a host's script does, which holds a number of its own in each answer.
    const numbered = () => `<script>n = ${count++}</script>`;
    for (const added of [undefined, () => "<!-- added -->", numbered]) {
      expect(await of(await online(() => true, added))).toEqual(wrong);
      expect(await of(await online((path) => path !== "/foo.html", added))).toEqual([
        dead("foo"),
        wrong[1],
      ]);
    }
    // A host may answer its own page for unknown paths with their status.
    const rest = await live(root, (answer) => answer, headers);
    const statuses = await listen((request, response) => {
      if (!/\/404|no-such/.test(request.url ?? "")) return rest(request, response);
      response.writeHead(404, { "Content-Type": "text/html" });
      readFile(join(root, "404.html")).then((bytes) => response.end(bytes));
    });
    expect(await of(statuses)).toEqual([wrong[0], dead("sub/404")]);
  });

  it("fails a named page that is answered with another, and passes the one a host sends for all", async () => {
    const drawn = (id: string) => `<!doctype html><div id="${id}"></div>`;
    const root = await site((parts) => {
      parts.page = drawn("page");
    });
    await writeFile(join(root, "index.html"), drawn("home"));
    await writeFile(join(root, "200.html"), drawn("other"));
    // Another entry of one app: the home page's HTML with another script.
    await writeFile(join(root, "app.html"), `${drawn("home")}<script src="app.js"></script>`);
    const files = await live(
      root,
      (answer) => answer,
      await readFile(join(root, "_headers"), "utf8"),
    );
    for (const added of ["", "<!-- added -->"]) {
      const online = await listen((request, response) => {
        if (request.url?.startsWith("/paidia/")) return files(request, response);
        response.writeHead(200, {
          "Content-Type": "text/html",
          "Content-Security-Policy": PAGE_POLICY,
        });
        response.end(`${drawn("home")}${added}`);
      });
      const of = async (...page: string[]) =>
        (await failures(root, { base, online, page })).map((f) => `${f.check}: ${f.message}`);
      const dead = (path: string) =>
        `page ${path}: is answered with the page the host gives for unknown paths: it is not live`;
      expect(await of("page/index.html")).toEqual([dead("/page/")]);
      expect(await of("index.html")).toEqual([]);
      expect(await of("app.html")).toEqual([]);
      expect(await of("index.html", "page/index.html")).toEqual([dead("/page/")]);
      if (added === "") expect(await of("200.html")).toEqual([dead("/200")]);
    }
  });

  it("holds a host that sends no headers to that, for the frames", async () => {
    const root = await site((parts) => {
      parts.headers = "";
    });
    expect(await found(root, undefined, { host: "none" })).toEqual([]);
    const added = at(WASM, (headers) => {
      headers.set("Content-Security-Policy", PAGE_POLICY);
    });
    expect(await found(root, added, { host: "none" })).toEqual([
      expect.stringMatching(
        /^frame wasm at .*\.html: is served with a Content-Security-Policy other/,
      ),
      expect.stringMatching(/^frame wasm at .*\w: is served with a Content-Security-Policy other/),
    ]);
    // What a document cannot carry itself, or says too, changes nothing beside its own policy.
    const sends = (value: string, header = "Content-Security-Policy") =>
      found(
        root,
        at(/\/frame\/plain\//, (headers) => headers.set(header, value)),
        { host: "none" },
      );
    for (const value of [
      "frame-ancestors 'self'",
      "frame-ancestors 'self';",
      "upgrade-insecure-requests",
      "upgrade-insecure-requests, sandbox allow-scripts; frame-ancestors 'self'",
    ])
      expect(await sends(value), value).toEqual([]);
    expect(await sends("camera=()", "Permissions-Policy")).toEqual([]);
    // A list of sources stands in for those it leaves out.
    for (const [value, words] of [
      ["default-src 'none'; frame-ancestors 'self'", /: it lacks (?!.*(sandbox|frame-ancestors))/],
      [
        "frame-ancestors 'none'",
        /: it adds frame-ancestors 'none'; it lacks frame-ancestors 'self'$/,
      ],
      ["frame-ancestors 'self', sandbox", /more than one policy: it adds sandbox/],
    ] as const)
      expect(await sends(value), value).toEqual([
        expect.stringMatching(words),
        expect.stringMatching(words),
      ]);
    // No page of such a host opens a frame for threads.
    const own = at(/./, (headers) => headers.set("Cross-Origin-Resource-Policy", "same-origin"));
    expect((await found(await wholeSite(), own, { host: "none" })).join()).not.toContain(
      "threads/",
    );
    const denied = at(WASM, (headers) => headers.set("X-Frame-Options", "DENY"));
    expect(await found(root, denied, { host: "none" })).toContainEqual(
      expect.stringMatching(
        /^frame wasm at .*: is sent X-Frame-Options: DENY and no frame-ancestors/,
      ),
    );
  });
});

describe("a host that sends no headers", () => {
  /** A site as GitHub Pages would serve it: no `_headers`, the policy in a meta. */
  const bare = async (change: (parts: { page: string }) => void = () => {}) => {
    const root = await site((parts) => {
      parts.headers = "";
      change(parts);
    });
    await rm(join(root, "_headers"));
    return root;
  };
  const none = { base: "/paidia/", host: "none" } as const;

  it("passes with no _headers when the page's meta policy comes first", async () => {
    const root = await bare();
    const findings = await verifySite(root, none);
    expect(findings.filter((f) => !f.ok)).toEqual([]);
    expect(findings.map((f) => f.check)).toContain("page meta policies");
    // The same site fails for a host that reads _headers.
    expect((await failures(root)).map((f) => f.check)).toContain("_headers");
  });

  it("warns of a site that is over 1 GB in all, which GitHub Pages does not publish (D257)", async () => {
    const root = await bare();
    const size = 25 * 1024 * 1024;
    // Files with nothing in them take no room on the disk.
    for (let i = 0; i * size < 1e9; i++) {
      await writeFile(join(root, `${i}.zip`), "");
      await truncate(join(root, `${i}.zip`), size);
    }
    const sized = async (options: VerifyOptions) =>
      (await verifySite(root, options)).filter((f) => f.check === "size of the site");
    expect(await sized(none)).toEqual([
      expect.objectContaining({
        ok: true,
        warning: true,
        message: expect.stringMatching(/^10\d\d MB in all.*paidia site --compact/),
      }),
    ]);
    expect(await sized({ base: "/paidia/" })).toEqual([]);
  });

  it("fails a page with no meta policy, or with one after another element", async () => {
    const without = await bare((parts) => {
      parts.page = '<!doctype html><paidia-playground language="echo">x</paidia-playground>';
    });
    expect((await failures(without, none)).map((f) => f.check)).toEqual(["page /page/"]);
    const late = await bare((parts) => {
      parts.page = `<!doctype html><head><script src="/a.js"></script>${parts.page}</head>`;
    });
    expect((await failures(late, none)).map((f) => f.check)).toEqual(["page /page/"]);
    // What an attribute says is no policy, also after a `>` in it.
    const said = await bare((parts) => {
      parts.page = `<!doctype html><head><meta name="description" content="Write http-equiv=content-security-policy content='base-uri x' >">${parts.page}</head>`;
    });
    expect((await failures(said, none)).map((f) => f.message)).toEqual([
      expect.stringContaining("its first head element is not"),
    ]);
    const charset = await bare((parts) => {
      parts.page = `<!doctype html><head><meta charset="utf-8">${parts.page}</head>`;
    });
    expect(await failures(charset, none)).toEqual([]);
  });

  it("fails a meta policy with a directive that a meta policy ignores", async () => {
    const root = await bare((parts) => {
      parts.page = parts.page.replace('content="', 'content="frame-ancestors &#39;none&#39;; ');
    });
    const [found] = await failures(root, none);
    expect(found?.message).toContain("frame-ancestors");
  });

  it("holds a frame document to its own first meta policy", async () => {
    const root = await bare();
    const dir = join(root, "paidia");
    const index = JSON.parse(await readFile(join(dir, "index.json"), "utf8")) as {
      frames: Record<string, string>;
    };
    const path = join(dir, index.frames["plain"] ?? "");
    const html = await readFile(path, "utf8");
    await writeFile(path, html.replace("default-src 'none'", "default-src 'none'; connect-src *"));
    expect((await failures(root, none)).map((f) => f.check)).toEqual([
      "files",
      "frame plain meta policy",
      "frame plain document",
    ]);
    await writeFile(path, html.replace(/<meta http-equiv[^>]*>/, ""));
    expect((await failures(root, none)).map((f) => f.check)).toEqual([
      "files",
      "frame plain meta policy",
      "frame plain document",
    ]);
  });
});

describe("a package whose every variant needs threads (D160)", () => {
  const packages = async (change?: (worker: Worker) => void) => [await threadedEcho(change)];
  const NEEDS = /every one needs threads.*Document-Isolation-Policy, and /;

  it("fails where no frame is isolated: threads off, or a host with no headers", async () => {
    const base = "/paidia/";
    const on = async (root: string, options: object = {}) =>
      (await verifySite(root, { base, ...options })).filter((f) => f.check === "variants of echo");
    const auto = await site(undefined, { packages: await packages() });
    expect(await on(auto)).toEqual([]);
    const off = await site(undefined, { packages: await packages(), threads: "off" });
    const listed = await site(undefined, {
      packages: await packages(),
      network: ["https://api.example.org"],
    });
    for (const [found, why] of [
      [await on(off), "built with threads off"],
      [await on(listed), "built with a network list"],
      [await on(auto, { host: "none" }), "sends no headers"],
      [await on(auto, { threads: "off" }), "--threads off"],
    ] as const) {
      expect(found).toEqual([
        { check: "variants of echo", ok: false, message: expect.any(String) },
      ]);
      expect(found[0]?.message).toMatch(NEEDS);
      expect(found[0]?.message).toContain(why);
    }
    // One variant without them is enough.
    const plain = await packages((w) => w.variants.push({ ...w.variants[0], requires: [] }));
    expect(await on(await site(undefined, { packages: plain, threads: "off" }))).toEqual([]);
    // What a remote may run is not said to run nowhere: the workers that serve the outputs count.
    const away = async (role: string) => {
      // One worker for each role, the language server's with no need of threads.
      const split = await echoPackage((source) => {
        const [both] = source.workers as Worker[];
        source.workers = ["outputs", "lsp"].map((serves) => ({
          ...both,
          id: serves,
          serves: [serves],
          variants: both?.variants.map((v) =>
            serves === "outputs" ? { ...v, requires: ["threads"] } : v,
          ),
          ...(serves === role ? { remote: { build: "0".repeat(64) } } : {}),
        })) as typeof source.workers;
      });
      return on(await site(undefined, { packages: [split], threads: "off" }));
    };
    expect(await away("outputs")).toMatchObject([
      { ok: true, warning: true, message: expect.stringMatching(/only on a remote$/) },
    ]);
    expect(await away("lsp")).toMatchObject([{ ok: false }]);
  });
});

describe("the site's remote (--remote)", () => {
  /** The address of a server that answers `info` as a remote with these engines does. */
  async function remote(engines: { id: string; build: string }[], more: object = {}) {
    const info = { "paidia-remote": 1, version: "1.0.0", engines, ...more };
    const server = createServer((request, response) =>
      request.url === "/remote/info"
        ? response.setHeader("Content-Type", "application/json").end(JSON.stringify(info))
        : response.writeHead(404).end(),
    );
    await new Promise<void>((resolve) => void server.listen(0, "127.0.0.1", resolve));
    onTestFinished(() => void server.close());
    return `ws://127.0.0.1:${(server.address() as AddressInfo).port}/remote/`;
  }
  /** What is found of a site with the `echo` package made so, by the address of its remote. */
  async function checked(change: Parameters<typeof echoPackage>[0]) {
    const packages = [await echoPackage(change)];
    const build = createHash("sha256")
      .update(await readFile(join(packages[0] as string, "manifest.json")))
      .digest("hex");
    const root = await site(undefined, { packages });
    const found = async (address: string, origin = new URL(address.replace("ws", "http")).origin) =>
      (await verifySite(root, { base: "/paidia/", remote: address, origin })).filter(
        ({ check, ok, warning }) => !ok || warning || check.startsWith("remote"),
      );
    return { build, found };
  }
  const away: Parameters<typeof echoPackage>[0] = (source) => {
    for (const worker of source.workers)
      Object.assign(worker, { variants: [], remote: { build: "0".repeat(64) } });
  };

  it("holds this build of each package that only a remote runs; for another its lack is a warning", async () => {
    const { build, found } = await checked(away);
    expect(await found(await remote([{ id: "echo", build }]))).toMatchObject([
      { ok: true, message: expect.stringContaining("the site's build of echo; 1 pages") },
    ]);
    const lacks = `does not hold the site's build of echo (${build.slice(0, 12)}…)`;
    const old = [{ id: "echo", build: "a".repeat(64) }];
    expect(await found(await remote(old))).toMatchObject([
      { ok: false, message: `it ${lacks}, only 1 other, and only a remote runs Echo` },
    ]);
    const both = await checked((source) => {
      for (const worker of source.workers)
        Object.assign(worker, { remote: { build: "0".repeat(64) } });
    });
    expect(await both.found(await remote([], { maintenance: true }))).toMatchObject([
      { ok: true, warning: true, message: expect.stringContaining("runs in the browser alone") },
      { ok: true, warning: true, message: expect.stringContaining("in maintenance") },
      { ok: true },
    ]);
  });

  it("fails for one that does not answer as a remote, and for a page whose policy lacks its address", async () => {
    const { build, found } = await checked(away);
    const address = await remote([{ id: "echo", build }]);
    expect(await found(address, "https://example.org")).toMatchObject([
      {
        check: "page /page/",
        ok: false,
        message: expect.stringContaining(new URL(address).origin),
      },
    ]);
    expect(await found(address.replace("/remote/", "/"))).toMatchObject([
      { ok: false, message: "answers /info with 404" },
    ]);
  });

  it("is reached by what the browsers take: a WebSocket's source, *, or 'self' on the same host", () => {
    const at = (source: string, address = "wss://run.example.org/remote/") =>
      reaches(`connect-src ${source}`, new URL(address), "https://run.example.org");
    for (const source of [
      "*",
      "'self'",
      "wss:",
      "ws:",
      "wss://run.example.org",
      "WSS://Run.example.org:443/remote/",
      "wss://*.example.org:*",
      "ws://run.example.org",
    ])
      expect(at(source), source).toBe(true);
    for (const source of [
      "'none'",
      "https:",
      "https://run.example.org",
      "run.example.org",
      "wss://example.org",
      "wss://run.example.org:8443",
      "wss://run.example.org/remote",
    ])
      expect(at(source), source).toBe(false);
    expect(at("'self'", "ws://run.example.org/")).toBe(false);
    expect(reaches("default-src 'self'", new URL("wss://run.example.org/"))).toBe(false);
    expect(reaches("img-src blob:", new URL("wss://run.example.org/"))).toBe(true);
  });

  it("is a source that every page must allow where the directory names it (connectSrc)", async () => {
    const root = await site(undefined, { connectSrc: ["wss://run.example.org"] });
    expect((await failures(root)).map((f) => f.message)).toContain(
      "its policy does not allow wss://run.example.org in connect-src",
    );
  });
});

describe("the frame documents an index names (D68)", () => {
  /** A site whose index names `html` as its `kind` frame, at `frame/<kind>/<name>`. */
  async function naming(
    html: (own: string) => string,
    name?: (text: string) => string,
    kind = "wasm",
  ) {
    const root = await site();
    const dir = join(root, "paidia");
    const index = JSON.parse(await readFile(join(dir, "index.json"), "utf8")) as {
      frames: Record<string, string>;
    };
    const text = html(await readFile(join(dir, index.frames[kind] ?? ""), "utf8"));
    const hash = createHash("sha256")
      .update(text + FRAME_HEADERS)
      .digest("hex")
      .slice(0, 12);
    const path = `frame/${kind}/${name?.(text) ?? hash}.html`;
    await writeFile(join(dir, path), text);
    index.frames[kind] = path;
    await writeFile(join(dir, "index.json"), JSON.stringify(index));
    return (await failures(root)).filter((f) => f.check === `frame ${kind} document`);
  }

  it("passes the framework's own", async () => {
    expect(await naming((own) => own)).toEqual([]);
    expect(await naming((own) => own, undefined, "render")).toEqual([]);
  });

  it.each([
    ["no nested frame", (own: string) => own.replace(/<iframe[^>]*><\/iframe>/, "")],
    [
      "a nested frame sandboxed otherwise",
      (own: string) =>
        own.replace('sandbox="allow-scripts"', 'sandbox="allow-scripts allow-popups"'),
    ],
  ])("fails a renderer document with %s", async (_, html) => {
    const found = await naming(html, undefined, "render");
    expect(found[0]?.message).toMatch(/one <iframe sandbox="allow-scripts">/);
  });

  it.each([
    [
      "a page with no policy",
      () => "<!doctype html><script>fetch('https://evil.example')</script>",
    ],
    [
      "another script under the kind's policy",
      (own: string) => own.replace(/<script>[\s\S]*<\/script>/, "<script>/* other */</script>"),
    ],
    [
      "the policy of another kind",
      (own: string) => own.replace("'wasm-unsafe-eval'", "'wasm-unsafe-eval' 'unsafe-eval'"),
    ],
    [
      "a nested frame",
      (own: string) => own.replace("<body>", '<body><iframe src="https://evil.example/"></iframe>'),
    ],
    [
      "a second script",
      (own: string) => own.replace("</body>", "<script src=x.js></script></body>"),
    ],
  ])("fails one that holds %s", async (_, html) => {
    const found = await naming(html);
    expect(found).toHaveLength(1);
    expect(found[0]?.message).toMatch(/is not the framework's frame document/);
  });

  it("fails one not named by its content and headers", async () => {
    const found = await naming(
      (own) => own,
      () => "0123456789ab",
    );
    expect(found[0]?.message).toMatch(
      /its name is not the hash of its content and this version's headers/,
    );
  });
});

describe("a host's reading of _headers", () => {
  /** What each product of `host` sends at a path by a file: no name where all send the same. */
  const sent = (host: Host, path: string, text: string) =>
    readAt(path, readingsOf(host, parseHeadersFile(text).blocks)).map(({ product, headers }) => [
      product,
      headers,
    ]);

  it("runs the rules in the host's order, and leaves out another host's (D190)", () => {
    const file =
      "# a comment\n/*\n  A: 1\n  ! B\n/a/*\n  ! A\n  A: 2\nhttps://x.example/*\n  C: 3\n";
    expect(sent("cloudflare", "/a/b", file)).toEqual([[undefined, { A: "2" }]]);
    expect(sent("cloudflare", "/z", file)).toEqual([[undefined, { A: "1" }]]);
    // Netlify has no detach, and a later rule's value takes the place of an earlier one's.
    const kept = "/*\n  A: 1\n  B: 1\n/a/*\n  ! B\n  A: 2\n";
    expect(sent("netlify", "/a/b", kept)).toEqual([[undefined, { A: "2", B: "1" }]]);
    // Workers static assets: `*` before a letter and a letter before a host's name, whatever the file says.
    expect(sent("cloudflare", "/a/b", "/a/*\n  ! A\n  A: 2\n/*\n  A: 1\n")).toEqual([
      ["Cloudflare Workers", { A: "2" }],
      ["Cloudflare Pages", { A: "2, 1" }],
    ]);
    // Two blocks of one pattern: one rule there, and on Pages the last alone.
    expect(sent("cloudflare", "/a", "/a\n  A: 1\n  B: 1\n/a\n  ! B\n  A: 2\n")).toEqual([
      ["Cloudflare Workers", { A: "1, 2", B: "1" }],
      ["Cloudflare Pages", { A: "2" }],
    ]);
  });

  it("takes a rule's own paths in place of its pattern, where its host has patterns of another kind", () => {
    const rules = [
      { pattern: "/:path*", paths: /^\/a(?:\/[^/]+)*$/, detach: [], set: { A: "1" } },
      { pattern: "/a/*", detach: [], set: { A: "2" } },
    ];
    expect(readAt("/a", readingsOf("netlify", rules))).toEqual([{ headers: { A: "1" } }]);
    expect(readAt("/a/b", readingsOf("netlify", rules))).toEqual([{ headers: { A: "2" } }]);
    expect(readAt("/b", readingsOf("netlify", rules))).toEqual([{ headers: {} }]);
  });

  it("gives each frame, the embed page and the pages their own headers beside the site's, by the rendered rules (D190)", async () => {
    const SITE = `/*\n  Content-Security-Policy: ${PAGE_POLICY}\n  Cross-Origin-Resource-Policy: same-site\n  Referrer-Policy: no-referrer\n`;
    const COEP = "  Cross-Origin-Embedder-Policy: require-corp\n";
    const checked = async (host: Host, edit: (rendered: string) => string, base = "/paidia/") => {
      const root = await site(
        async (parts) => {
          const data = JSON.parse(await readFile(join(parts.dir, "headers.json"), "utf8"));
          parts.headers = edit(renderFor(host, data, { base }));
        },
        await embedOptions(),
      );
      const findings = await verifySite(root, { base, directory: "/paidia/", host });
      return findings.filter((f) => !f.ok || f.warning).map((f) => `${f.check}: ${f.message}`);
    };
    const frame = "frame wasm at /paidia/frame/wasm/";
    for (const host of ["cloudflare", "netlify"] as const)
      expect(await checked(host, (rendered) => `${SITE}${rendered}`), host).toEqual([]);
    // Netlify takes no header off a path: there the rules' own neutral value replaces the site's.
    const DIP = "  Document-Isolation-Policy: isolate-and-require-corp\n";
    for (const host of ["cloudflare", "netlify"] as const)
      expect(await checked(host, (rendered) => `${SITE}${COEP}${DIP}${rendered}`), host).toEqual([
        expect.stringMatching(/^page \/page\/: is sent Cross-Origin-Embedder-Policy/),
      ]);
    // A site's own list of connections: of two joined Chromium reads the first (D232), so the renderer
    // frame's rule takes the site's off. A file without that line is wrong on Cloudflare; Netlify sends the later one.
    const LIST = '  Connection-Allowlist: ("https://api.example")\n';
    const joined = (rendered: string) =>
      `${SITE}${LIST}${rendered.replace("  ! Connection-Allowlist\n", "")}`;
    for (const host of ["cloudflare", "netlify"] as const)
      expect(await checked(host, (rendered) => `${SITE}${LIST}${rendered}`), host).toEqual([]);
    expect(await checked("netlify", joined)).toEqual([]);
    expect(
      (await checked("cloudflare", joined)).map((finding) => finding.replace(/ at \S+:/, ":")),
    ).toEqual(
      Array(2).fill(
        'frame render: is served with a Connection-Allowlist other than its own: it adds ("https://api.example")',
      ),
    );
    // The rules before the site's: right on Workers alone.
    const before = await checked("cloudflare", (rendered) => `${rendered}${SITE}`);
    expect(before).toContainEqual(
      expect.stringMatching(`^${frame}.* on Cloudflare Pages: is served with more than one policy`),
    );
    expect(before.join("\n")).not.toContain("on Cloudflare Workers:");
    expect(before).toContainEqual(
      expect.stringMatching(/^_headers order: Cloudflare Workers runs/),
    );
    // `%` comes before `*`: under such a base the site's `/*` runs last on Workers.
    expect(
      await checked("cloudflare", (rendered) => `${SITE}${rendered}`, "/%C3%A9/paidia/"),
    ).toContainEqual(
      expect.stringMatching(
        /^frame wasm at .* on Cloudflare Workers: is served with more than one/,
      ),
    );
  });

  it("reads each page's policy as the host sends it: a placeholder, a splat in the middle", async () => {
    const root = await site(async (parts) => {
      const rules = rulesFor({ headers: 1, rules: HOST_READING.rules, page: {} }, { base: "/" });
      parts.headers += toHeadersFile(rules);
      for (const { path } of HOST_READING.rows) {
        await mkdir(join(parts.root, dirname(path)), { recursive: true });
        await writeFile(join(parts.root, `${path}.html`), parts.page);
      }
    });
    const narrowed = HOST_READING.rows.filter((row) => row.headers["Content-Security-Policy"]);
    expect(new Set((await failures(root)).map((f) => f.check))).toEqual(
      new Set(narrowed.map((row) => `page ${row.path}`)),
    );
  });
});

describe("a host whose rules are in the site's own JSON file (D254)", () => {
  /** A site and its file beside it: `headers` and more, then the directory's rules by the command, unless `bare`. */
  async function around(
    host: "vercel" | "firebase",
    settings: { headers?: unknown[]; [name: string]: unknown },
    {
      bare = false,
      options = {},
    }: { bare?: boolean; options?: Parameters<typeof verifySite>[1] } = {},
  ) {
    const root = await site(
      (parts) => {
        parts.page = '<!doctype html><paidia-playground language="echo">x</paidia-playground>';
      },
      await embedOptions(),
    );
    const hostFile = join(await mkdtemp(join(tmpdir(), "host-")), SITE_FILES[host]);
    await writeFile(
      hostFile,
      JSON.stringify(host === "vercel" ? settings : { hosting: settings }, null, 2),
    );
    const checked = async (more: Parameters<typeof verifySite>[1] = {}) =>
      (await verifySite(root, { base: "/paidia/", host, hostFile, ...options, ...more }))
        .filter((f) => !f.ok || f.warning)
        .map((f) => `${f.check}: ${f.message}`.replaceAll(hostFile, "FILE"));
    /** Runs the command that a finding names. */
    const mend = async (finding = "") => {
      const [, command = ""] = /: run paidia (.*), and commit/.exec(finding) ?? [];
      const words = command.replaceAll("FILE", hostFile).match(/"[^"]*"|\S+/g) ?? [];
      const io = { out: () => {}, err: () => {} };
      expect(
        await run(
          words.map((word) => word.replaceAll('"', "")),
          io,
        ),
        finding,
      ).toBe(0);
    };
    if (!bare) await mend((await checked())[0]);
    return { root, hostFile, checked, mend };
  }
  const policy = (source: string, value = PAGE_POLICY) => ({
    source,
    headers: [{ key: "Content-Security-Policy", value }],
  });
  const all = { vercel: "/(.*)", firebase: "**" };

  it("passes once the file holds the directory's rules as the build gives them, and else names the command that mends it", async () => {
    for (const host of ["vercel", "firebase"] as const) {
      const site = [
        policy(all[host]),
        {
          source: all[host],
          headers: [{ key: "Cross-Origin-Resource-Policy", value: "same-site" }],
        },
      ];
      const { hostFile, checked, mend } = await around(host, { headers: site }, { bare: true });
      const [stale, ...more] = await checked();
      expect(stale, host).toMatch(/^FILE: does not hold the rules that headers\.json gives/);
      expect(more, host).toEqual([]);
      await mend(stale);
      expect(await checked(), host).toEqual([]);
      // Another option of the site's, a value of two words: the command says it.
      const wider = { embedAncestors: "'self' https://example.org" };
      const [other] = await checked(wider);
      await mend(other);
      expect(await checked(wider), host).toEqual([]);
      await rm(hostFile);
      expect(await checked(), host).toEqual([
        expect.stringMatching(/^FILE: there is no such file: run paidia headers /),
        expect.stringMatching(/^pages' policy: \/page\/: no Content-Security-Policy/),
      ]);
      await writeFile(hostFile, "{");
      expect(await checked(), host).toEqual([
        expect.stringMatching(
          /^FILE: was not read: it is no JSON.*what paidia headers \S+ --base \/paidia\/ --host \w+ prints/,
        ),
      ]);
    }
  });

  it("judges a page by the site's own rules for it, at the path the host sends it at, and names a rule it does not read", async () => {
    const open = PAGE_POLICY.replace("frame-src 'self'", "frame-src *");
    const last = await around("vercel", { headers: [policy("/(.*)", open), policy("/page/")] });
    // Sent without the slash as well, where the second rule is not for it.
    expect(await last.checked()).toEqual([
      expect.stringMatching(/^page \/page: its frame-src allows any host/),
    ]);
    const unslashed = await around("vercel", {
      trailingSlash: false,
      headers: [policy("/(.*)", open), policy("/page")],
    });
    expect(await unslashed.checked()).toEqual([
      expect.stringMatching(/^FILE: has "trailingSlash": false, which leads \/paidia\/embed\/ to/),
    ]);
    const odd = await around("vercel", {
      routes: [],
      headers: [policy("/(.*)"), { ...policy("/:lang(en|de)/(.*)"), missing: [] }],
    });
    expect(await odd.checked()).toEqual([
      expect.stringMatching(
        /^FILE: headers\[1\], \/:lang.* sets content-security-policy, and is left out/,
      ),
      expect.stringMatching(/^FILE: has `routes`/),
    ]);
  });

  it("is no option of another host's", async () => {
    await expect(verifySite(".", { base: "/", hostFile: "a" })).rejects.toThrow(
      /for vercel and firebase/,
    );
  });
});

describe("a page's policy", () => {
  it("allows a source by the directive, its fallbacks, or none at all", () => {
    expect(allows("default-src 'none'", "frame-src", "'self'")).toBe(false);
    expect(allows("default-src 'none'; child-src 'self'", "frame-src", "'self'")).toBe(true);
    expect(allows("script-src 'self'", "connect-src", "'self'")).toBe(true);
    expect(allows("connect-src *", "connect-src", "https://run.example.org")).toBe(true);
    expect(allows("img-src *", "img-src", "blob:")).toBe(false);
    expect(allows("connect-src 'self'", "connect-src", "https://run.example.org")).toBe(false);
  });
});
