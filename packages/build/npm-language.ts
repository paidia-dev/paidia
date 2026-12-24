/**
 * A language's built package directory as an npm package (docs/plan.md D88), for
 * `paidia package --npm` and `lib.mkLanguageNpm`: the same tarball serves `npm install`,
 * `paidia site` and a CDN that mirrors npm. It writes
 *
 *   <out>/package.json   the name given, version and licence from the manifest
 *   <out>/README.md
 *   <out>/cdn/           a one-package built directory: `index.json` (with the manifest's
 *                        hash), `packages/<id>.<hash>/`, `blobs/<sha256>.<ext>`, `frame/`
 *
 * `frames` is the frame build's output (the framework's `packages.frame`) or the `cdn/` of
 * `@paidia/core`; the package carries the framework's four documents, which its index names. A page opens
 * them only when this directory is its own default base on its own origin (a site that
 * serves `cdn/` as its playgrounds directory); a page that lists the package as a source
 * or names it in a `base` attribute opens the elements' own frames, and never reads
 * these (docs/plan.md D68, D88).
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { formatIssues, manifestSchema, validate } from "../protocol/index.ts";
import { assembleSite, indexIntegrity } from "./site.ts";

export interface LanguageNpmOptions {
  out: string;
  packageDir: string;
  frames: string;
  /** Its author's to choose: a scope of theirs, or a name that is free. */
  name: string;
  /** Default: the manifest's version. */
  version?: string;
}

/** `<name>[@<version>]` as npm writes it: `tally`, `@me/tally@1.2.0`. */
export function npmName(text: string): { name: string; version?: string } {
  const [, name, version] = /^(@?[^@]+)(?:@(.*))?$/.exec(text) ?? [];
  if (
    name === undefined ||
    name.length > 214 ||
    !/^(?:@[a-z0-9~-][a-z0-9._~-]*\/)?[a-z0-9~-][a-z0-9._~-]*$/.test(name)
  )
    throw new Error(
      `${JSON.stringify(text)} is no npm package's name: small letters, digits, - . _ and ~, in your scope as @me/tally`,
    );
  return version === undefined ? { name } : { name, version };
}

/**
 * A directory as `npm publish` and `npm install` take it. npm reads a word without a slash as a
 * package of the registry (`npm` is npm itself) and `dist/npm` as a repository on GitHub; a path
 * that starts with `./`, `../` or `/` is a directory. Quoted for a shell where it needs it.
 */
export function directoryForNpm(dir: string): string {
  const path = isAbsolute(dir) || /^\.\.?(\/|$)/.test(dir) ? dir : `./${dir}`;
  return /^[\w@%+=:,./-]+$/.test(path) ? path : `'${path.replaceAll("'", "'\\''")}'`;
}

const VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

export async function writeLanguageNpm(options: LanguageNpmOptions): Promise<void> {
  const result = validate(
    manifestSchema,
    JSON.parse(await readFile(join(options.packageDir, "manifest.json"), "utf8")),
  );
  if (!result.ok) throw new Error(`${options.packageDir}: ${formatIssues(result.issues)}`);
  const manifest = result.value;
  const { name } = options;
  const version = options.version ?? manifest.version;
  if (!VERSION.test(version))
    throw new Error(
      `${JSON.stringify(version)} is no version npm takes, which has three numbers: name one, ${name}@1.0.0`,
    );
  await mkdir(options.out, { recursive: true });
  await assembleSite({
    out: join(options.out, "cdn"),
    frames: options.frames,
    packages: [options.packageDir],
    headers: false,
    // The framework's catalogues are the site's directory's, of the framework's version.
    messages: false,
  });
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
\`blobs/\`). Put it in a site's build with \`paidia site <out> node_modules/${name}\`, or serve
\`cdn/\` yourself. A page that loads \`@paidia/core\` from a CDN names it on the script tag, with the hash
of this version's \`cdn/index.json\`:

    data-sources="https://cdn.jsdelivr.net/npm/${name}@${version}/cdn/ ${await indexIntegrity(join(options.out, "cdn"))}"

Licence: ${manifest.license}.
`,
  );
}
