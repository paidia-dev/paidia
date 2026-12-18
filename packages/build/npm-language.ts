/**
 * A language's built package directory as an npm package (docs/plan.md D88), for
 * `lib.mkLanguageNpm`: the same tarball serves `npm install`, `paidia site`
 * and a CDN that mirrors npm.
 *
 *   node packages/build/npm-language.ts <out> <package-dir> <frames-dir> [--name <name>] [--version <version>]
 *
 * It writes
 *
 *   <out>/package.json   name (default `@paidia/lang-<id>`), version and licence from the manifest
 *   <out>/README.md
 *   <out>/cdn/           a one-package built directory: `index.json` (with the manifest's
 *                        hash), `packages/<id>.<hash>/`, `blobs/<sha256>.<ext>`, `frame/`
 *
 * `frames-dir` is the frame build's output (the framework's `packages.frame`); the
 * package carries the framework's four documents, which its index names. A page opens
 * them only when this directory is its own default base on its own origin (a site that
 * serves `cdn/` as its playgrounds directory); a page that lists the package as a source
 * or names it in a `base` attribute opens the elements' own frames, and never reads
 * these (docs/plan.md D68, D88).
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { formatIssues, manifestSchema, validate } from "../protocol/index.ts";
import { assembleSite } from "./site.ts";

export interface LanguageNpmOptions {
  out: string;
  packageDir: string;
  frames: string;
  name?: string;
  version?: string;
}

export async function writeLanguageNpm(options: LanguageNpmOptions): Promise<void> {
  const result = validate(
    manifestSchema,
    JSON.parse(await readFile(join(options.packageDir, "manifest.json"), "utf8")),
  );
  if (!result.ok) throw new Error(`${options.packageDir}: ${formatIssues(result.issues)}`);
  const manifest = result.value;
  await mkdir(options.out, { recursive: true });
  await assembleSite({
    out: join(options.out, "cdn"),
    frames: options.frames,
    packages: [options.packageDir],
    headers: false,
    // The framework's catalogues are the site's directory's, of the framework's version.
    messages: false,
  });
  const name = options.name ?? `@paidia/lang-${manifest.id}`;
  const version = options.version ?? manifest.version;
  await writeFile(
    join(options.out, "package.json"),
    `${JSON.stringify(
      {
        name,
        version,
        description: `${manifest.name}, a language package for Paidia`,
        keywords: ["paidia", "playground", manifest.id],
        license: manifest.license,
        type: "module",
        sideEffects: false,
        files: ["cdn"],
        exports: { "./cdn/*": "./cdn/*", "./package.json": "./package.json" },
      },
      null,
      2,
    )}\n`,
  );
  await writeFile(
    join(options.out, "README.md"),
    `# ${name}

${manifest.name} as a Paidia language package: a built directory in \`cdn/\`
(\`index.json\`, the package's manifest, grammar and examples, its worker files under
\`blobs/\`). Serve \`cdn/\` from a site, or put the package in a site's build with
\`paidia site <out> node_modules/${name}\`, or point \`data-sources\` of
\`@paidia/core/embed\` at \`https://cdn.jsdelivr.net/npm/${name}@${version}/cdn/\`.
Licence: ${manifest.license}.
`,
  );
}

if (import.meta.main) {
  const { positionals, values } = parseArgs({
    args: process.argv.slice(2),
    allowPositionals: true,
    options: { name: { type: "string" }, version: { type: "string" } },
  });
  const [out, packageDir, frames] = positionals;
  if (!out || !packageDir || !frames) {
    console.error(
      "usage: npm-language.ts <out> <package-dir> <frames-dir> [--name <name>] [--version <version>]",
    );
    process.exit(2);
  }
  await writeLanguageNpm({
    out,
    packageDir,
    frames,
    ...(values.name === undefined ? {} : { name: values.name }),
    ...(values.version === undefined ? {} : { version: values.version }),
  });
}
