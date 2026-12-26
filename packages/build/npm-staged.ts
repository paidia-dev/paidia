/**
 * Whether what a release would publish is what was built here (docs/plan.md D102), before a maintainer
 * approves it: the versions that wait on npm, and the draft on GitHub:
 *
 *   node packages/build/npm-staged.ts <tarballs-dir> v<version>|protocol-v<version>
 *
 * in a checkout of the tag's commit, with its `packages.npm-tarballs`, as the maintainer who is logged in
 * to npm and to GitHub (`gh`). It downloads each staged version of the tag (`npm stage list` and
 * `download`; npm shows only a SHA-1 for one), compares it with its tarball, and holds it to the
 * dist-tag of its version. One that is published already, after a release that failed in part, is
 * compared by its integrity (`npm view`). Of the draft it compares the text, with the hashes that a
 * site copies, and `SHA512SUMS`, its one file. It exits 1 for a difference or for something that is
 * missing, and it approves and publishes nothing.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  names,
  packageOfTarball,
  PACKAGES,
  PROJECT,
  type Repo,
  readRepo,
  root,
  tagOf,
  trainTarballs,
  versionOf,
} from "./npm-common.ts";
import { releaseText } from "./release-notes.ts";

/** A version that waits on npm for approval, as `npm stage list --json` gives it. */
export interface Staged {
  id: string;
  packageName: string;
  version: string;
  /** The dist-tag that it takes when it is approved. */
  tag?: string;
}

/** The dist-tag of a version, as the workflow gives it: `next` for one with a prerelease part. */
const distTag = (version: string) => (version.includes("-") ? "next" : "latest");

/** The integrity of a tarball, as npm shows it for a published version (`dist.integrity`). */
export const integrity = (bytes: Uint8Array): string =>
  `sha512-${createHash("sha512").update(bytes).digest("base64")}`;

/** The packages and versions that a tag releases, or an error if it is not the tag of a train's version. */
export function released(repo: Repo, tag: string): { name: string; version: string }[] {
  const found = PACKAGES.filter((p) => tagOf(repo, p.id) === tag);
  if (found.length === 0) throw new Error(`package.json has no version that ${tag} releases`);
  return found.map((p) => ({ name: names[p.id], version: versionOf(repo, p.id) }));
}

/**
 * What waits on npm against what was built here. `same` are the versions of the tag whose staged
 * tarball is the one built, with the id to approve, and `done` those that are published with it
 * already. `wrong` is what must not be approved: a version of the tag that is neither, or whose
 * tarball or dist-tag differs, and another staged version of one of its packages. `published` gives the
 * integrity of a version on npm, if it is there.
 */
export function compare(
  packages: readonly { name: string; version: string }[],
  items: readonly Staged[],
  tarball: (name: string) => Uint8Array | undefined,
  download: (stage: string) => Uint8Array,
  published: (spec: string) => string | undefined,
): { same: string[]; done: string[]; wrong: string[] } {
  const same: string[] = [];
  const done: string[] = [];
  const wrong: string[] = [];
  for (const { name, version } of packages) {
    const spec = `${name}@${version}`;
    const built = tarball(name);
    const staged = items.filter((item) => item.packageName === name);
    const found = staged.filter((item) => item.version === version);
    for (const item of staged)
      if (item.version !== version)
        wrong.push(`${name}@${item.version} ${item.id}: staged, and the tag releases ${version}`);
    if (built === undefined) wrong.push(`${spec}: no tarball of it is built here`);
    else if (found.length === 0) {
      const there = published(spec);
      if (there === undefined) wrong.push(`${spec}: not staged`);
      else if (there === integrity(built)) done.push(spec);
      else wrong.push(`${spec}: published, and its tarball is not the one built here`);
    } else
      for (const item of found)
        if (item.tag !== distTag(version))
          wrong.push(
            `${spec} ${item.id}: its dist-tag is ${item.tag ?? "not given"}, not ${distTag(version)}`,
          );
        else if (integrity(download(item.id)) === integrity(built)) same.push(`${spec} ${item.id}`);
        else wrong.push(`${spec} ${item.id}: its tarball is not the one built here`);
  }
  return { same, done, wrong };
}

/** A release on GitHub: its text, the names of its files, and its `SHA512SUMS` if it has one. */
export interface Release {
  body: string;
  assets: readonly string[];
  sums: string | undefined;
}

/** `SHA512SUMS` of these tarballs, as the workflow's `sha512sum -- *.tgz` writes it. */
export const sumsOf = (tarballs: ReadonlyMap<string, Uint8Array>): string =>
  [...tarballs]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([name, bytes]) => `${createHash("sha512").update(bytes).digest("hex")}  ${name}\n`)
    .join("");

