// SPDX-License-Identifier: 0BSD
/**
 * Builds the crate to WebAssembly and writes the files that source.json names to `<out>`:
 *
 *   node build.ts <out>
 *
 *   server.js, lambda_bg.wasm           the worker: wasm-bindgen's glue, then glue.js, in one classic
 *                                       script (Chromium starts no module worker from the sandbox
 *                                       frame's blob: URL)
 *   lambda.crates.txt                   every crate the module is built from, with its licence
 *   lambda.THIRD-PARTY-NOTICES.txt      their licence and copyright texts, which MIT, BSD and the
 *                                       like ask every copy to carry
 *   source.json, the grammar, examples/ copies
 *
 * It needs `cargo` with the target wasm32-unknown-unknown, and the `wasm-bindgen` command at the
 * version of Cargo.toml's.
 */
import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";

interface Crate {
  id: string;
  name: string;
  version: string;
  license: string | null;
  source: string | null;
  manifest_path: string;
}

const TARGET = "wasm32-unknown-unknown";
const here = import.meta.dirname;
const [arg] = process.argv.slice(2);
if (!arg) {
  console.error("usage: build.ts <out>");
  process.exit(2);
}
const out = resolve(arg);

function fail(message: string): never {
  console.error(`build.ts: ${message}`);
  process.exit(1);
}

/** Runs a program in this directory and gives what it prints. */
function run(program: string, args: string[], env: Record<string, string> = {}): string {
  const result = spawnSync(program, args, {
    cwd: here,
    env: { ...process.env, ...env },
    encoding: "utf8",
    maxBuffer: 1 << 28,
    stdio: ["ignore", "pipe", "inherit"],
  });
  if (result.error) fail(`${program} does not start: ${result.error.message}`);
  if (result.status !== 0) fail(`${program} ${args[0]} failed`);
  return result.stdout;
}

// The crates that go into the module, by name.
const metadata = JSON.parse(
  run("cargo", ["metadata", "--format-version", "1", "--locked", "--filter-platform", TARGET]),
) as { packages: Crate[]; resolve: { nodes: { id: string }[] }; target_directory: string };
const used = new Set(metadata.resolve.nodes.map((n) => n.id));
const order = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const crates = metadata.packages
  .filter((c) => used.has(c.id))
  .sort((a, b) => order(a.name, b.name) || order(a.version, b.version));

const wanted = crates.find((c) => c.name === "wasm-bindgen")?.version;
const has = run("wasm-bindgen", ["--version"]).trim().split(" ").at(-1);
if (has !== wanted)
  fail(`the wasm-bindgen command is ${has}, Cargo.toml has ${wanted}: they must be the same`);

// The module's panic messages name source files. Without this they would name your home directory.
const remap = [
  `--remap-path-prefix=${run("rustc", ["--print", "sysroot"]).trim()}=/rust-toolchain`,
  `--remap-path-prefix=${process.env.CARGO_HOME ?? join(homedir(), ".cargo")}=/cargo`,
].join(" ");
run("cargo", ["build", "--release", "--lib", "--locked", "--target", TARGET], {
  CARGO_BUILD_RUSTFLAGS: process.env.CARGO_BUILD_RUSTFLAGS ?? remap,
});

mkdirSync(out, { recursive: true });
run("wasm-bindgen", [
  "--target",
  "no-modules",
  "--no-typescript",
  "--out-dir",
  out,
  join(metadata.target_directory, TARGET, "release", "lambda.wasm"),
]);
const glue = join(out, "lambda.js");
writeFileSync(
  join(out, "server.js"),
  readFileSync(glue, "utf8") + readFileSync(join(here, "glue.js"), "utf8"),
);
rmSync(glue);

writeFileSync(
  join(out, "lambda.crates.txt"),
  crates.map((c) => `${c.name} ${c.version} ${c.license ?? "unknown"}\n`).join(""),
);

// Each text once, with every crate that carries it.
const carriers = new Map<string, string[]>();
for (const crate of crates.filter((c) => c.source !== null)) {
  const dir = dirname(crate.manifest_path);
  // A file such as LICENSE-MIT, or the files of a directory such as LICENSES/.
  const texts = readdirSync(dir, { withFileTypes: true })
    .filter((entry) => /^(licen[cs]e|copying|notice|copyright)/i.test(entry.name))
    .flatMap((entry) =>
      entry.isDirectory()
        ? readdirSync(join(dir, entry.name), { withFileTypes: true })
            .filter((inner) => inner.isFile())
            .map((inner) => join(entry.name, inner.name))
        : [entry.name],
    )
    .sort()
    .map((file) => join(dir, file));
  // The text of a crate that carries none: yours to add.
  const added = join(here, "licences", `${crate.name}.txt`);
  if (texts.length === 0 && existsSync(added)) texts.push(added);
  if (texts.length === 0)
    fail(`${crate.name} (${crate.license}) carries no licence text: write it to ${added}`);
  for (const file of texts) {
    const text = readFileSync(file, "utf8");
    carriers.set(text, [...(carriers.get(text) ?? []), `${crate.name} ${crate.version}`]);
  }
}
writeFileSync(
  join(out, "lambda.THIRD-PARTY-NOTICES.txt"),
  [
    "Third-party notices: the licence and copyright texts of the crates this module links.\n",
    ...[...carriers].map(([text, names]) => `\n==== ${names.join(", ")} ====\n\n${text}`),
  ].join(""),
);

for (const file of ["lambda-template.tmLanguage.json", "source.json", "examples"]) {
  // The copy of an earlier build goes first: an example that was renamed since is not kept.
  rmSync(join(out, file), { recursive: true, force: true });
  cpSync(join(here, file), join(out, file), { recursive: true });
}
