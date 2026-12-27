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
  absoluteLinks,
  documentsBelow,
  type Fragment,
  fold,
  GITHUB_TEXT_LIMIT,
  hasUnpublished,
  integrityOf,
  PINNED,
  parseFragment,
  parseOpening,
  release,
  releaseText,
  renderIntegrity,
  renderNotes,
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

describe("the texts in changes/", () => {
  const root = join(import.meta.dirname, "../..");
  const base = "https://example.invalid/blob/v1.0.0/";

  it("each parses, and each relative link names a file from the root, where the fold puts it", () => {
    const faults: string[] = [];
    for (const file of readdirSync(join(root, "changes"))) {
      if (!file.endsWith(".md") || file === "README.md") continue;
      let text: string;
      const source = readFileSync(join(root, "changes", file), "utf8");
      try {
        text =
          file === "release.md"
            ? parseOpening(source, "1.0.0-rc.1")
            : parseFragment(file.slice(0, -3), source).text;
      } catch (e) {
        faults.push(String(e));
        continue;
      }
      // The links that the fold makes absolute are those relative to the root.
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

  it("links once to the page of old names, where the text names it", () => {
    const notes = renderNotes("1.0.0-rc.1", [
      fragment("a", "sites", "breaking", "See `docs/migrating.md`."),
      fragment("b", "sites", "breaking", "Gone ([migrating](docs/migrating.md#gone))."),
      fragment("c", "sites", "breaking", "Gone ([`docs/migrating.md`](docs/migrating.md))."),
    ]);
    expect(notes.match(/^- .*/gm)).toEqual([
      "- See [`docs/migrating.md`](docs/migrating.md).",
      "- Gone ([migrating](docs/migrating.md#gone)).",
      "- Gone ([`docs/migrating.md`](docs/migrating.md)).",
    ]);
  });
});

describe("the opening, changes/release.md", () => {
  it("is a text for people, a part of it for a candidate alone", () => {
    const source = "What it is.\n\n<!-- candidate -->\nNot yet.\n<!-- /candidate -->\n\nMore.\n";
    expect(parseOpening(source, "1.0.0-rc.1")).toBe("What it is.\n\nNot yet.\n\nMore.");
    expect(parseOpening(source, "1.0.0")).toBe("What it is.\n\nMore.");
    expect(() => parseOpening("A.\n\n## B\n", "1.0.0")).toThrow("####");
    expect(() => parseOpening("# B\n\nA.\n", "1.0.0")).toThrow("####");
    const shell = "A.\n\n```sh\n# a comment\n```";
    expect(parseOpening(shell, "1.0.0")).toBe(shell);
    expect(() => parseOpening("A. <!-- candidate -->B.\n", "1.0.0-rc.1")).toThrow("partner");
    expect(() => parseOpening("\n", "1.0.0")).toThrow("no text");
  });
});

describe("the release commit", () => {
  it("folds the notes, and leaves the opening until the release itself", async () => {
    const dir = mkdtempSync(join(tmpdir(), "release-fold-"));
    mkdirSync(join(dir, "changes"));
    const write = (file: string, text: string) => writeFileSync(join(dir, file), text);
    const versions = (version: string, protocolVersion = version) =>
      write("package.json", JSON.stringify({ paidia: { version, protocolVersion } }));
    write("changes/README.md", "About.\n");
    write("changes/release.md", "What it is ([sites](docs/sites.md)).\n");
    write("changes/a.md", "---\naudience: sites\nkind: breaking\n---\n\nGone.\n");
    const at = (tag: string) => `https://github.com/paidia-dev/paidia/blob/${tag}/docs`;
    const opening = (tag: string) => `What it is ([sites](${at(tag)}/sites.md)).\n`;

    versions("1.0.0-rc.1");
    const candidate = `## 1.0.0-rc.1\n\n${opening("v1.0.0-rc.1")}\n### Sites\n\n#### Breaking\n\n- Gone. ([migrating](${at("v1.0.0-rc.1")}/migrating.md))\n`;
    expect(await release(dir, "1.0.0-rc.1", false)).toBe(candidate);
    expect(existsSync(join(dir, "changes/a.md"))).toBe(true);
    expect(await release(dir, "1.0.0-rc.1", true)).toBe(candidate);
    expect(readdirSync(join(dir, "changes")).sort()).toEqual(["README.md", "release.md"]);

    // Nothing changed since: the opening stands alone, and goes.
    versions("1.0.0");
    expect(await release(dir, "1.0.0", true)).toBe(`## 1.0.0\n\n${opening("v1.0.0")}`);
    expect(readdirSync(join(dir, "changes"))).toEqual(["README.md"]);
    expect(readFileSync(join(dir, "CHANGES.md"), "utf8")).toBe(
      `# Changes\n\n## 1.0.0\n\n${opening("v1.0.0")}\n${candidate}`,
    );

    // A version of the protocol train alone has only that train's tag.
    versions("1.0.0", "1.0.1");
    write("changes/a.md", "---\naudience: languages\nkind: fix\n---\n\n[A](docs/a.md).\n");
    expect(await release(dir, "1.0.1", false)).toContain(`- [A](${at("protocol-v1.0.1")}/a.md).`);
    versions("1.0.1");
    expect(await release(dir, "1.0.2", true)).not.toContain("No changes");
    expect(await release(dir, "1.0.3", true)).toContain("No changes for users of the packages.");
  });
});

describe("the section of a version", () => {
  it("is what the fold wrote", () => {
    const notes = renderNotes(
      "1.0.0-rc.1",
      [fragment("a", "sites", "fix", "A fix.")],
      "What it is.",
    );
    const older = "# Changes\n\n## 0.5.0\n\n- Old.\n";
    const changes = fold(older, notes);
    expect(sectionOf(changes, "1.0.0-rc.1")).toBe(notes);
    expect(sectionOf(changes, "0.5.0")).toBe("## 0.5.0\n\n- Old.\n");
    expect(sectionOf(changes, "1.0.0")).toBeUndefined();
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
    const section = "## 1.0.0\n\nWhat it is.\n\n### Sites\n\n#### Fixes\n\n- A fix.\n";
    const changes = `# Changes\n\n${section}`;
    expect(await releaseText(changes, "v1.0.0", dir)).toBe(`${section}\n${text}`);
    expect(await releaseText(changes, "protocol-v1.0.0", dir)).toBe(section);
    await expect(releaseText(changes, "v1.0.1", dir)).rejects.toThrow("no section for v1.0.1");

    // GitHub refuses a longer text: the notes give way to a link, the opening and the hashes never do.
    const long = changes + "- A fix.\n".repeat(GITHUB_TEXT_LIMIT / 9);
    const linked = (tag: string, opening = "What it is.\n\n") =>
      `## 1.0.0\n\n${opening}The changes are too many to list here: they are in [CHANGES.md](https://github.com/paidia-dev/paidia/blob/${tag}/CHANGES.md).\n`;
    expect(await releaseText(long, "v1.0.0", dir)).toBe(`${linked("v1.0.0")}\n${text}`);
    expect(await releaseText(long, "protocol-v1.0.0", dir)).toBe(linked("protocol-v1.0.0"));
    const bare = long.replace("What it is.\n\n", "");
    expect(await releaseText(bare, "protocol-v1.0.0", dir)).toBe(linked("protocol-v1.0.0", ""));
  });

  it("is of the files that the page on CDNs names", () => {
    const page = readFileSync(join(import.meta.dirname, "../../docs/cdn.md"), "utf8");
    for (const file of PINNED) expect(page).toContain(`\`${file}\``);
  });
});
