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
import {
  type Fragment,
  fold,
  absoluteLinks,
  integrityOf,
  PINNED,
  parseArgs,
  parseFragment,
  parseSizes,
  renderIntegrity,
  renderNotes,
  renderSizes,
  sectionOf,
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
      // The links the release text makes absolute (`--links`) are those relative to the root.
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

describe("the release text", () => {
  it("is the section the fold wrote, which the workflow prints", () => {
    const notes = renderNotes("1.0.0-rc.1", [fragment("a", "sites", "fix", "A fix.")], "### Sizes");
    const older = "# Changes\n\n## 0.5.0\n\n- Old.\n";
    const changes = fold(older, notes);
    expect(sectionOf(changes, "1.0.0-rc.1")).toBe(notes);
    expect(sectionOf(changes, "0.5.0")).toBe("## 0.5.0\n\n- Old.\n");
    expect(sectionOf(changes, "1.0.0")).toBeUndefined();
    const workflow = readFileSync(
      join(import.meta.dirname, "../../.github/workflows/release.yml"),
      "utf8",
    );
    expect(workflow).toContain(
      `node packages/build/release-notes.ts "$VERSION" --section "\${integrity[@]}"`,
    );
    expect(workflow).toContain("integrity=(--integrity release)");
    expect(workflow).toContain('--links "$GITHUB_SERVER_URL/$GITHUB_REPOSITORY/blob/$TAG/"');
  });
});

describe("the command line", () => {
  it("takes the version first, with or without the sizes of an earlier release", () => {
    expect(parseArgs(["1.0.0-rc.1", "--fold"])).toEqual({
      version: "1.0.0-rc.1",
      since: undefined,
      links: undefined,
      fold: true,
      section: false,
    });
    expect(parseArgs(["1.0.0", "--section", "--links", "https://x/blob/v1.0.0/"])).toMatchObject({
      version: "1.0.0",
      links: "https://x/blob/v1.0.0/",
    });
    expect(parseArgs(["--sizes-since", "old=a.md", "1.0.0"])).toMatchObject({
      version: "1.0.0",
      since: "old=a.md",
    });
    expect(parseArgs(["1.0.0", "--section"])).toMatchObject({ version: "1.0.0", section: true });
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
  });

  it("is where docs/sites.md sends a site, and the loader names it", () => {
    const sites = readFileSync(join(import.meta.dirname, "../../docs/sites.md"), "utf8");
    expect(sites).toContain("release-notes.ts <version> --section --integrity");
    const loader = readFileSync(join(import.meta.dirname, "../element/loader.ts"), "utf8");
    expect(loader).not.toContain("as the build prints it");
  });
});
