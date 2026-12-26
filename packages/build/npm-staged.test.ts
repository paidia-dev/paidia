import { describe, expect, it } from "vitest";
import { readRepo, tagOf } from "./npm-common.ts";
import {
  compare,
  integrity,
  type Release,
  released,
  releaseProblems,
  type Staged,
  sumsOf,
} from "./npm-staged.ts";

const bytes = (text: string) => new TextEncoder().encode(text);
const packages = [{ name: "@paidia/core", version: "1.0.0" }];
const core: Staged = { id: "1", packageName: "@paidia/core", version: "1.0.0", tag: "latest" };
const against = (items: Staged[], download = "built", published?: string) =>
  compare(
    packages,
    items,
    () => bytes("built"),
    () => bytes(download),
    () => (published === undefined ? undefined : integrity(bytes(published))),
  );

describe("what waits on npm for approval", () => {
  it("is right only where its tarball is the one built here", () => {
    expect(against([core])).toEqual({ same: ["@paidia/core@1.0.0 1"], done: [], wrong: [] });
    expect(against([core], "other").wrong).toEqual([
      "@paidia/core@1.0.0 1: its tarball is not the one built here",
    ]);
    expect(against([]).wrong).toEqual(["@paidia/core@1.0.0: not staged"]);
  });

  it("is under the dist-tag of its version: `next` for a candidate, `latest` otherwise", () => {
    const candidate = (tag?: string) =>
      compare(
        [{ name: "@paidia/core", version: "1.0.0-rc.1" }],
        [{ id: "1", packageName: "@paidia/core", version: "1.0.0-rc.1", ...(tag && { tag }) }],
        () => bytes("built"),
        () => bytes("built"),
        () => undefined,
      );
    expect(candidate("next").wrong).toEqual([]);
    expect(candidate("latest").wrong).toEqual([
      "@paidia/core@1.0.0-rc.1 1: its dist-tag is latest, not next",
    ]);
    expect(candidate().wrong).toEqual([
      "@paidia/core@1.0.0-rc.1 1: its dist-tag is not given, not next",
    ]);
    expect(against([{ ...core, tag: "next" }]).same).toEqual([]);
  });

  it("is right where it is published with the tarball built here, and wrong with another", () => {
    expect(against([], "", "built").done).toEqual(["@paidia/core@1.0.0"]);
    expect(against([], "", "other").wrong).toEqual([
      "@paidia/core@1.0.0: published, and its tarball is not the one built here",
    ]);
  });

  it("names another staged version of a package, and leaves other packages alone", () => {
    const items = [
      core,
      { ...core, id: "2", version: "9.0.0" },
      { ...core, id: "3", packageName: "@paidia/lang-lua" },
    ];
    expect(against(items).wrong).toEqual([
      "@paidia/core@9.0.0 2: staged, and the tag releases 1.0.0",
    ]);
  });

  it("is of the tag's train", async () => {
    const repo = await readRepo();
    expect(released(repo, tagOf(repo, "worker")).map((p) => p.name)).toEqual([
      "@paidia/protocol",
      "@paidia/worker",
    ]);
    expect(() => released(repo, "v0.0.0-none")).toThrow("has no version");
  });
});

describe("the draft on GitHub", () => {
  const made = {
    text: "## 1.0.0\n\n| `cdn/embed.js` | `sha384-AAAA` |\n",
    sums: sumsOf(
      new Map([
        ["paidia-vue-1.0.0.tgz", bytes("vue")],
        ["paidia-core-1.0.0.tgz", bytes("core")],
      ]),
    ),
  };
  const draft: Release = { body: made.text, assets: ["SHA512SUMS"], sums: made.sums };

  it("has the text and the sums that are made here", () => {
    expect(releaseProblems(draft, made)).toEqual([]);
    expect(
      releaseProblems(
        { ...draft, body: "## 1.0.0\r\n\r\n| `cdn/embed.js` | `sha384-AAAA` |" },
        made,
      ),
    ).toEqual([]);
    expect(made.sums.split("\n").map((line) => line.slice(128))).toEqual([
      "  paidia-core-1.0.0.tgz",
      "  paidia-vue-1.0.0.tgz",
      "",
    ]);
  });

  it("is wrong with another hash in its text or its sums, another file, or where there is none", () => {
    expect(releaseProblems({ ...draft, body: made.text.replace("AAAA", "BBBB") }, made)).toEqual([
      "the text of the release on GitHub is not the one made here, from its line 3: | `cdn/embed.js` | `sha384-BBBB` |",
    ]);
    expect(releaseProblems({ ...draft, body: `${made.text}more` }, made)).toHaveLength(1);
    expect(releaseProblems({ ...draft, body: "" }, made)).toHaveLength(1);
    expect(releaseProblems({ ...draft, sums: made.sums.replace(/^./, "x") }, made)).toEqual([
      "SHA512SUMS of the release on GitHub is not that of the tarballs built here",
    ]);
    expect(releaseProblems({ ...draft, assets: ["SHA512SUMS", "a.tgz"] }, made)).toHaveLength(1);
    expect(releaseProblems({ ...draft, assets: [], sums: undefined }, made)).toHaveLength(1);
    expect(releaseProblems(undefined, made)).toHaveLength(1);
  });
});
