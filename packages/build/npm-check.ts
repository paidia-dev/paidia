/**
 * The npm packages' check (docs/plan.md D82): every tarball of
 * `packages.npm-tarballs` is unpacked and held to
 *
 * - its golden file list (`npm-golden/<id>.txt`; declaration files are left
 *   out and chunk hashes are `HASH`), so a file that appears or goes is a
 *   change someone made on purpose,
 * - its `package.json` (name, `license`, `engines`, the dependencies it may
 *   have, every export's files present, and none of them the kernel's, D111),
 * - its licences: no file of another part (the SPDX identifiers it holds),
 *   `reuse lint` on the unpacked directory,
 * - no `/nix/store` string in any file,
 * - no import of Solid outside `dist/adapters/solid/` and `dist/astro/index.js`, and none of the tests' `axe-core`,
 * - its size budget (`npm-budget.json`, bytes),
 * - `sideEffects`: a module of `dist/` that does something to another one when it loads is in the
 *   list (`packages/element/side-effects.ts`), or a site's bundler would leave it out,
 * - a consumer: the packages installed into one `node_modules`, and every
 *   export resolved, and imported where Node can (the elements and the Solid
 *   components need a browser or a JSX plugin),
 * - a program that depends on `@paidia/data` alone: npm installs it and
 *   `@paidia/protocol`, and nothing else,
 * - "use client" at the head of each React module that is written with it,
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
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { type ESTree, parseAst } from "vite";
import { SIDE_EFFECTS } from "../element/side-effects.ts";
import { licenses, names, type PackageId } from "./npm-common.ts";
import { targets } from "./npm-exports.ts";

const ids = Object.keys(names) as PackageId[];
const here = import.meta.dirname;

/** Exports that need a browser or a framework's own build (Svelte's compiler, Angular's linker): resolved, not imported, under Node. */
export const browserOnly: Partial<Record<PackageId, string[]>> = {
  main: [
    "./element",
    "./element/define",
    "./loader",
    "./embed",
    "./svelte",
    "./angular",
    "./astro/Playground.astro",
  ],
};

/** The dependencies each package may have (the protocol has none). */
const allowedDependencies: Record<PackageId, (name: string) => boolean> = {
  protocol: () => false,
  data: (n) => n === names.protocol,
  worker: (n) => n === names.protocol,
  remote: (n) => n === names.protocol || n === "ws" || n === "@types/ws",
  main: (n) => n !== names.remote,
};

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
 * What a built file of the npm package must not name (docs/plan.md D127): Solid, outside the
 * Solid wrapper's own folder and the Astro integration (`solidHydrationHash`), and the tests' accessibility checker, anywhere. Bundled chunks
 * are held by the build's own plugin (`packages/element/no-framework.ts`); this reads the
 * specifiers of the compiled files.
 */
