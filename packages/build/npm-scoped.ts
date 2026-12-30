/**
 * Finishes one of the scoped npm packages (docs/plan.md D82) from a directory
 * that `tsc` filled (`tsconfig.npm-workers.json` for the protocol and the
 * worker, `tsconfig.npm-data.json` for the pure data, `tsconfig.npm-remote.json`
 * for the remote): copies that package's
 * compiled files, writes its `package.json`, README, licence texts and
 * `REUSE.toml`, and turns relative imports of the protocol layer into its
 * package name.
 *
 *   node packages/build/npm-scoped.ts protocol|data|worker|remote <tsc-dir> <out-dir>
 *
 * Each package's exports are its row in `PACKAGES` (`npm-common.ts`), and the protocol's JSON
 * Schemas. `@paidia/protocol`, `/data` and `/worker` are MIT OR Apache-2.0; the data and
 * the worker depend on the protocol alone,
 * the protocol on nothing. `@paidia/remote` is AGPL-3.0-or-later,
 * for operators; no site-facing package depends on it. It holds a copy of the few permissive
 * modules it shares with the core (`SHARED`), under `shared/` and their own licence.
 */
import { copyFile, cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  document,
  licenses,
  names,
  exactRange,
  pinTree,
  publishing,
  readRepo,
  rewriteTree,
  root,
  row,
  schemaExports,
  tagOf,
  versionOf,
  writeLicences,
} from "./npm-common.ts";

/** What the remote takes from the permissive packages beside it: the table of its command, and the server of `--site`. */
const SHARED = [
  "build/cli-table",
  "headers/index",
  "sandbox/frame/draws-output",
  "sandbox/network/policy",
  "serve/index",
] as const;