/** What of the release on GitHub is not what is made here: its text, its sums, a file more or less. */
export function releaseProblems(
  release: Release | undefined,
  made: { text: string; sums: string },
): string[] {
  if (release === undefined)
    return ["GitHub has no draft of the release: the workflow makes it last"];
  // GitHub's editor ends lines with CR LF.
  const plain = (text: string) => text.replaceAll("\r\n", "\n").trimEnd();
  const problems: string[] = [];
  if (release.assets.join() !== "SHA512SUMS")
    problems.push(
      `the release on GitHub holds ${release.assets.join(", ") || "no file"}, not SHA512SUMS alone`,
    );
  if (release.sums !== undefined && release.sums !== made.sums)
    problems.push("SHA512SUMS of the release on GitHub is not that of the tarballs built here");
  const expected = plain(made.text).split("\n");
  const lines = plain(release.body).split("\n");
  const at = Array.from({ length: Math.max(expected.length, lines.length) }).findIndex(
    (_, i) => expected[i] !== lines[i],
  );
  if (at >= 0)
    problems.push(
      `the text of the release on GitHub is not the one made here, from its line ${at + 1}: ${lines[at] ?? "(it ends)"}`,
    );
  return problems;
}

if (import.meta.main) {
  const [tarballs, tag] = process.argv.slice(2);
  if (!tarballs || !tag) {
    console.error("usage: npm-staged.ts <tarballs-dir> v<version>|protocol-v<version>");
    process.exit(2);
  }
  const repo = await readRepo();
  const packages = released(repo, tag);
  const present = readdirSync(tarballs);
  const files = new Map(
    present.flatMap((file) => {
      const id = packageOfTarball(file);
      return id ? [[names[id], join(tarballs, file)] as const] : [];
    }),
  );
  const own = trainTarballs(tag.startsWith("v") ? "framework" : "protocol", present);
  if (!own.ok) throw new Error(`no tarball of ${own.missing} in ${tarballs}`);
  const made = {
    text: await releaseText(readFileSync(join(root, "CHANGES.md"), "utf8"), tag, tarballs),
    sums: sumsOf(new Map(own.files.map((file) => [file, readFileSync(join(tarballs, file))]))),
  };
  const scratch = mkdtempSync(join(tmpdir(), "staged-"));
  const run = (command: string, cwd: string, ...args: string[]) =>
    execFileSync(command, args, {
      cwd,
      encoding: "utf8",
      maxBuffer: 1 << 26,
      // npm lists each tarball's files on its second stream; an error still carries them.
      stdio: ["ignore", "pipe", "pipe"],
    });
  const npm = (cwd: string, ...args: string[]) => run("npm", cwd, ...args);
  /** What `read` gives, or `undefined` where the command says that there is no such thing. */
  const unless = <T>(missing: string, read: () => T): T | undefined => {
    try {
      return read();
    } catch (error) {
      if (String((error as { stderr?: unknown }).stderr).includes(missing)) return undefined;
      throw error;
    }
  };
  const gh = (...args: string[]) => run("gh", scratch, "release", ...args, "--repo", PROJECT);
  try {
    const found = unless(
      "release not found",
      () =>
        JSON.parse(gh("view", tag, "--json", "body,assets,isDraft")) as {
          body: string;
          assets: { name: string }[];
          isDraft: boolean;
        },
    );
    const assets = found?.assets.map(({ name }) => name) ?? [];
    const problems = releaseProblems(
      found && {
        body: found.body,
        assets,
        sums: assets.includes("SHA512SUMS")
          ? gh("download", tag, "--pattern", "SHA512SUMS", "--output", "-")
          : undefined,
      },
      made,
    );
    const { same, done, wrong } = compare(
      packages,
      JSON.parse(npm(scratch, "stage", "list", "--json")) as Staged[],
      (name) => {
        const file = files.get(name as never);
        return file === undefined ? undefined : readFileSync(file);
      },
      // npm writes the tarball into the directory it runs in, under a name of its own.
      (stage) => {
        const into = mkdtempSync(join(scratch, "one-"));
        npm(into, "stage", "download", stage);
        const [file, ...others] = readdirSync(into);
        if (file === undefined || others.length > 0)
          throw new Error(`npm stage download ${stage} did not write one file`);
        return readFileSync(join(into, file));
      },
      // npm says nothing of a version that is not there, and fails for a name that is not (E404).
      (spec) =>
        unless("E404", () => npm(scratch, "view", spec, "dist.integrity").trim() || undefined),
    );
    for (const spec of done) console.log(`${spec}: published already`);
    for (const line of same) console.log(line);
    wrong.push(...problems);
    for (const problem of wrong) console.error(problem);
    if (wrong.length > 0) process.exitCode = 1;
    else
      console.log(
        `What is built here: ${same.length} staged versions, ${done.length} published ones, and the ${found?.isDraft ? "draft" : "published release"} on GitHub`,
      );
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}
