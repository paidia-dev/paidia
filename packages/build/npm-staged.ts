/**
 * Whether what waits on npm for approval is what was built here (docs/plan.md D102), before a maintainer
 * approves it:
 *
 *   node packages/build/npm-staged.ts <tarballs-dir> v<version>|protocol-v<version>
 *
 * with the `packages.npm-tarballs` of the tag's commit, as the maintainer who is logged in to npm.
 * It downloads each staged version of the tag (`npm stage list` and `download`; npm shows only a SHA-1
 * for one) and compares it with its tarball. One that is published already, after a release
 * that failed in part, is compared by its integrity (`npm view`). It exits 1 for a version that must not
 * be approved, and approves nothing.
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
  type Repo,
  readRepo,
  tagOf,
  versionOf,
} from "./npm-common.ts";

/** A version that waits on npm for approval, as `npm stage list --json` gives it. */
export interface Staged {
  id: string;
  packageName: string;
  version: string;
}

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
 * tarball differs, and another staged version of one of its packages. `published` gives the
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
        if (integrity(download(item.id)) === integrity(built)) same.push(`${spec} ${item.id}`);
        else wrong.push(`${spec} ${item.id}: its tarball is not the one built here`);
  }
  return { same, done, wrong };
}

if (import.meta.main) {
  const [tarballs, tag] = process.argv.slice(2);
  if (!tarballs || !tag) {
    console.error("usage: npm-staged.ts <tarballs-dir> v<version>|protocol-v<version>");
    process.exit(2);
  }
  const packages = released(await readRepo(), tag);
  const files = new Map(
    readdirSync(tarballs).flatMap((file) => {
      const id = packageOfTarball(file);
      return id ? [[names[id], join(tarballs, file)] as const] : [];
    }),
  );
  const scratch = mkdtempSync(join(tmpdir(), "staged-"));
  const npm = (cwd: string, ...args: string[]) =>
    execFileSync("npm", args, {
      cwd,
      encoding: "utf8",
      maxBuffer: 1 << 26,
      // npm lists each tarball's files on its second stream; an error still carries them.
      stdio: ["ignore", "pipe", "pipe"],
    });
  try {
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
      (spec) => {
        try {
          return npm(scratch, "view", spec, "dist.integrity").trim() || undefined;
        } catch (error) {
          if (String((error as { stderr?: unknown }).stderr).includes("E404")) return undefined;
          throw error;
        }
      },
    );
    for (const spec of done) console.log(`${spec}: published already`);
    for (const line of same) console.log(line);
    for (const problem of wrong) console.error(problem);
    if (wrong.length > 0) process.exitCode = 1;
    else
      console.log(
        `The tarballs built here: ${same.length} staged versions, ${done.length} published ones`,
      );
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}
