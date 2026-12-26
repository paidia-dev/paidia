import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { sri } from "../element/chunks.ts";
import { readRepo, root } from "./npm-common.ts";
import {
  type Fragment,
  documentsBelow,
  fold,
  absoluteLinks,
  GITHUB_TEXT_LIMIT,
  hasUnpublished,
  integrityOf,
  PINNED,
  parseArgs,
  parseFragment,
  parseSizes,
  renderIntegrity,
  renderNotes,
  renderSizes,
  releaseText,
  sectionOf,
  UNPUBLISHED,
  withoutUnpublished,
} from "./release-notes.ts";

const fragment = (slug: string, audience: string, kind: string, text: string) =>
  parseFragment(slug, `---\naudience: ${audience}\nkind: ${kind}\n---\n${text}\n`);

describe("parseFragment", () => {
  it("reads the front matter and the text", () => {
    expect(fragment("a", "sites", "fix", "Fixed.")).toEqual({
      slug: "a",
      audience: "sites",
      kind: "fix",
      text: "Fixed.",
    });
  });

  it("refuses a missing or unknown field, and an empty text", () => {
    expect(() => parseFragment("a", "text only")).toThrow("front matter");
    expect(() => fragment("a", "everyone", "fix", "x")).toThrow("audience");
    expect(() => fragment("a", "sites", "chore", "x")).toThrow("kind");
    expect(() => parseFragment("a", "---\naudience: sites\nkind: fix\n---\n\n")).toThrow("no text");
  });
});

describe("the fragments in changes/", () => {
  const root = join(import.meta.dirname, "../..");
  const base = "https://example.invalid/blob/v1.0.0/";

  it("each parses, and each relative link names a file from the root, where the fold puts it", () => {
    const faults: string[] = [];
    for (const file of readdirSync(join(root, "changes"))) {
      if (!file.endsWith(".md") || file === "README.md") continue;
      let text: string;
      try {
        ({ text } = parseFragment(
          file.slice(0, -3),
          readFileSync(join(root, "changes", file), "utf8"),
        ));
      } catch (e) {
        faults.push(String(e));
        continue;
      }
      // The links the release text makes absolute are those relative to the root.
      for (const [, link = ""] of absoluteLinks(text, base).matchAll(/\]\(([^)\s]+)\)/g)) {
        if (!link.startsWith(base)) continue;
        const target = link.slice(base.length).replace(/#.*$/, "");
        if (target.startsWith("../") || !existsSync(join(root, target)))
          faults.push(`${file}: the link ${target} names no file from the repository's root`);
      }
    }
    expect(faults).toEqual([]);
  });
});

describe("renderNotes", () => {
  it("groups by audience, with breaking changes first and linked", () => {
    const fragments: Fragment[] = [
      fragment("z", "sites", "fix", "A fix."),
      fragment("y", "sites", "breaking", "A removal."),
      fragment("x", "operators", "feature", "A limit."),
    ];
    const notes = renderNotes("1.0.0-rc.1", fragments);
    expect(notes.startsWith("## 1.0.0-rc.1\n")).toBe(true);
    expect(notes.indexOf("### Sites")).toBeLessThan(notes.indexOf("### Operators"));
    expect(notes.indexOf("A removal.")).toBeLessThan(notes.indexOf("A fix."));
    expect(notes).toContain("- A removal. ([migrating](docs/migrating.md))");
    expect(notes).not.toContain("Language packages");
  });

  it("says so when there is nothing", () => {
    expect(renderNotes("1.0.0", [])).toContain("No changes");
  });
});

describe("the section of a version", () => {
  it("is what the fold wrote", () => {
    const notes = renderNotes("1.0.0-rc.1", [fragment("a", "sites", "fix", "A fix.")], "### Sizes");
    const older = "# Changes\n\n## 0.5.0\n\n- Old.\n";
    const changes = fold(older, notes);
    expect(sectionOf(changes, "1.0.0-rc.1")).toBe(notes);
    expect(sectionOf(changes, "0.5.0")).toBe("## 0.5.0\n\n- Old.\n");
    expect(sectionOf(changes, "1.0.0")).toBeUndefined();
  });
});

describe("the command line", () => {
  it("takes the version first, with or without the sizes of an earlier release", () => {
    expect(parseArgs(["1.0.0-rc.1", "--fold"])).toEqual({
      version: "1.0.0-rc.1",
      since: undefined,
      fold: true,
    });
    expect(parseArgs(["--sizes-since", "old=a.md", "1.0.0"])).toMatchObject({
      version: "1.0.0",
      since: "old=a.md",
    });
  });
});

describe("the release body", () => {
  it("links to the repository's files at the tag", () => {
    const base = "https://github.com/paidia-dev/paidia/blob/v1.0.0/";
    expect(
      absoluteLinks("a ([migrating](docs/migrating.md)), [b](https://x.org/b), [c](#c)", base),
    ).toBe(`a ([migrating](${base}docs/migrating.md)), [b](https://x.org/b), [c](#c)`);
  });
});

