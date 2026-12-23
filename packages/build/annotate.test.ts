import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { renderStatic } from "../static/index.ts";
import { annotatePage, withBoxes } from "./annotate.ts";
import { assemble, type ManifestSource } from "./assemble.ts";
import { run } from "./cli.ts";
import { echoEngines } from "./fixtures.ts";
import { buildPages, type PagesOptions } from "./pages.ts";

/** A playgrounds directory with the echo fixture as its one package, and a site of one page. */
type Block =
  | string
  | {
      code: string;
      language?: string;
      attributes?: Record<string, string>;
      /** The site's own attributes of the element (a `session` is no content's). */
      site?: Record<string, string>;
    };

async function site(
  blocks: Block[],
  server?: (text: string) => string,
  change: (source: ManifestSource) => void = () => {},
) {
  const dir = await mkdtemp(join(tmpdir(), "annotate-"));
  const pkg = join(dir, "packages", "echo");
  await cp(join(import.meta.dirname, "..", "conformance", "fixtures", "echo"), pkg, {
    recursive: true,
  });
  const source = JSON.parse(await readFile(join(pkg, "source.json"), "utf8")) as ManifestSource;
  change(source);
  if (server)
    await writeFile(join(pkg, "server.js"), server(await readFile(join(pkg, "server.js"), "utf8")));
  await assemble(pkg, source);
  await writeFile(
    join(dir, "index.json"),
    JSON.stringify({ packages: [{ id: "echo", aliases: [], path: "packages/echo/" }] }),
  );
  const out = join(dir, "site");
  await mkdir(out);
  const html = blocks
    .map((block, i) => {
      const {
        code,
        language = "echo",
        attributes = {},
        site = {},
      } = typeof block === "string" ? { code: block } : block;
      return renderStatic(
        { language, code, attributes: { id: `p${i + 1}`, ...attributes } },
        { notes: { comment: "//" }, attributes: site },
      );
    })
    .join("\n");
  await writeFile(join(out, "index.html"), html);
  return { dir, out, page: join(out, "index.html") };
}

const quiet = { warn: () => {}, diagnosticsMs: 500 };

const annotateSite = (out: string, options: PagesOptions) =>
  buildPages(out, { only: ["notes"], ...options });

