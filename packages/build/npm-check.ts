/**
 * The npm packages' check (docs/plan.md D82, D148): every tarball of `packages.npm-tarballs` is
 * unpacked and held to
 *
 * - the table (`PACKAGES`, `npm-common.ts`): one tarball for each row, and none it lacks,
 * - its golden file list (`npm-golden/<id>.txt`; declaration files are left
 *   out and chunk hashes are `HASH`), so a file that appears or goes is a
 *   change someone made on purpose,
 * - its `package.json` (name, version (its train's), `license`, `engines`, the dependencies it may
 *   have, every export's files present, none of them the kernel's (D111), no export a pattern
 *   (D148), and `publishConfig` and `repository` as `publishing()` gives them),
 * - its boundaries: no relative import of a `.js`, `.d.ts`, `.svelte` or `.astro` file leaves the
 *   tarball, and every bare import names the package itself, a dependency or peer it declares, or
 *   a module of Node's (`boundaryProblems`), so the core imports no framework and a framework
 *   package only its framework, its own files and `@paidia/core/…`,
 * - its licences: no file of another part (the SPDX identifiers it holds),
 *   `reuse lint` on the unpacked directory,
 * - no `/nix/store` string in any file,
 * - no import of Solid outside `@paidia/solid`, and none of the tests' `axe-core`,
 * - its size budget (`npm-budget.json`, bytes),
 * - `sideEffects`: a module of `dist/` that does something to another one when it loads is in the
 *   core's list (`packages/element/side-effects.ts`), or a site's bundler would leave it out; a
 *   framework package has none,
 * - a consumer: the packages installed into one `node_modules`, and every
 *   export resolved, and imported where Node can (the elements and the Svelte and Angular
 *   components need a browser or a framework's own build),
 * - no path of `@paidia/core` that its exports do not name: `..` after an export's name resolves
 *   neither under Node nor under esbuild (`escapes`),
 * - `@paidia/core/testing/node` and `/conformance`, the kernel's Node entry: typed under
 *   `moduleResolution: bundler` and `nodenext` (their `Engine` and `readerToken` are not `any`),
 *   and a browser build with Vite resolves neither,
 * - a program that depends on `@paidia/data` alone: npm installs it and
 *   `@paidia/protocol`, and nothing else,
 * - "use client" at the head of each React module that is written with it,
 * - the installed `@paidia/remote`: its `VERSION` is its `package.json`'s,
 * - the installed `paidia` command: `paidia --help` runs, and every file of `dist/build/` imports
 *   (a file that reaches one the package lacks fails with `ERR_MODULE_NOT_FOUND`).
 *
 *   node packages/build/npm-check.ts <tarballs-dir> <node_modules> [--update]
 *
 * `--update` writes the golden lists and the budgets (measured sizes plus ten
 * percent) instead of comparing; run it after `nix build .#npm-tarballs`, with
 * `node_modules` of the dev shell, and read the diff.
 */
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { isBuiltin } from "node:module";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";
import { type ESTree, parseAst } from "vite";
import { SIDE_EFFECTS } from "../element/side-effects.ts";
import {
  licenses,
  names,
  type PackageId,
  PACKAGES,
  packageOfTarball,
  publishing,
  readRepo,
  row,
  versionOf,
} from "./npm-common.ts";
import { targets } from "./npm-exports.ts";

const ids = PACKAGES.map((p) => p.id);
const here = import.meta.dirname;

/** Exports that need a browser or a framework's own build (Svelte's compiler, Angular's linker): resolved, not imported, under Node. */
export const browserOnly: Partial<Record<PackageId, string[]>> = {
  core: ["./element", "./element/define", "./loader", "./embed"],
  svelte: ["."],
  angular: ["."],
  astro: ["./Playground.astro"],
};

/** The dependencies each package may have: a framework package has none, only peers. */
function allowedDependency(id: PackageId, name: string): boolean {
  if (id === "core")
    return !name.startsWith("@paidia/") || [names.protocol, names.worker].includes(name as never);
  if (id === "data" || id === "worker") return name === names.protocol;
  if (id === "remote") return name === names.protocol || name === "ws" || name === "@types/ws";
  return false;
}

