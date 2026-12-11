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
 * `@paidia/protocol`, `/data` and `/worker` are MIT OR Apache-2.0; the data and
 * the worker depend on the protocol alone,
 * the protocol on nothing. `@paidia/remote` is AGPL-3.0-or-later,
 * for operators; no site-facing package depends on it.
 */
import { copyFile, cp, mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  type PackageId,
  licenses,
  moduleExports,
  names,
  protocolRange,
  readRepo,
  rewriteTree,
  root,
  writeLicences,
} from "./npm-common.ts";

const [which, tscDir, out] = process.argv.slice(2);
if (
  (which !== "protocol" && which !== "data" && which !== "worker" && which !== "remote") ||
  !tscDir ||
  !out
) {
  console.error("usage: npm-scoped.ts protocol|data|worker|remote <tsc-dir> <out-dir>");
  process.exit(2);
}
const id: Exclude<PackageId, "main"> = which;
const repo = await readRepo();
const version =
  id === "data" || id === "remote" ? repo.paidia.version : repo.paidia.protocolVersion;

await rm(out, { recursive: true, force: true });
await cp(join(tscDir, id), out, { recursive: true });
await rewriteTree(out);

const modules = (await readdir(out))
  .filter((f) => f.endsWith(".js"))
  .map((f) => f.slice(0, -".js".length));

const common = {
  name: names[id],
  version,
  repository: repo.repository,
  license: licenses[id].expression,
  type: "module",
  engines: { node: id === "remote" ? ">=24" : ">=22.12" },
};
const manifests = {
  protocol: {
    ...common,
    description:
      "The Paidia package protocol: the manifest, JSON-RPC, the playground/* methods and the items they give, as types and validators",
    keywords: ["playground", "lsp", "json-rpc", "protocol", "paidia"],
    sideEffects: false,
    exports: {
      ...moduleExports(modules),
      "./schemas/*": "./schemas/*",
    },
  },
  data: {
    ...common,
    description:
      "Paidia's pure data, with no DOM and no engine: the fence notation, output snapshots, items as Markdown and HTML, and the message catalogue with its checks",
    keywords: ["playground", "markdown", "snapshot", "i18n", "paidia"],
    sideEffects: false,
    exports: { ".": { types: "./index.d.ts", default: "./index.js" } },
    dependencies: { [names.protocol]: protocolRange(repo) },
  },
  worker: {
    ...common,
    description:
      "serve() and stdioEndpoint() for a Paidia language package's worker written in TypeScript",
    keywords: ["playground", "worker", "lsp", "paidia"],
    sideEffects: false,
    exports: { ".": { types: "./index.d.ts", default: "./index.js" } },
    dependencies: { [names.protocol]: protocolRange(repo) },
  },
  remote: {
    ...common,
    description:
      "The supervisor that runs a site's Paidia engines on a server: admission, limits and a jail for each worker",
    keywords: ["playground", "sandbox", "websocket", "paidia"],
    sideEffects: false,
    bin: { "paidia-remote": "./cli.js" },
    exports: { ".": { types: "./index.d.ts", default: "./index.js" } },
    dependencies: {
      [names.protocol]: protocolRange(repo),
      "@types/ws": `^${repo.devDependencies["@types/ws"]}`,
      ws: `^${repo.devDependencies["ws"]}`,
    },
  },
}[id];
await writeFile(join(out, "package.json"), `${JSON.stringify(manifests, null, 2)}\n`);

if (id === "protocol") await cp(join(root, "schemas"), join(out, "schemas"), { recursive: true });
if (id === "remote") {
  await mkdir(join(out, "jail"));
  await copyFile(
    join(root, "packages", "remote", "jail", "seccomp-gen.c"),
    join(out, "jail", "seccomp-gen.c"),
  );
  await copyFile(join(root, "packages", "remote", "LICENSE"), join(out, "LICENSE"));
}
await writeLicences(out, id);

const readmes = {
  protocol: `# @paidia/protocol

The package protocol of [Paidia](https://github.com/paidia-dev/paidia):
the manifest, JSON-RPC, the \`playground/*\` methods and the items they give, as TypeScript types
and as validators of untrusted data. It imports nothing and depends on nothing. A language
package's own build installs it, and so does a program that reads a package or its items; output
snapshots, the fence notation and items as Markdown are \`@paidia/data\`. Each module is a subpath
(\`@paidia/protocol/text\`); \`schemas/*.json\` are the JSON Schemas.

MIT OR Apache-2.0 (\`LICENSES/\`).
`,
  data: `# @paidia/data

Pure data of [Paidia](https://github.com/paidia-dev/paidia), with no DOM, no editor and no engine:
the fence notation, the snapshot of an output, items as Markdown and as HTML, the document composed
of hidden parts and earlier cells, and the message catalogue with its checks. For a program that
reads a stored snapshot or checks a catalogue, and needs no more of the framework. A site that
installs \`paidia\` has the same names as \`paidia/data\`. Depends on \`@paidia/protocol\`.

MIT OR Apache-2.0 (\`LICENSES/\`).
`,
  worker: `# @paidia/worker

\`serve()\` and \`stdioEndpoint()\`, for a language package's worker written in TypeScript
([Paidia](https://github.com/paidia-dev/paidia)). Depends on
\`@paidia/protocol\`.

MIT OR Apache-2.0 (\`LICENSES/\`).
`,
  remote: `# @paidia/remote

The supervisor that runs a site's [Paidia](https://github.com/paidia-dev/paidia)
engines on a server: a WebSocket endpoint, admission, limits, and a jail for each worker
(bubblewrap, a seccomp filter and cgroups; \`jail/seccomp-gen.c\` is the filter's source).
\`paidia-remote <engines-dir>… --sandbox bubblewrap|unsafe-process\` starts it;
\`docs/remote.md\` in the repository says how to run it, and its NixOS module is the supported
way. For operators only: no package a site installs depends on it.

AGPL-3.0-or-later (\`LICENSE\`): a network service owes its source to its users.
`,
}[id];
await writeFile(join(out, "README.md"), readmes);
