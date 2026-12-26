import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { cargoProblems, locksOf, npmProblems } from "./lock-sources.ts";

const integrity = `sha512-${"A".repeat(86)}==`;
const at = (name: string, file: string) => `https://registry.npmjs.org/${name}/-/${file}.tgz`;

/** The problems of a lock with one entry, `node_modules/<folder>`, that the project asks for. */
const entry = (folder: string, fields: object, wants = "^1.0.0", template = false) =>
  npmProblems(
    JSON.stringify({
      lockfileVersion: 3,
      packages: {
        "": { dependencies: { [folder]: wants } },
        [`node_modules/${folder}`]: { version: "1.2.3", integrity, ...fields },
      },
    }),
    template,
  );

it("takes a package of npm at its own address, an alias that is asked for and what is linked", () => {
  expect(entry("a", { resolved: at("a", "a-1.2.3") })).toEqual([]);
  expect(entry("@s/a", { resolved: at("@s/a", "a-1.2.3") })).toEqual([]);
  expect(entry("a-7", { name: "a", resolved: at("a", "a-1.2.3") }, "npm:a@^1")).toEqual([]);
  expect(entry("b/node_modules/a", { resolved: at("a", "a-1.2.3") })).toEqual([]);
  const store = { resolved: "file:.paidia-core", integrity: undefined };
  expect(entry("@paidia/core", store)).toEqual([]);
  const linked = (target: string) =>
    npmProblems(
      JSON.stringify({
        lockfileVersion: 3,
        packages: { "": {}, "node_modules/a": { link: true, resolved: target }, "parts/a": {} },
      }),
    );
  expect(linked("parts/a")).toEqual([]);
  expect(linked("https://evil.example/a.tgz")).toHaveLength(2);
});

it("refuses another host, another package's address or version, and an entry without its hash", () => {
  const good = at("a", "a-1.2.3");
  for (const resolved of [
    undefined,
    "https://evil.example/a/-/a-1.2.3.tgz",
    good.replace("https:", "http:"),
    at("b", "b-1.2.3"),
    at("a", "a-1.2.4"),
    "git+ssh://git@github.com/a/a.git#0123456",
    "file:.paidia-core",
  ])
    expect(entry("a", { resolved }), resolved).toHaveLength(1);
  for (const hash of [undefined, "", "sha1-AAAA", "sha512-AAAA"])
    expect(entry("a", { resolved: good, integrity: hash }), hash).toHaveLength(1);
  // A version that leads to another package.
  const version = "1.2.3/../../../b/-/b-9.9.9";
  expect(entry("a", { version, resolved: at("a", `a-${version}`) })).toHaveLength(1);
  // A name of its own that nobody asks for is another package in this one's place.
  expect(entry("a", { name: "b", resolved: at("b", "b-1.2.3") })).toHaveLength(1);
  expect(npmProblems('{"lockfileVersion":1,"dependencies":{}}')).toHaveLength(1);
});

it("lets only a template's `@paidia/*` be without a hash", () => {
  const core = { resolved: at("@paidia/core", "core-1.2.3"), integrity: undefined };
  expect(entry("@paidia/core", core, "1.2.3", true)).toEqual([]);
  expect(entry("@paidia/core", core)).toHaveLength(1);
  expect(entry("a", { ...core, resolved: at("a", "a-1.2.3") }, "1", true)).toHaveLength(1);
});

it("takes a crate of the project or of crates.io, and no line that Cargo does not write", () => {
  const crate = (...lines: string[]) =>
    cargoProblems(
      `# made by Cargo\nversion = 4\n\n[[package]]\nname = "a"\nversion = "1.0.0"\n${lines.join("\n")}\ndependencies = [\n "b",\n]\n`,
    );
  const source = 'source = "registry+https://github.com/rust-lang/crates.io-index"';
  const checksum = `checksum = "${"0".repeat(64)}"`;
  expect(crate(source, checksum)).toEqual([]);
  expect(cargoProblems('version = 4\n\n[[package]]\nname = "a"\nversion = "1.0.0"\n')).toEqual([]);
  expect(crate(source)).toHaveLength(1);
  expect(crate('source = "git+https://evil.example/a#0123456"')).toHaveLength(1);
  expect(crate('source = "registry+https://evil.example/index"', checksum)).toHaveLength(1);
  expect(crate(` ${source}`, checksum)).toHaveLength(1);
  const elsewhere = `[[package]]\nname = "a"\nversion = "1.0.0/../../b/9.9.9"\n${source}\n${checksum}\n`;
  expect(cargoProblems(elsewhere)).toHaveLength(1);
  expect(cargoProblems('version = 4\npackage = [{ name = "a", source = "git+x" }]\n')).toHaveLength(
    1,
  );
});

it("finds the locks by their names, wherever they are", () => {
  const root = mkdtempSync(join(tmpdir(), "locks-"));
  try {
    mkdirSync(join(root, "a/.b"), { recursive: true });
    for (const file of [
      "Cargo.lock",
      "a/package-lock.json",
      "a/b.Cargo.lock",
      "a/c-Cargo.lock",
      "a/.b/npm-shrinkwrap.json",
      "a/flake.lock",
    ])
      writeFileSync(join(root, file), "");
    expect(locksOf(root).sort()).toEqual([
      "Cargo.lock",
      "a/.b/npm-shrinkwrap.json",
      "a/b.Cargo.lock",
      "a/c-Cargo.lock",
      "a/package-lock.json",
    ]);
  } finally {
    rmSync(root, { recursive: true });
  }
});
