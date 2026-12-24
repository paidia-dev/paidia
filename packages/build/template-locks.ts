/**
 * Writes the lock of each template with npm packages, `templates/<name>/package-lock.json`, as npm would once
 * the `@paidia/*` packages are published (docs/plan.md D212):
 *
 *   nix build .#npm-tarballs --out-link <tarballs>
 *   node packages/build/template-locks.ts <tarballs>
 *
 * It first sets the templates' `@paidia/*` versions to the repository's, so this one command also moves the
 * templates to a new version. npm resolves; for the scope `@paidia` it asks a registry on loopback that
 * describes the tarballs with their addresses on npmjs.org. They have no integrity there: a tarball's hash
 * changes with each commit, and `lib.mkNodeModules` takes the package from the store.
 *
 * npm keeps what a lock already has: delete one first to move its other packages. The gate on a package's
 * age is the repository's (`.npmrc`), which a template does not hold.
 */
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { unpack } from "./api-surface.ts";
import { names, type Repo, versionOf } from "./npm-common.ts";

const root = join(import.meta.dirname, "..", "..");
const json = (file: string) => JSON.parse(readFileSync(file, "utf8"));

/** The templates that have npm packages: their directories. */
export const npmTemplates = () =>
  readdirSync(join(root, "templates"), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => join(root, "templates", entry.name))
    .filter((dir) => readdirSync(dir).includes("package.json"));

/** The `@paidia/*` packages of a template that are at another version than the repository's. */
export function staleVersions(dir: string, repo: Repo): Record<string, string> {
  const { devDependencies = {} } = json(join(dir, "package.json"));
  return Object.fromEntries(
    Object.entries(names)
      .map(([id, name]) => [name, versionOf(repo, id as keyof typeof names)] as const)
      .filter(([name, version]) => name in devDependencies && devDependencies[name] !== version),
  );
}

async function main(tarballs: string): Promise<void> {
  const work = mkdtempSync(join(tmpdir(), "paidia-locks-"));
  const manifests = new Map(
    [...unpack(tarballs, work).values()].map((dir) => {
      const manifest = json(join(dir, "package.json"));
      return [manifest.name as string, manifest] as const;
    }),
  );
  const registry = createServer((request, response) => {
    const name = decodeURIComponent((request.url ?? "").slice(1));
    const manifest = manifests.get(name);
    if (!manifest) return void response.writeHead(404).end();
    const { version } = manifest;
    const file = `${name.split("/")[1]}-${version}.tgz`;
    const tarball = `https://registry.npmjs.org/${name}/-/${file}`;
    response.setHeader("content-type", "application/json");
    response.end(
      JSON.stringify({
        name,
        "dist-tags": { latest: version },
        versions: { [version]: { ...manifest, dist: { tarball } } },
        time: { [version]: "2026-01-01T00:00:00.000Z" },
      }),
    );
  }).listen(0, "127.0.0.1");
  await once(registry, "listening");
  const { port } = registry.address() as AddressInfo;
  try {
    for (const dir of npmTemplates()) {
      const file = join(dir, "package.json");
      let text = readFileSync(file, "utf8");
      for (const [name, version] of Object.entries(
        staleVersions(dir, json(join(root, "package.json"))),
      ))
        text = text.replace(new RegExp(`("${name}": )"[^"]*"`), `$1"${version}"`);
      writeFileSync(file, text);
      const npm = spawn(
        "npm",
        [
          "install",
          "--package-lock-only",
          `--userconfig=${join(root, ".npmrc")}`,
          `--@paidia:registry=http://127.0.0.1:${port}/`,
        ],
        { cwd: dir, stdio: "inherit" },
      );
      const [code] = await once(npm, "exit");
      if (code !== 0) throw new Error(`npm install in ${dir} exited ${code}`);
    }
  } finally {
    registry.close();
    rmSync(work, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const [tarballs] = process.argv.slice(2);
  if (!tarballs) {
    console.error("usage: template-locks.ts <tarballs-dir>");
    process.exit(2);
  }
  await main(tarballs);
}
