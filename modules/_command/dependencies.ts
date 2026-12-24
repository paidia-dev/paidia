/**
 * Copies what an installed npm package needs at run time, from one `node_modules` to another
 * (modules/command.nix): its `dependencies`, its peers that are not optional, and theirs.
 *
 *   node dependencies.ts <from node_modules> <to node_modules> <package already in to>…
 */
import { cpSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

interface Manifest {
  dependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  peerDependenciesMeta?: Record<string, { optional?: boolean }>;
}

const [from = "", to = "", ...queue] = process.argv.slice(2);
for (const name of queue) {
  const {
    dependencies = {},
    peerDependencies = {},
    peerDependenciesMeta = {},
  } = JSON.parse(readFileSync(join(to, name, "package.json"), "utf8")) as Manifest;
  const peers = Object.keys(peerDependencies).filter((p) => !peerDependenciesMeta[p]?.optional);
  for (const needed of [...Object.keys(dependencies), ...peers]) {
    // A version of its own is inside it, and copied with it.
    const nested = join(name, "node_modules", needed);
    if (existsSync(join(to, nested))) queue.push(nested);
    if (existsSync(join(to, nested)) || existsSync(join(to, needed))) continue;
    cpSync(join(from, needed), join(to, needed), { recursive: true, dereference: true });
    queue.push(needed);
  }
}