/** Puts `SHARED` in the remote's `shared/`, and turns the remote's imports of it there. */
async function addShared() {
  for (const module of SHARED)
    for (const file of [`${module}.js`, `${module}.d.ts`]) {
      const to = join(out as string, "shared", file);
      await mkdir(dirname(to), { recursive: true });
      await copyFile(join(tscDir as string, file), to);
    }
  for (const name of await readdir(out as string)) {
    if (!/\.(js|d\.ts)$/.test(name)) continue;
    const file = join(out as string, name);
    const before = await readFile(file, "utf8");
    const after = before.replace(/(["'])\.\.\/(?=(?:build|serve)\/)/g, "$1./shared/");
    if (after !== before) await writeFile(file, after);
  }
}

const [which, tscDir, out] = process.argv.slice(2);
if (
  (which !== "protocol" && which !== "data" && which !== "worker" && which !== "remote") ||
  !tscDir ||
  !out
) {
  console.error("usage: npm-scoped.ts protocol|data|worker|remote <tsc-dir> <out-dir>");
  process.exit(2);
}
const id = which;
const repo = await readRepo();
const version = versionOf(repo, id);

await rm(out, { recursive: true, force: true });
await cp(join(tscDir, id), out, { recursive: true });
if (id === "remote") await addShared();
await rewriteTree(out);

const common = {
  name: names[id],
  version,
  description: row(id).description,
  ...publishing(id),
  license: licenses[id].expression,
  type: "module",
  engines: { node: id === "remote" ? ">=24" : ">=22.18" },
};
const manifests = {
  protocol: {
    ...common,
    keywords: ["playground", "lsp", "json-rpc", "protocol", "paidia"],
    sideEffects: false,
    exports: { ...row(id).exports, ...schemaExports(await readdir(join(root, "schemas"))) },
  },
  data: {
    ...common,
    keywords: ["playground", "markdown", "snapshot", "i18n", "paidia"],
    sideEffects: false,
    exports: row(id).exports,
    // It imports `@paidia/protocol/internal`, outside the semver guarantee (D150).
    dependencies: { [names.protocol]: exactRange(repo, "protocol") },
  },
  worker: {
    ...common,
    keywords: ["playground", "worker", "lsp", "paidia"],
    sideEffects: false,
    exports: row(id).exports,
    // It imports `@paidia/protocol/internal`, outside the semver guarantee (D150).
    dependencies: { [names.protocol]: exactRange(repo, "protocol") },
  },
  remote: {
    ...common,
    keywords: ["playground", "sandbox", "websocket", "paidia"],
    sideEffects: false,
    bin: { "paidia-remote": "./cli.js" },
    exports: row(id).exports,
    dependencies: {
      [names.protocol]: exactRange(repo, "protocol"),
      "@types/ws": `^${repo.devDependencies["@types/ws"]}`,
      ws: `^${repo.devDependencies["ws"]}`,
    },
  },
}[id];
await writeFile(join(out, "package.json"), `${JSON.stringify(manifests, null, 2)}\n`);

if (id === "protocol") await cp(join(root, "schemas"), join(out, "schemas"), { recursive: true });
if (id === "remote") {
  await mkdir(join(out, "jail"));
  for (const source of ["seccomp-gen.c", "landlock-exec.c"])
    await copyFile(join(root, "packages", "remote", "jail", source), join(out, "jail", source));
  await copyFile(join(root, "packages", "remote", "LICENSE"), join(out, "LICENSE"));
}
await writeLicences(out, id);

const readmes = {
  protocol: `# @paidia/protocol

The package protocol of [Paidia](https://github.com/paidia-dev/paidia):
the manifest, JSON-RPC, the \`playground/*\` methods and the items they give, as TypeScript types
and as validators of untrusted data. It imports nothing and depends on nothing. A language
package's own build installs it, and so does a program that reads a package or its items; output
snapshots, the fence notation and items as Markdown are \`@paidia/data\`. \`schemas/*.json\` are the
JSON Schemas, one subpath each. \`@paidia/protocol/internal\` is the framework's own packages' and
outside the semver guarantee. A minor release may add a member to a union or a record (an item
kind, a trigger, a status): keep a default branch. The wire's limits are fixed for its version 1.

MIT OR Apache-2.0 (\`LICENSES/\`).
`,
  data: `# @paidia/data

Pure data of [Paidia](https://github.com/paidia-dev/paidia), with no DOM, no editor and no engine:
the fence notation, the snapshot of an output, items as Markdown and as HTML, the document composed
of hidden parts and earlier cells, and the message catalogue with its checks. For a program that
reads a stored snapshot or checks a catalogue, and needs no more of the framework. A site that
installs \`@paidia/core\` has the same names as \`@paidia/core/data\`. Depends on \`@paidia/protocol\`.

MIT OR Apache-2.0 (\`LICENSES/\`).
`,
  worker: `# @paidia/worker

\`serve()\` and \`stdioEndpoint()\`, for a language package's worker written in TypeScript
([Paidia](https://github.com/paidia-dev/paidia)). Depends on
\`@paidia/protocol\`. A minor release may add a member to a union or a record (an item kind, a
trigger, a context's key): keep a default branch.

MIT OR Apache-2.0 (\`LICENSES/\`).
`,
  remote: `# @paidia/remote

The supervisor that runs a site's [Paidia](https://github.com/paidia-dev/paidia)
engines on a server: a WebSocket endpoint, admission, limits, and a jail for each worker
(bubblewrap, a seccomp filter, cgroups and Landlock; \`jail/seccomp-gen.c\` is the filter's
source, \`jail/landlock-exec.c\` the Landlock launcher's).
\`paidia-remote --config <file>\` runs it, and \`paidia-remote --help\` lists the rest;
[remote.md](${document("remote.md")}) says how to run it, and its NixOS module is the supported
way. Its jails need Linux with a cgroup of its own (systemd delegates one), and Nix, whose store paths they hold. For operators only: no package a site installs depends on it.

To try engines beside a built site, on your own machine:

\`\`\`sh
paidia-remote <engines-dir> --site <dir> --jail unsafe-process
\`\`\`

Open the address it prints: the key in it is what lets your browser fetch tickets.

AGPL-3.0-or-later (\`LICENSE\`): a network service owes its source to its users. \`shared/\` is
MIT OR Apache-2.0.
`,
}[id];
await writeFile(join(out, "README.md"), readmes);
await pinTree(out, tagOf(repo, id));