/** A file's path as the golden list names it: the hash of a chunk of `cdn/` is `HASH`. */
export function normalize(path: string): string {
  if (!path.startsWith("cdn/")) return path;
  return path
    .replace(/-[A-Za-z0-9_-]{8}(\.js)$/, "-HASH$1")
    .replace(/\/[0-9a-f]{12}\.html$/, "/HASH.html");
}

/** The golden list of a package's files: sorted, normalized, without declarations. */
export function goldenList(files: string[]): string[] {
  return files
    .filter((f) => !f.endsWith(".d.ts"))
    .map(normalize)
    .sort();
}

/** The licence identifiers a text declares: the value of each SPDX tag line. */
export function identifiers(text: string): string[] {
  const tag = ["SPDX", "License", "Identifier"].join("-");
  return [...text.matchAll(new RegExp(`${tag}:[ \\t]*([^\\n*"'\`]+)`, "g"))].map((m) =>
    (m[1] ?? "").replace(/-->\s*$/, "").trim(),
  );
}

/**
 * What a built file must not name (docs/plan.md D127): Solid, outside `@paidia/solid`, and the
 * tests' accessibility checker, anywhere. Bundled chunks are held by the build's own plugin
 * (`packages/element/no-framework.ts`); this reads the text of the compiled files.
 */
export function forbiddenImports(solidAllowed: boolean, text: string): string[] {
  const found =
    /(?:from|import)\s*\(?\s*["'](solid-js|@solidjs\/[^"']*|axe-core|@axe-core\/[^"']*)/g;
  return [...text.matchAll(found)]
    .map((m) => m[1] ?? "")
    .filter((name) => !(solidAllowed && /^(solid-js|@solidjs\/)/.test(name)));
}

/** Modules whose effects only the users of their exports would miss, and so not in `SIDE_EFFECTS`. */
const OWN_EFFECTS = ["./dist/core/model/model.js"];

/**
 * The statements of a module that run when it loads, its declarations aside, each by its first
 * line. Left out, since none does anything to another module:
 *
 * - a tool's own run (`if (import.meta.main)`),
 * - a schema whose name the bundler dropped (a call of a function of `@paidia/protocol/schema`),
 * - what Angular's compiler declares of a class (`ɵɵngDeclareClassMetadata`).
 */
export function moduleEffects(code: string): string[] {
  const { body } = parseAst(code);
  const builders = new Set(
    body.flatMap((node) =>
      node.type === "ImportDeclaration" && node.source.value === "@paidia/protocol/schema"
        ? node.specifiers.map(({ local }) => local.name)
        : [],
    ),
  );
  const text = ({ start, end }: ESTree.Span) => code.slice(start, end);
  const harmless = (node: ESTree.Statement) => {
    if (node.type === "IfStatement") return text(node.test) === "import.meta.main";
    if (node.type !== "ExpressionStatement") return false;
    if ("directive" in node && typeof node.directive === "string") return true;
    const callee = node.expression.type === "CallExpression" ? text(node.expression.callee) : "";
    return builders.has(callee) || /\.ɵɵngDeclare\w+$/.test(callee);
  };
  return body
    .filter((node) => !/^(?:Import|Export|Variable|Function|Class|Empty)/.test(node.type))
    .filter((node) => !harmless(node as ESTree.Statement))
    .map((node) => text(node).split("\n", 1)[0] ?? "");
}

/** The exports that name a file of the kernel, which only the package's own files import (D111). */
export function kernelExports(exports: Readonly<Record<string, unknown>>): string[] {
  return Object.keys(exports).filter((key) =>
    targets(exports[key]).some((path) => /^\.\/(?:dist\/)?(?:kernel\/|\*)/.test(path)),
  );
}

/** Every file of a directory, as paths relative to it, with `/`. */
export function listFiles(dir: string, base = dir): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? listFiles(join(dir, e.name), base)
      : [relative(base, join(dir, e.name)).split("\\").join("/")],
  );
}