describe("a sentence that is true only until the first release", () => {
  it("goes with its markers, and leaves the text around it whole", () => {
    expect(
      withoutUnpublished("A.<!-- unpublished --> Not\nyet.<!-- /unpublished --> B.\n\nC.\n"),
    ).toBe("A. B.\n\nC.\n");
    expect(
      withoutUnpublished("A.\n\n<!-- unpublished -->\nNot\nyet.\n<!-- /unpublished -->\n\nB.\n"),
    ).toBe("A.\n\nB.\n");
  });

  it("is in no document of a version that is published, and before that between two markers", async () => {
    const { paidia } = await readRepo();
    const marked = (await documentsBelow(root))
      .map((path) => [path, readFileSync(join(root, path), "utf8")] as const)
      .filter(([, text]) => hasUnpublished(text));
    if (paidia.version !== UNPUBLISHED) expect(marked.map(([path]) => path)).toEqual([]);
    for (const [path, text] of marked) {
      expect(hasUnpublished(withoutUnpublished(text)), path).toBe(false);
      // A line that a comment begins is HTML to its end: Markdown in it would stand there as written.
      expect(text, path).not.toMatch(/^ {0,3}<!-- \/?unpublished -->[^\n]/m);
    }
  });
});

describe("the size report", () => {
  const sizes = (run: number) =>
    `# Sizes\n\n## Tested configurations\n\n| Configuration | parse | near | active | edit | total |\n|---|---:|---:|---:|---:|---:|\n| \`run\` | ${run} | – | 0 | – | ${run} |\n| \`headless\` | – | – | – | – | – |\n\n## Modules\n\n| \`run\` | 1 |\n`;

  it("gives each configuration at parse and in total, its target and its growth", () => {
    expect(parseSizes(sizes(81750)).get("run")).toEqual({ parse: 81750, total: 81750 });
    const report = renderSizes(parseSizes(sizes(81750)), {
      label: "before",
      sizes: parseSizes(sizes(74847)),
    });
    expect(report).toContain("| `run` | 81.8 kB | 81.8 kB | 48 kB | 74.8 kB | +9.2 % |");
    expect(report).toContain("| `headless` | – | – | 34 kB | – | – |");
  });
});

describe("the integrity of the files a page pins by hand (D88)", () => {
  it("is in the release text, from the core's tarball, equal to sri() of each file", async () => {
    const dir = mkdtempSync(join(tmpdir(), "release-integrity-"));
    const files: Record<string, string> = {
      "cdn/embed.js": "export {};\n",
      "cdn/mapped/chunks.json": '{"prefix":"@paidia/core/cdn/mapped/","chunks":{}}\n',
      "cdn/element/static.css": "a { color: red }\n",
      "cdn/embed-frame.js": "export const embedFrame = 1;\n",
    };
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(join(dir, "package", file, ".."), { recursive: true });
      writeFileSync(join(dir, "package", file), text);
    }
    const made = spawnSync("tar", [
      "-czf",
      join(dir, "paidia-core-1.0.0.tgz"),
      "-C",
      dir,
      "package",
    ]);
    expect(made.status).toBe(0);
    const integrity = await integrityOf(dir);
    expect(Object.keys(integrity)).toEqual([...PINNED]);
    for (const [file, text] of Object.entries(files)) expect(integrity[file]).toBe(sri(text));
    const text = renderIntegrity(integrity);
    for (const file of PINNED) expect(text).toContain(`| \`${file}\` | \`${integrity[file]}\` |`);

    // The whole text, which the workflow gives the draft: the protocol train pins nothing.
    const changes = "# Changes\n\n## 1.0.0\n\n- A fix ([page](docs/a.md)).\n";
    const at = (tag: string) =>
      `## 1.0.0\n\n- A fix ([page](https://github.com/paidia-dev/paidia/blob/${tag}/docs/a.md)).\n`;
    expect(await releaseText(changes, "v1.0.0", dir)).toBe(`${at("v1.0.0")}\n${text}`);
    expect(await releaseText(changes, "protocol-v1.0.0", dir)).toBe(at("protocol-v1.0.0"));
    await expect(releaseText(changes, "v1.0.1", dir)).rejects.toThrow("no section for v1.0.1");

    // GitHub refuses a longer text: the notes give way to a link, the hashes never do.
    const long = `# Changes\n\n## 1.0.0\n\n${"- A fix.\n".repeat(GITHUB_TEXT_LIMIT / 9)}`;
    const linked = (tag: string) =>
      `## 1.0.0\n\nThe notes are longer than a release on GitHub may be: they are in [CHANGES.md](https://github.com/paidia-dev/paidia/blob/${tag}/CHANGES.md).\n`;
    expect(await releaseText(long, "v1.0.0", dir)).toBe(`${linked("v1.0.0")}\n${text}`);
    expect(await releaseText(long, "protocol-v1.0.0", dir)).toBe(linked("protocol-v1.0.0"));
  });

  it("is of the files that the pages for sites name", () => {
    const sites = readFileSync(join(import.meta.dirname, "../../docs/sites.md"), "utf8");
    for (const file of PINNED) expect(sites).toContain(`\`${file}\``);
  });
});