export function forbiddenImports(file: string, text: string): string[] {
  const names =
    /(?:from|import)\s*\(?\s*["'](solid-js|@solidjs\/[^"']*|axe-core|@axe-core\/[^"']*)/g;
  // The Astro integration reads Solid's hydration script when the site has Solid installed.
  const solidAllowed = file.startsWith("dist/adapters/solid/") || file === "dist/astro/index.js";
  return [...text.matchAll(names)]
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

const isText = (file: string) => !/\.(png|jpg|jpeg|gif|ico|woff2?|wasm|bpf)$/.test(file);

interface Manifest {
  name: string;
  license: string;
  engines?: { node?: string };
  dependencies?: Record<string, string>;
  exports?: Record<string, unknown>;
}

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

  // One node_modules: the packages unpacked, everything else linked from the project's.
  const consumer = join(work, "consumer");
  const installed = join(consumer, "node_modules");
  mkdirSync(join(installed, "@paidia"), { recursive: true });
  for (const entry of readdirSync(modules)) {
    if (entry === ".bin" || entry === names.main || entry === "@paidia") continue;
    symlinkSync(join(modules, entry), join(installed, entry));
  }

  const tarballOf = (id: PackageId) =>
    readdirSync(tarballs).find(
      (f) =>
        f.endsWith(".tgz") &&
        f.replace(/-\d.*$/, "") === names[id].replace("@", "").replace("/", "-"),
    );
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
    if (manifest.license !== licenses[id].expression) fail(id, `license ${manifest.license}`);
    if (!manifest.engines?.node) fail(id, "no engines.node");
    for (const dep of Object.keys(manifest.dependencies ?? {}))
      if (!allowedDependencies[id](dep)) fail(id, `dependency ${dep}`);
    for (const [key, value] of Object.entries(manifest.exports ?? {}))
      for (const t of targets(value))
        if (!t.includes("*") && !existsSync(join(dir, t))) fail(id, `export ${key}: no file ${t}`);
    for (const key of kernelExports(manifest.exports ?? {}))
      fail(id, `export ${key} names a file of the kernel`);
    const texts = readdirSync(join(dir, "LICENSES"))
      .map((f) => f.replace(/\.txt$/, ""))
      .sort();
    if (texts.join() !== [...licenses[id].texts].sort().join()) fail(id, `LICENSES holds ${texts}`);

    // The licences of the files, and the store.
    const allowed = new Set(id === "remote" ? ["AGPL-3.0-or-later"] : ["MIT OR Apache-2.0"]);
    for (const f of files) {
      if (!isText(f)) continue;
      const text = readFileSync(join(dir, f), "utf8");
      if (text.includes("/nix/store")) fail(id, `${f}: a /nix/store path`);
      if (/\.(js|jsx)$/.test(f))
        for (const name of forbiddenImports(f, text)) fail(id, `${f}: imports ${name}`);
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
      if (key.includes("*")) {
        // The subpaths a pattern export has: one per file its default target matches.
        const target = targets(value).at(-1) ?? "";
        const [before = "", after = ""] = target.slice(2).split("*");
        const dir = join(installed, manifest.name, before);
        for (const f of listFiles(dir).filter((name) => name.endsWith(after))) {
          const step = key.startsWith("./cdn/") || /\.(css|json)$/.test(f) ? "resolve" : "load";
          steps.push(
            `${step}(${JSON.stringify(spec.replace("*", f.slice(0, f.length - after.length)))})`,
          );
        }
      } else if (
        browserOnly[id]?.includes(key) ||
        targets(value).every((f) => /\.(css|json)$/.test(f))
      )
        steps.push(`resolve(${JSON.stringify(spec)})`);
      // Types only (the JSX types of the bare elements): nothing to load.
      else if (!targets(value).every((f) => f.endsWith(".d.ts")))
        steps.push(`load(${JSON.stringify(spec)})`);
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

  // Each module of `dist/` that does something when it loads is in `sideEffects`, and no other is.
  const main = join(installed, names.main);
  for (const f of listFiles(join(main, "dist")).filter((name) => name.endsWith(".js"))) {
    const path = `./dist/${f}`;
    const [effect] = moduleEffects(readFileSync(join(main, path), "utf8"));
    const listed = [...SIDE_EFFECTS, ...OWN_EFFECTS].some((entry) => entry === path);
    if (effect !== undefined && !listed)
      fail("main", `${path} does something when it loads, and sideEffects lacks it: ${effect}`);
    if (effect === undefined && listed)
      fail("main", `${path} is in sideEffects and does nothing when it loads`);
  }

  // React's bundlers read "use client" at the head of a file: each file that is written with it.
  const wrapper = "adapters/react";
  for (const f of listFiles(join(here, "..", wrapper)).filter((name) => /\.ts$/.test(name))) {
    const first = (path: string) => readFileSync(path, "utf8").split("\n", 1)[0];
    const built = join(main, "dist", wrapper, f.replace(/ts$/, "js"));
    if (first(join(here, "..", wrapper, f)) === '"use client";' && first(built) !== '"use client";')
      fail("main", `dist/${wrapper}/${f.replace(/ts$/, "js")} does not start with "use client"`);
  }

  // The installed command and every module it ships under `dist/build/`: each import must resolve
  // inside the package (or its dependencies), not in the source tree.
  const tools = join(main, "dist", "build");
  const help = run("node", [join(tools, "cli.js"), "--help"], consumer);
  if (!help.ok) fail("main", `paidia --help:\n${help.output}`);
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
        "main",
        `dist/build/${f} does not import:\n${load.output.split("\n").slice(0, 6).join("\n")}`,
      );
  }

  if (problems.length > 0) {
    console.error(`npm-check:\n${problems.map((p) => `  ${p}`).join("\n")}`);
    process.exit(1);
  }
  console.log(update ? "npm-check: golden lists and budgets written" : "npm-check: ok");
}