/** The script text of a file: a component's `<script>` blocks, and an Astro component's frontmatter. */
function scriptOf(file: string, text: string): string {
  if (!/\.(svelte|astro)$/.test(file)) return text;
  const blocks = [...text.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  const front = file.endsWith(".astro") ? /^---\n([\s\S]*?)\n---/.exec(text)?.[1] : undefined;
  return [front ?? "", ...blocks].join("\n");
}

/** The modules a file names: its imports, re-exports, `import()`s, type imports and type references. */
export function specifiersOf(file: string, text: string): string[] {
  const info = ts.preProcessFile(scriptOf(file, text), true, true);
  return [
    ...info.importedFiles.map((f) => f.fileName),
    ...info.typeReferenceDirectives.map((f) => f.fileName),
  ];
}

/** The package a bare specifier names (`@scope/name/sub` is `@scope/name`). */
const packageOf = (specifier: string) =>
  specifier
    .split("/")
    .slice(0, specifier.startsWith("@") ? 2 : 1)
    .join("/");

interface Manifest {
  name: string;
  version?: string;
  license: string;
  engines?: { node?: string };
  repository?: unknown;
  publishConfig?: unknown;
  sideEffects?: unknown;
  dependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  exports?: Record<string, unknown>;
}

/**
 * Where the files of an unpacked package leave it (row 5 of D148's checks): a relative import that
 * resolves outside the package, a bare import that is neither the package, a declared dependency
 * or peer, nor a module of Node's (`node` of a type reference too), and any other scheme but the
 * bundler's `virtual:` modules, which the package's own plugin serves.
 */
export function boundaryProblems(dir: string, manifest: Manifest): string[] {
  const declared = new Set([
    manifest.name,
    ...Object.keys(manifest.dependencies ?? {}),
    ...Object.keys(manifest.peerDependencies ?? {}),
  ]);
  const problems: string[] = [];
  for (const file of listFiles(dir).filter((f) => /\.(m?js|d\.ts|svelte|astro)$/.test(f))) {
    for (const spec of specifiersOf(file, readFileSync(join(dir, file), "utf8"))) {
      if (spec.startsWith(".")) {
        const to = relative(dir, resolve(dir, dirname(file), spec));
        if (to.startsWith("..") || isAbsolute(to))
          problems.push(`${file}: ${spec} leaves the package`);
      } else if (spec.startsWith("virtual:")) continue;
      else if (spec.startsWith("/") || /^[a-z][a-z0-9+.-]*:/.test(spec)) {
        if (!isBuiltin(spec)) problems.push(`${file}: ${spec} is not a package`);
      } else if (!isBuiltin(spec) && spec !== "node" && !declared.has(packageOf(spec)))
        problems.push(`${file}: imports ${packageOf(spec)}, which the package does not declare`);
    }
  }
  return problems;
}

/** Paths that would reach `dist/kernel/` of the core through `..` after an export's name. */
export const ESCAPES = [
  `${names.core}/locales/../dist/kernel/config`,
  `${names.core}/cdn/../dist/kernel/index.js`,
  `${names.core}/themes/../dist/kernel/x.css`,
] as const;

/**
 * The specifiers of `specs` that resolve from `dir` (a directory with `node_modules`), under Node
 * and under esbuild, each by its resolver. A pattern export (`./locales/*`) let esbuild take `..`
 * in the part `*` matched; Node refuses it.
 */
export async function escapes(dir: string, specs: readonly string[]) {
  const probe = join(dir, "probe-escapes.mjs");
  writeFileSync(
    probe,
    `const found = [];
for (const spec of ${JSON.stringify(specs)}) {
  try { import.meta.resolve(spec); found.push(spec); } catch {}
}
console.log(JSON.stringify(found));
`,
  );
  const ran = spawnSync("node", [probe], { cwd: dir, encoding: "utf8" });
  const node = JSON.parse(ran.stdout || "[]") as string[];
  const { build } = await import("esbuild");
  const esbuild: string[] = [];
  for (const spec of specs) {
    const done = await build({
      stdin: { contents: `import ${JSON.stringify(spec)};`, resolveDir: dir, loader: "js" },
      bundle: true,
      write: false,
      platform: "neutral",
      logLevel: "silent",
      loader: { ".css": "empty" },
    }).then(
      () => true,
      () => false,
    );
    if (done) esbuild.push(spec);
  }
  return { node, esbuild };
}

const isText = (file: string) => !/\.(png|jpg|jpeg|gif|ico|woff2?|wasm|bpf)$/.test(file);

function run(command: string, args: string[], cwd: string) {
  const r = spawnSync(command, args, { cwd, encoding: "utf8" });
  return { ok: r.status === 0, output: `${r.stdout}${r.stderr}` };
}

if (import.meta.main) {
  const [tarballArg, moduleArg] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  const tarballs = tarballArg && resolve(tarballArg);
  const modules = moduleArg && resolve(moduleArg);
  const update = process.argv.includes("--update");
  if (!tarballs || !modules) {
    console.error("usage: npm-check.ts <tarballs-dir> <node_modules> [--update]");
    process.exit(2);
  }
  const problems: string[] = [];
  const fail = (id: string, message: string) => problems.push(`${id}: ${message}`);
  const work = mkdtempSync(join(tmpdir(), "npm-check-"));
  const budgetFile = join(here, "npm-budget.json");
  type Budget = Record<string, { packed: number; unpacked: number }>;
  const budget: Budget = existsSync(budgetFile)
    ? (JSON.parse(readFileSync(budgetFile, "utf8")) as Budget)
    : {};
  const measured: Budget = {};
  const repo = await readRepo();

  // One node_modules: the packages unpacked, everything else linked from the project's.
  const consumer = join(work, "consumer");
  const installed = join(consumer, "node_modules");
  mkdirSync(join(installed, "@paidia"), { recursive: true });
  writeFileSync(
    join(consumer, "package.json"),
    JSON.stringify({ name: "consumer", private: true, type: "module" }),
  );
  for (const entry of readdirSync(modules)) {
    if (entry === ".bin" || entry === "@paidia") continue;
    symlinkSync(join(modules, entry), join(installed, entry));
  }

  const tarballFiles = readdirSync(tarballs).filter((f) => f.endsWith(".tgz"));
  for (const f of tarballFiles)
    if (packageOfTarball(f) === undefined) fail("table", `${f} is no package of PACKAGES`);
  const tarballOf = (id: PackageId) => tarballFiles.find((f) => packageOfTarball(f) === id);
  const manifests: Partial<Record<PackageId, Manifest>> = {};
  for (const id of ids) {
    const file = tarballOf(id);
    if (!file) {
      fail(id, "no tarball");
      continue;
    }
    const dir = join(installed, names[id]);
    mkdirSync(dir, { recursive: true });
    const untar = run(
      "tar",
      ["-xzf", join(tarballs, file), "-C", dir, "--strip-components=1"],
      work,
    );
    if (!untar.ok) {
      fail(id, `tar: ${untar.output}`);
      continue;
    }
    const manifest = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as Manifest;
    manifests[id] = manifest;
    const files = listFiles(dir);

    // The golden list.
    const golden = join(here, "npm-golden", `${id}.txt`);
    const list = `${goldenList(files).join("\n")}\n`;
    if (update) writeFileSync(golden, list);
    else if (!existsSync(golden) || readFileSync(golden, "utf8") !== list) {
      const had = new Set(existsSync(golden) ? readFileSync(golden, "utf8").split("\n") : []);
      const now = new Set(list.split("\n"));
      const added = [...now].filter((f) => !had.has(f));
      const gone = [...had].filter((f) => !now.has(f));
      fail(id, `file list differs from npm-golden/${id}.txt: +[${added}] -[${gone}]`);
    }

    // The manifest.
    if (manifest.name !== names[id]) fail(id, `name ${manifest.name}`);
    if (manifest.version !== versionOf(repo, id))
      fail(id, `version ${manifest.version}, its train's is ${versionOf(repo, id)}`);
    if (manifest.license !== licenses[id].expression) fail(id, `license ${manifest.license}`);
    if (!manifest.engines?.node) fail(id, "no engines.node");
    const publish = publishing(id);
    if (JSON.stringify(manifest.repository) !== JSON.stringify(publish.repository))
      fail(id, `repository ${JSON.stringify(manifest.repository)}`);
    if (JSON.stringify(manifest.publishConfig) !== JSON.stringify(publish.publishConfig))
      fail(id, `publishConfig ${JSON.stringify(manifest.publishConfig)}`);
    for (const dep of Object.keys(manifest.dependencies ?? {}))
      if (!allowedDependency(id, dep)) fail(id, `dependency ${dep}`);
    if (row(id).builder === "framework" && manifest.peerDependencies?.[names.core] === undefined)
      fail(id, `${names.core} is not a peer`);
    for (const [key, value] of Object.entries(manifest.exports ?? {})) {
      if (key.includes("*")) fail(id, `export ${key} is a pattern`);
      for (const t of targets(value))
        if (!existsSync(join(dir, t))) fail(id, `export ${key}: no file ${t}`);
    }
    for (const key of kernelExports(manifest.exports ?? {}))
      fail(id, `export ${key} names a file of the kernel`);
    for (const problem of boundaryProblems(dir, manifest)) fail(id, problem);
    const texts = readdirSync(join(dir, "LICENSES"))
      .map((f) => f.replace(/\.txt$/, ""))
      .sort();
    if (texts.join() !== [...licenses[id].texts].sort().join()) fail(id, `LICENSES holds ${texts}`);

    // The licences of the files, and the store.
    const allowed = new Set([licenses[id].expression]);
    for (const f of files) {
      if (!isText(f)) continue;
      const text = readFileSync(join(dir, f), "utf8");
      if (text.includes("/nix/store")) fail(id, `${f}: a /nix/store path`);
      if (/\.(js|jsx)$/.test(f))
        for (const name of forbiddenImports(id === "solid", text))
          fail(id, `${f}: imports ${name}`);
      if (f.startsWith("LICENSES/") || /^LICENSE(-MIT|-APACHE)?$/.test(f)) continue;
      for (const found of identifiers(text))
        if (!allowed.has(found)) fail(id, `${f}: licence ${found}`);
    }
    const reuse = update ? { ok: true, output: "" } : run("reuse", ["lint"], dir);
    if (!reuse.ok) fail(id, `reuse lint:\n${reuse.output}`);

    measured[id] = {
      packed: statSync(join(tarballs, file)).size,
      unpacked: files.reduce((n, f) => n + statSync(join(dir, f)).size, 0),
    };

    // Each module of `dist/` that does something when it loads is in `sideEffects`, and no other is.
    const effects = id === "core" ? [...SIDE_EFFECTS, ...OWN_EFFECTS] : [];
    if (id !== "core" && manifest.sideEffects !== false && existsSync(join(dir, "dist")))
      fail(id, "sideEffects is not false");
    if (existsSync(join(dir, "dist")))
      for (const f of listFiles(join(dir, "dist")).filter((name) => name.endsWith(".js"))) {
        const path = `./dist/${f}`;
        const [effect] = moduleEffects(readFileSync(join(dir, path), "utf8"));
        const listed = effects.some((entry) => entry === path);
        if (effect !== undefined && !listed)
          fail(id, `${path} does something when it loads, and sideEffects lacks it: ${effect}`);
        if (effect === undefined && listed)
          fail(id, `${path} is in sideEffects and does nothing when it loads`);
      }
  }

  // The size budgets.
  const withRoom = (n: number) => Math.ceil((n * 1.1) / 1024) * 1024;
  if (update) {
    const rows = Object.entries(measured).map(([id, m]) => [
      id,
      { packed: withRoom(m.packed), unpacked: withRoom(m.unpacked) },
    ]);
    writeFileSync(budgetFile, `${JSON.stringify(Object.fromEntries(rows), null, 2)}\n`);
  } else {
    for (const [id, m] of Object.entries(measured)) {
      const b = budget[id];
      if (!b) fail(id, "no row in npm-budget.json");
      else {
        if (m.packed > b.packed) fail(id, `packed ${m.packed} bytes, budget ${b.packed}`);
        if (m.unpacked > b.unpacked) fail(id, `unpacked ${m.unpacked} bytes, budget ${b.unpacked}`);
      }
    }
  }

  // The consumer: every export resolves, and imports where Node can.
  const steps: string[] = [];
  for (const id of ids) {
    const manifest = manifests[id];
    if (!manifest) continue;
    for (const [key, value] of Object.entries(manifest.exports ?? {})) {
      const spec = key === "." ? manifest.name : `${manifest.name}/${key.slice(2)}`;
      const files = targets(value);
      // Types only (the JSX and template types of the bare elements): nothing to load.
      if (files.every((f) => f.endsWith(".d.ts"))) continue;
      if (browserOnly[id]?.includes(key) || files.every((f) => /\.(css|json)$/.test(f)))
        steps.push(`resolve(${JSON.stringify(spec)})`);
      else steps.push(`load(${JSON.stringify(spec)})`);
    }
  }
  writeFileSync(
    join(consumer, "check.mjs"),
    `import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
const failures = [];
const resolve = (spec) => {
  const url = import.meta.resolve(spec);
  if (!existsSync(fileURLToPath(url))) throw new Error("no file " + url);
};
const load = async (spec) => {
  resolve(spec);
  await import(spec);
};
const steps = [
${steps.map((s) => `  [${JSON.stringify(s)}, async () => await ${s}],`).join("\n")}
];
for (const [name, step] of steps) {
  try {
    await step();
  } catch (e) {
    failures.push(name + ": " + (e && e.message));
  }
}
if (failures.length) {
  console.error(failures.join("\\n"));
  process.exit(1);
}
console.log(steps.length + " exports resolve");
`,
  );
  const imports = run("node", ["check.mjs"], consumer);
  if (!imports.ok) fail("consumer", imports.output);
  else console.log(`consumer: ${imports.output.trim()}`);

  // No path of the core but its exports: `..` after an export's name reaches nothing (D111).
  const escaped = await escapes(consumer, ESCAPES);
  for (const spec of escaped.node) fail("core", `Node resolves ${spec}`);
  for (const spec of escaped.esbuild) fail("core", `esbuild resolves ${spec}`);

  // The kernel's Node entry is typed under both resolutions, and no browser build resolves it.
  const nodeOnly = [`${names.core}/testing/node`, `${names.core}/conformance`];
  writeFileSync(
    join(consumer, "node-test.ts"),
    `import { Engine, type EngineOptions, readerToken } from "${names.core}/testing/node";
import { Engine as KitEngine, startNodeWorker } from "${names.core}/conformance";
import { startTestServer } from "${names.core}/testing";
type IsAny<T> = 0 extends 1 & T ? true : false;
export const typed: [IsAny<typeof Engine>, IsAny<typeof readerToken>, IsAny<EngineOptions>, IsAny<typeof startTestServer>, IsAny<typeof KitEngine>, IsAny<typeof startNodeWorker>] = [false, false, false, false, false, false];
`,
  );
  const tsc = join(modules, "typescript", "bin", "tsc");
  for (const resolution of [
    ["--module", "preserve", "--moduleResolution", "bundler"],
    ["--module", "nodenext", "--moduleResolution", "nodenext"],
  ]) {
    const typed = run(
      "node",
      [
        tsc,
        "--noEmit",
        "--strict",
        "--skipLibCheck",
        "--types",
        "node",
        ...resolution,
        "node-test.ts",
      ],
      consumer,
    );
    if (!typed.ok) fail("core", `the Node entries under ${resolution[3]}:\n${typed.output}`);
  }
  for (const spec of nodeOnly) {
    writeFileSync(join(consumer, "page.js"), `import "${spec}";\n`);
    const browser = run(
      "node",
      [
        "--input-type=module",
        "-e",
        `import { build } from "vite";
try {
  await build({ root: ${JSON.stringify(consumer)}, logLevel: "silent", configFile: false,
    build: { write: false, rollupOptions: { input: ${JSON.stringify(join(consumer, "page.js"))} } } });
  console.log("resolved");
} catch (e) { console.log(String(e && e.message)); }`,
      ],
      consumer,
    );
    if (
      !browser.output.includes(spec.slice(names.core.length)) ||
      /^resolved/m.test(browser.output)
    )
      fail("core", `a browser build resolves ${spec}:\n${browser.output}`);
  }

  // A program that reads the pure data alone installs no editor. npm takes both packages from
  // their tarballs, so it needs no registry.
  const program = join(work, "program");
  mkdirSync(program);
  const tarball = (id: PackageId) => `file:${join(tarballs, tarballOf(id) ?? "")}`;
  writeFileSync(
    join(program, "package.json"),
    JSON.stringify({
      name: "program",
      private: true,
      dependencies: { [names.data]: tarball("data") },
      overrides: { [names.protocol]: tarball("protocol") },
    }),
  );
  const install = run("npm", ["install", "--offline", "--ignore-scripts", "--no-audit"], program);
  if (!install.ok) fail("data", `npm install:\n${install.output}`);
  const modulesOf = run("npm", ["ls", "--all", "--parseable"], program)
    .output.trim()
    .split("\n")
    .flatMap((path) => path.split("/node_modules/").slice(1))
    .sort();
  if (modulesOf.join() !== [names.data, names.protocol].join())
    fail("data", `a program of ${names.data} installs ${modulesOf}`);
  const reads = run(
    "node",
    [
      "--input-type=module",
      "-e",
      `import { checkCatalogue, validateSnapshot } from ${JSON.stringify(names.data)};
if (checkCatalogue({ $lang: "en", none: "x" }).length !== 1 || typeof validateSnapshot !== "function") process.exit(1);`,
    ],
    program,
  );
  if (!reads.ok) fail("data", `a program of ${names.data}:\n${reads.output}`);

  // React's bundlers read "use client" at the head of a file: each file that is written with it.
  const wrapper = row("react").holds;
  const react = join(installed, names.react);
  for (const f of listFiles(join(here, "..", wrapper)).filter((name) => /\.ts$/.test(name))) {
    const first = (path: string) => readFileSync(path, "utf8").split("\n", 1)[0];
    const built = join(react, "dist", f.replace(/ts$/, "js"));
    if (first(join(here, "..", wrapper, f)) === '"use client";' && first(built) !== '"use client";')
      fail("react", `dist/${f.replace(/ts$/, "js")} does not start with "use client"`);
  }

  // The installed command and every module it ships under `dist/build/`: each import must resolve
  // inside the package (or its dependencies), not in the source tree.
  const tools = join(installed, names.core, "dist", "build");
  const help = run("node", [join(tools, "cli.js"), "--help"], consumer);
  if (!help.ok) fail("core", `paidia --help:\n${help.output}`);
  for (const f of readdirSync(tools).filter((name) => name.endsWith(".js"))) {
    const load = run(
      "node",
      [
        "--input-type=module",
        "-e",
        `await import(${JSON.stringify(pathToFileURL(join(tools, f)).href)})`,
      ],
      consumer,
    );
    if (!load.ok)
      fail(
        "core",
        `dist/build/${f} does not import:\n${load.output.split("\n").slice(0, 6).join("\n")}`,
      );
  }

  // The remote reports the version of the package it is installed as (`GET /info`).
  const remote = join(installed, names.remote);
  const reported = run(
    "node",
    [
      "--input-type=module",
      "-e",
      `const { VERSION } = await import(${JSON.stringify(pathToFileURL(join(remote, "server.js")).href)}); process.stdout.write(VERSION)`,
    ],
    consumer,
  );
  const shipped = JSON.parse(readFileSync(join(remote, "package.json"), "utf8")).version;
  if (!reported.ok || reported.output.trim() !== shipped)
    fail("remote", `server.js reports ${reported.output.trim()}, its package.json says ${shipped}`);

  if (problems.length > 0) {
    console.error(`npm-check:\n${problems.map((p) => `  ${p}`).join("\n")}`);
    process.exit(1);
  }
  console.log(update ? "npm-check: golden lists and budgets written" : "npm-check: ok");
}
