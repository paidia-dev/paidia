/**
 * Makes one of the framework packages (docs/plan.md D148): `@paidia/react`, `/preact`, `/vue`,
 * `/svelte`, `/solid`, `/angular` or `/astro`, from its row of `PACKAGES` (`npm-common.ts`). It
 * moves the package's directory out of the tree `npm-dist.ts`, `tsc` and `ngc` wrote
 * (`<tree>/dist/<holds>/`, which `@paidia/core` then does not hold) to `<out>/dist/`, copies what
 * no compiler writes (the Svelte components, the Astro component, the bare elements' types),
 * and writes its package.json, README, licence texts and `REUSE.toml`.
 *
 *   node packages/build/npm-framework.ts <id> <tree> <out>
 *
 * A framework package imports its framework, its own files and `@paidia/core/…`, never a path of
 * the core (`npm-check.ts`). Its peers are its framework and `@paidia/core` of the same train, so
 * a site holds one copy of the kernel (D135); it has no dependency. `sideEffects` is `false`: no
 * module of one does anything when it loads (`npm-check.ts` reads them).
 */
import { copyFile, cp, mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { FRAMEWORK_EXAMPLES } from "./framework-examples.ts";
import {
  coreRange,
  document,
  exactRange,
  licenses,
  names,
  type PackageId,
  PACKAGES,
  pinTree,
  publishing,
  readRepo,
  type Repo,
  root,
  row,
  tagOf,
  versionOf,
  writeLicences,
} from "./npm-common.ts";

/** The source files of a framework package that no compiler writes: they ship as they are. */
export function asSource(path: string): boolean {
  return /\.(svelte|astro)$|\.d\.ts$/.test(path) && !/\.(test|check)\./.test(path);
}

/** The package.json of a framework package. */
/**
 * The core's range for a framework package: its exact version for a package that imports a subpath
 * of the core outside the semver guarantee (`@paidia/astro` imports `@paidia/core/fences`, D150),
 * the train's caret range for any other. `npm-check.ts` holds the list to what the files import.
 */
const coreOf = (repo: Repo, id: PackageId) =>
  id === "astro" ? exactRange(repo, "core") : coreRange(repo);

export function frameworkManifest(repo: Repo, id: PackageId) {
  const p = row(id);
  if (p.builder !== "framework") throw new Error(`${id} is not a framework package`);
  const optional = Object.keys(p.optionalPeers ?? {});
  return {
    name: names[id],
    version: versionOf(repo, id),
    description: p.description,
    keywords: ["playground", "paidia", ...Object.keys(p.frameworks ?? {})],
    license: licenses[id].expression,
    ...publishing(id),
    type: "module",
    engines: { node: ">=22.18" },
    sideEffects: false,
    exports: p.exports,
    peerDependencies: {
      ...p.frameworks,
      ...p.optionalPeers,
      [names.core]: coreOf(repo, id),
    },
    ...(optional.length > 0
      ? {
          peerDependenciesMeta: Object.fromEntries(
            optional.map((name) => [name, { optional: true }]),
          ),
        }
      : {}),
  };
}

/** The README of a framework package. */
export function frameworkReadme(repo: Repo, id: PackageId): string {
  const p = row(id);
  const peers = Object.entries(p.frameworks ?? {})
    .map(([name, range]) => `\`${name}\` ${range}`)
    .join(", ");
  const subpaths = Object.keys(p.exports ?? {})
    .map((key) => `\`${key === "." ? names[id] : `${names[id]}/${key.slice(2)}`}\``)
    .join(", ");
  // A block that holds a fence of its own stands between longer ones.
  const example = (FRAMEWORK_EXAMPLES[id] ?? [])
    .map(([language, code]) => {
      const fence = code.includes("```") ? "````" : "```";
      return `${fence}${language}\n${code}\n${fence}`;
    })
    .join("\n\n");
  return `# ${names[id]}

${p.description}, for [Paidia](https://github.com/paidia-dev/paidia).

## Install

    npm install ${names.core} ${names[id]}

\`${names.core}\` (${coreOf(repo, id)}) is a peer: the site installs it once, so a page holds one copy of
the elements and of their settings. So is the framework: ${peers}.

## Example

${example}

The languages come from the playgrounds directory, which a build makes and your site serves:
[building.md](${document("building.md")}).

How to use it: [frameworks.md](${document("frameworks.md")}).

## Exports

${subpaths}

## Licence

MIT OR Apache-2.0, at your option (\`LICENSE-MIT\`, \`LICENSE-APACHE\`; the texts are also in
\`LICENSES/\`).
`;
}

if (import.meta.main) {
  const [id, tree, out] = process.argv.slice(2);
  const ids = PACKAGES.filter((p) => p.builder === "framework").map((p) => p.id);
  if (!id || !ids.includes(id as PackageId) || !tree || !out) {
    console.error(`usage: npm-framework.ts ${ids.join("|")} <tree> <out>`);
    process.exit(2);
  }
  const pkg = id as PackageId;
  const { holds } = row(pkg);
  const repo = await readRepo();
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  await cp(join(tree, "dist", holds), join(out, "dist"), { recursive: true });
  await rm(join(tree, "dist", holds), { recursive: true });
  const source = join(root, "packages", holds);
  for (const path of await readdir(source, { recursive: true }))
    if (asSource(path)) {
      await mkdir(join(out, "dist", dirname(path)), { recursive: true });
      await copyFile(join(source, path), join(out, "dist", path));
    }
  await writeFile(
    join(out, "package.json"),
    `${JSON.stringify(frameworkManifest(repo, pkg), null, 2)}\n`,
  );
  await writeFile(join(out, "README.md"), frameworkReadme(repo, pkg));
  await copyFile(join(root, "LICENSE-MIT"), join(out, "LICENSE-MIT"));
  await copyFile(join(root, "LICENSE-APACHE"), join(out, "LICENSE-APACHE"));
  await writeLicences(out, pkg);
  await pinTree(out, tagOf(repo, pkg));
}
