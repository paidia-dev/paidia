import { describe, expect, it } from "vitest";
import { readRepo, tagOf } from "./npm-common.ts";
import { compare, integrity, released, type Staged } from "./npm-staged.ts";

const bytes = (text: string) => new TextEncoder().encode(text);
const packages = [{ name: "@paidia/core", version: "1.0.0" }];
const core: Staged = { id: "1", packageName: "@paidia/core", version: "1.0.0" };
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