describe("notes answered at build time (D96)", () => {
  it("writes hover and completion answers into the notes and under the lines, once", async () => {
    const { dir, out, page } = await site(["alpha\n// ^?\nbeta e\n//    ^|\n// ^^^"]);
    expect(await annotateSite(out, { playgrounds: dir, ...quiet })).toMatchObject({
      pages: 1,
      notes: 1,
      outputs: 0,
    });
    const html = await readFile(page, "utf8");
    const json = /<template data-notes>([\s\S]*?)<\/template>/.exec(html)?.[1] ?? "";
    const notes = JSON.parse(json) as { kind: string; text?: string; items?: string[] }[];
    // The echo package says how long its document is: the code, without the directive lines.
    expect(notes.find((n) => n.kind === "hover")?.text).toBe("echo: 12 characters");
    expect(notes.find((n) => n.kind === "completion")?.items).toEqual(["echo", "echo-back"]);
    // The code's own text is what it was, and a box follows each answered line.
    expect(html).toMatch(
      /<small class="pg-note pg-note-hover"[^>]*data-text="echo: 12 characters">/,
    );
    expect(html).toMatch(/\n<small class="pg-note pg-note-completion"/);
    expect(await annotateSite(out, { playgrounds: dir, ...quiet })).toMatchObject({
      pages: 0,
      notes: 0,
      outputs: 0,
    });
    expect(await readFile(page, "utf8")).toBe(html);
  });

  it("fails for an error no note expects, naming the page, the playground and the line", async () => {
    const { dir, out, page } = await site(["fine\n!bang\n// ^?"]);
    const escaped = page.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    await expect(annotateSite(out, { playgrounds: dir, ...quiet })).rejects.toThrow(
      new RegExp(`${escaped}: playground "p1": line 2 of the code: unexpected error: a bang`),
    );
  });

  it("lets @noErrors through, and fails a note with no answer or an @errors not reported", async () => {
    const ok = await site(["// @noErrors\n!bang\n// ^?"]);
    await expect(annotateSite(ok.out, { playgrounds: ok.dir, ...quiet })).resolves.toMatchObject({
      pages: 1,
      notes: 1,
      outputs: 0,
    });
    // The echo package offers three labels: a word none of them starts with has no completion.
    const none = await site(["zzz\n// ^|"]);
    await expect(annotateSite(none.out, { playgrounds: none.dir, ...quiet })).rejects.toThrow(
      /playground "p1": line 1 of the code: no completion after "zzz"/,
    );
    const missing = await site(["// @errors: E9\nfine\n// ^?"]);
    await expect(annotateSite(missing.out, { playgrounds: missing.dir, ...quiet })).rejects.toThrow(
      /@errors names E9, which the package did not report/,
    );
  });

  it("waits for an error while the server says it has ranges left to check (D162)", async () => {
    // Says the document is unchecked, publishes the empty list, then, unless it never ends, the
    // whole list, later than `diagnosticsMs`.
    const incremental = (block: string) =>
      site(
        [block],
        (text) =>
          text.replace(
            "function diagnostics(uri) {",
            `function checking(uri, ranges) {
  send({ jsonrpc: "2.0", method: "playground/checking", params: { textDocument: { uri: uri }, ranges: ranges } });
}
function diagnostics(uri) {
  checking(uri, [{ start: { line: 0, character: 0 }, end: { line: 1, character: 0 } }]);
  send({ jsonrpc: "2.0", method: "textDocument/publishDiagnostics", params: { uri: uri, diagnostics: [] } });
  if (documents[uri].indexOf("endless") < 0) setTimeout(function () { whole(uri); checking(uri, []); }, 200);
}
function whole(uri) {`,
          ),
        (source) => {
          const [variant] = source.workers[0]?.variants ?? [];
          (variant as { features?: string[] }).features = ["checking"];
        },
      );
    const limits = { warn: () => {}, diagnosticsMs: 50, timeoutMs: 1000 };
    const late = await incremental("fine\n!bang\n// ^?");
    await expect(annotateSite(late.out, { playgrounds: late.dir, ...limits })).rejects.toThrow(
      /playground "p1": line 2 of the code: unexpected error: a bang/,
    );
    const never = await incremental("endless\n// ^?");
    await expect(annotateSite(never.out, { playgrounds: never.dir, ...limits })).rejects.toThrow(
      /playground "p1": the package was still checking the code after 1000 ms/,
    );
  });

  it("keeps a file beside the code, and refuses it with a package that does not name documentContext", async () => {
    // The code uses the file, which the server is told with it (D179): no error stops the build.
    const block = "// @filename: lib.echo\nx\n// @filename: main.echo\ninclude lib.echo\n// ^?";
    const { dir, out, page } = await site([block]);
    await annotateSite(out, { playgrounds: dir, ...quiet });
    expect(await readFile(page, "utf8")).toContain('<template data-file="lib.echo">x\n</template>');
    const bare = await site([block], (text) =>
      text.replace('features: ["documentContext"]', "features: []"),
    );
    await expect(annotateSite(bare.out, { playgrounds: bare.dir, ...quiet })).rejects.toThrow(
      /playground "p1": @filename needs a package whose workers name the feature "documentContext"/,
    );
  });

  it("fails a hover the server does not answer, and only warns for a language with no package", async () => {
    const silent = await site(["abc\n// ^?"], (text) =>
      text.replace(
        'result: { contents: "echo: " + documents[m.params.textDocument.uri].length + " characters" }',
        "result: null",
      ),
    );
    await expect(annotateSite(silent.out, { playgrounds: silent.dir, ...quiet })).rejects.toThrow(
      /playground "p1": line 1 of the code: no hover at column 4/,
    );
    const warned: string[] = [];
    const none = await site([{ code: "abc\n// ^?", language: "nope" }]);
    await expect(
      annotateSite(none.out, {
        playgrounds: none.dir,
        diagnosticsMs: 500,
        warn: (m) => warned.push(m),
      }),
    ).resolves.toMatchObject({ pages: 0, notes: 0, outputs: 0 });
    expect(warned.join("\n")).toMatch(/no package for nope/);
  });

  it("gives the server the cells depends-on names and each file beside the code (D92, D152)", async () => {
    // The cell the notes build on comes first in the document: "abc", a line break, then "xyzw".
    const cells = await site(["abc", { code: "xyzw\n// ^?", attributes: { "depends-on": "p1" } }]);
    await annotateSite(cells.out, { playgrounds: cells.dir, ...quiet });
    const length = Number(
      /data-text="echo: (\d+) characters"/.exec(await readFile(cells.page, "utf8"))?.[1],
    );
    expect(length).toBeGreaterThanOrEqual("abc\nxyzw".length);
    // A server that names the files beside the code: no document of their own is open.
    const files = await site(
      ["// @filename: lib.echo\nlib\n// @filename: main.echo\nxyzw\n// ^?"],
      (text) =>
        text.replace(
          'result: { contents: "echo: " + documents[m.params.textDocument.uri].length + " characters" }',
          'result: { contents: Object.keys(documents).length + " document, " + contexts[m.params.textDocument.uri].files[0].name }',
        ),
    );
    await annotateSite(files.out, { playgrounds: files.dir, ...quiet });
    expect(await readFile(files.page, "utf8")).toContain('data-text="1 document, lib.echo"');
  });

  it("gives the server the earlier cells of the same session, once each (D201)", async () => {
    const length = async (blocks: Block[]) => {
      const at = await site(blocks);
      await annotateSite(at.out, { playgrounds: at.dir, ...quiet });
      return Number(
        /data-text="echo: (\d+) characters"/.exec(await readFile(at.page, "utf8"))?.[1],
      );
    };
    const earlier = (session: string): Block => ({ code: "abc", site: { session } });
    const own = (site: Record<string, string>, attributes = {}): Block => ({
      code: "xyzw\n// ^?",
      attributes,
      site,
    });
    const alone = await length([own({ session: "nb" })]);
    // The earlier cell of the session, and a line break, before the code.
    expect(await length([earlier("nb"), own({ session: "nb" })])).toBe(alone + 4);
    // Another session, or none: nothing. A later cell is not read.
    expect(await length([earlier("other"), own({ session: "nb" })])).toBe(alone);
    expect(await length([earlier("nb"), own({})])).toBe(alone);
    expect(await length([own({ session: "nb" }), earlier("nb")])).toBe(alone);
    // One it builds on as well is in the document once.
    expect(await length([earlier("nb"), own({ session: "nb" }, { "depends-on": "p1" })])).toBe(
      alone + 4,
    );
  });

  it("paidia pages takes --engines, --timeout and --diagnostics-ms", async () => {
    const annotate = async (at: { dir: string; out: string }, ...options: string[]) => {
      const said: string[] = [];
      const io = { out: (t: string) => said.push(t), err: (t: string) => said.push(t) };
      const exit = await run(["pages", at.out, at.dir, "--only", "notes", ...options], io);
      return { exit, said: said.join("\n") };
    };
    // The worker's file is only in the engine: nothing but the remote can run it.
    const away = await site(["alpha\n// ^?"]);
    const pkg = join(away.dir, "packages", "echo");
    const engines = await echoEngines(pkg);
    await rm(join(pkg, "server.js"));
    expect((await annotate(away)).said).toMatch(/notes answered in 0 playgrounds/);
    expect(await annotate(away, "--engines", engines)).toEqual({
      exit: 0,
      said: "1 page written: notes answered in 1 playground",
    });
    expect(await readFile(away.page, "utf8")).toContain('data-text="echo: 5 characters"');
    // A hover never answered: the default would wait for 60 s.
    const silent = await site(["abc\n// ^?"], (text) =>
      text.replace("if (m.id === undefined)", 'if (m.method === "textDocument/hover")'),
    );
    const late = await annotate(silent, "--timeout", "1500");
    expect(late.said).toMatch(/1500 ms/);
    // An error published after 2 s: within the default of 3 s, past 50 ms.
    const slow = await site(["!bang\n// ^?"], (text) =>
      text.replace(
        'send({ jsonrpc: "2.0", method: "textDocument/publishDiagnostics"',
        'setTimeout(send, 2000, { jsonrpc: "2.0", method: "textDocument/publishDiagnostics"',
      ),
    );
    expect((await annotate(slow, "--diagnostics-ms", "50")).exit).toBe(0);
    for (const option of ["--timeout", "--diagnostics-ms"]) {
      const wrong = await annotate(slow, option, "1s");
      expect(wrong.exit).toBe(2);
      expect(wrong.said).toContain(`${option} takes milliseconds, 1 to 2147483647, not 1s`);
    }
  }, 30_000);

  it("puts a box after the closers of a marked line, and takes the old boxes out", () => {
    const inner =
      '<pre class="pg-static"><code><mark class="pg-line-mark">a\n</mark>b\n</code></pre>';
    const range = { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } };
    const boxed = withBoxes(inner, [{ kind: "hover", range, text: "hi" }]);
    expect(boxed).toContain('a\n</mark><small class="pg-note pg-note-hover"');
    expect(withBoxes(boxed, [])).toBe(inner);
  });

  it("puts a box under the reader's line, not under one of a part fixed before the code (D197)", () => {
    const given = '<pre class="pg-static pg-fixed" data-part="prelude"><code>given\n</code></pre>';
    const inner = `${given}<pre class="pg-static"><code>a\n</code></pre>`;
    const range = { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } };
    const boxed = withBoxes(inner, [{ kind: "hover", range, text: "hi" }]);
    expect(boxed).toContain(`${given}<pre class="pg-static"><code>a\n<small class="pg-note`);
  });

  it("a box holds its answer in escaped attributes only: no markup reaches the page", () => {
    const inner = '<pre class="pg-static"><code>a\n</code></pre>';
    const range = { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } };
    const text = '"><img src=x onerror=alert(1)><script>x</script>&';
    const boxed = withBoxes(inner, [
      { kind: "hover", range, text },
      { kind: "completion", range, items: ["<b>", '"q'] },
    ]);
    expect(boxed).not.toMatch(/<(img|script|b)\b/);
    expect(boxed).toContain(
      'data-text="&quot;&gt;&lt;img src=x onerror=alert(1)&gt;&lt;script&gt;x&lt;/script&gt;&amp;"',
    );
    // The boxes are empty: the code's text is what it was.
    expect(boxed.replace(/<[^>]*>/g, "")).toBe("a\n");
  });

  it("an answer that closes the notes' template stays inside it, whatever the template's tag has", async () => {
    const page = renderStatic(
      { language: "echo", code: "abcd\n// ^?" },
      { notes: { comment: "//" } },
    ).replace("<template data-notes>", '<template class="x" data-notes>');
    const text = "</template><img src=x>";
    const html = await annotatePage(page, async (_, __, notes) =>
      notes.map((n) => (n.kind === "hover" ? { ...n, text } : n)),
    );
    expect(html).not.toMatch(/<img\b/);
    expect(html.match(/<\/template>/g)).toHaveLength(1);
    expect(html).toMatch(
      /<template class="x" data-notes>\[.*\\u003c\/template\\u003e\\u003cimg src=x\\u003e.*\]<\/template>/,
    );
  });
});
