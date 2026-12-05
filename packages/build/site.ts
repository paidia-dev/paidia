/**
 * A playgrounds directory (docs/plan.md D17, D19, D68): the frame documents,
 * the element, each language package, its files stored once, an index, and
 * the headers as data. It has no base: every URL is relative to `index.json`,
 * so one build serves under any path.
 *
 *   index.json                   version 2 (protocol/directory.ts): packages, frames, blobs
 *   messages/<tag>.js            a message catalogue (D81), listed in index.json with its hash
 *   blobs/<sha256>.<ext>         every worker file and part, once, immutable
 *   packages/<id>.<hash>/…       each package without its worker files: manifest,
 *                                grammar, renderers, examples (named by the manifest's hash)
 *   frame/<policy>/<hash>.html   from packages/frame/build.ts
 *   element/…                    from packages/element/build.ts
 *   headers.json                 the rules as data (packages/headers)
 *   headers/_headers, nginx.conf, Caddyfile   only when a base is given
 *
 * A file two packages or variants share is one blob, and a changed example
 * moves only its package's directory, not the engine's files.
 *
 * Every id and alias names one package. With `precompress`, each file a
 * host would compress gets a brotli sibling `<file>.br`, for a server that
 * serves precompressed files (Caddy's `precompressed br`, nginx's
 * `brotli_static`); the headers enable that for Caddy and nginx.
 *
 * A package may also come from npm (D88): a directory with `cdn/index.json` (a language's
 * npm package, `packages/build/npm-language.ts`) or an `index.json` itself, which is a built
 * directory of one or more packages. Its index is validated (its paths stay inside it), its
 * package directories and the blobs they list are copied as they are, and its entries join
 * the site's index. Its frame documents are not copied: the site's are the framework's.
 *
 * With a `network` list (D105) it also holds a frame document per worker policy made for that
 * list, `frame/network/<policy>/<hash>.html`, whose policy adds `connect-src <list>`; the
 * default documents stay, and foreign code runs in them. `index.json` records the list
 * (`sandbox`), and `element/sandbox.js` is the page's script: it loads `define.js` and calls
 * `configure({ sandbox })` with the same values, so the page and the build cannot differ.
 *
 * The frame documents come from `frames`: the frame build's output (`frames.json` and
 * `frame/`), or the framework's npm package `cdn/` (`frames/<policy>/<hash>.html`).
 *
 *   node packages/build/site.ts [--precompress] [--base <base>] [--messages <dir>] [--network <origin>]… [--renderers package|<ids>] <out> <frames-dir> <element-dir|-> <package-dir>…
 */
import { createHash } from "node:crypto";
import { chmod, copyFile, cp, mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";
import { promisify } from "node:util";
import { brotliCompress, constants } from "node:zlib";
import {
  headersData,
  normaliseBase,
  rulesFor,
  toCaddy,
  toHeadersFile,
  toNginx,
} from "../headers/index.ts";
import { validateNetwork, withNetwork } from "../frame/policy.ts";
import { parseRenderers, type Renderers } from "./sandbox-record.ts";
import {
  blobName,
  type Catalogue,
  checkCatalogue,
  type DirectoryIndex,
  distinctBytes,
  formatIssues,
  type IndexPackage,
  type Manifest,
  manifestSchema,
  roleBytes,
  rolesServed,
  validate,
  validateIndex,
  variantsAt,
} from "../protocol/index.ts";

export interface SiteOptions {
  out: string;
  /** Where the site will serve it: also renders `headers/` for that base. Without it, none. */
  base?: string;
  frames: string;
  element?: string;
  packages: string[];
  /** Write `<file>.br` beside each file a host would compress. */
  precompress?: boolean;
  /** The framework's version, for `index.json`. */
  version?: string;
  /** Write `headers.json` and the headers for `base` (default true; a CDN package needs none). */
  headers?: boolean;
  /**
   * A directory of message catalogues, `<tag>.json` each (D81): written as
   * `messages/<tag>.js` and listed in `index.json` with their hashes, for the
   * elements to load when a page speaks that language. Each is checked.
   */
  messages?: string;
  /**
   * The origins programs may reach (`sandbox.network`, D105), exact (`https://api.example.org`):
   * the frame documents are also made for this list, and the page must configure the same.
   */
  network?: string[];
  /**
   * `"package"` or package ids: whose own renderers may run (D109 row 12); the page sets
   * `sandbox.renderers` the same. Recorded in `index.json`; left out, none run.
   */
  renderers?: Renderers;
}

/**
 * Extensions of the files hosts compress (Cloudflare's list), as
 * `assemble`'s `HOST_COMPRESSED`: `assemble` stores any other file gzipped
 * already. A part (`<file>.part<N>`) counts by its file's extension.
 */
const COMPRESSIBLE = /\.(js|mjs|json|wasm|html|css|svg|txt|map)(\.part\d+)?$/i;

const brotli = promisify(brotliCompress);

/** Every file under `dir`, as paths relative to it. */
async function files(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries.filter((e) => e.isFile()).map((e) => relative(dir, join(e.parentPath, e.name)));
}

/** Writes `<file>.br` beside each compressible file under `dir`, when brotli shrinks it. */
export async function precompress(dir: string): Promise<string[]> {
  const written: string[] = [];
  const todo = (await files(dir)).filter((f) => COMPRESSIBLE.test(f));
  // A package copied from the Nix store keeps its read-only directories.
  for (const parent of new Set(todo.map((f) => join(dir, f, "..")))) {
    const { mode } = await stat(parent);
    if (!(mode & 0o200)) await chmod(parent, mode | 0o200);
  }
  // zlib's asynchronous calls run on libuv's thread pool: a few at a time.
  const next = async (): Promise<void> => {
    const file = todo.shift();
    if (file === undefined) return;
    const bytes = await readFile(join(dir, file));
    const compressed = await brotli(bytes, {
      params: {
        [constants.BROTLI_PARAM_QUALITY]: 11,
        [constants.BROTLI_PARAM_LGWIN]: 24,
        [constants.BROTLI_PARAM_SIZE_HINT]: bytes.byteLength,
      },
    });
    if (compressed.byteLength < bytes.byteLength) {
      await writeFile(join(dir, `${file}.br`), compressed);
      written.push(file);
    }
    return next();
  };
  await Promise.all(Array.from({ length: 4 }, next));
  return written.sort();
}

/** Throws unless every id and alias names one package. */
export function checkNames(packages: readonly { id: string; aliases: readonly string[] }[]): void {
  const owner = new Map<string, string>();
  for (const { id, aliases } of packages)
    for (const name of new Set([id, ...aliases])) {
      const other = owner.get(name);
      if (other === undefined) owner.set(name, id);
      else if (name === id && other === id) throw new Error(`two packages with the id ${id}`);
      else throw new Error(`${name} names two packages: ${other} and ${id}`);
    }
}

/** Every stored piece of a manifest's workers: its path in the package, the file's path, and its hash. */
export function pieces(manifest: Manifest): { path: string; file: string; hash: string }[] {
  return manifest.workers.flatMap((w) =>
    w.variants.flatMap((v) =>
      v.files.flatMap((f) =>
        (f.parts ?? [{ path: f.path, hash: f.hash }]).map((p) => ({
          path: p.path,
          file: f.path,
          hash: p.hash,
        })),
      ),
    ),
  );
}

/** The index's entry for a package: what a host shows before it loads the manifest. */
export function indexEntry(manifest: Manifest, path: string): IndexPackage {
  const count = Math.max(...manifest.workers.map((w) => w.variants.length));
  const served = rolesServed(manifest);
  // The i-th way to run: each worker's i-th variant, or its last (the engine's choice).
  const variants = Array.from({ length: count }, (_, i) => {
    const chosen = variantsAt(manifest, i);
    // A file two workers list is stored once, so it counts once (D113).
    const all = distinctBytes(chosen);
    return {
      runtime: chosen.some((v) => v?.runtime === "wasm") ? ("wasm" as const) : ("js" as const),
      probes: [...new Set(chosen.flatMap((v) => v?.probes ?? []))],
      bytes: all.bytes,
      runBytes: all.runBytes,
      roles: Object.fromEntries(served.map((role) => [role, roleBytes(manifest, i, [role]).bytes])),
    };
  });
  return {
    id: manifest.id,
    name: manifest.name,
    aliases: manifest.aliases,
    path,
    license: manifest.license,
    outputs: manifest.outputs.map(({ id, title, triggers }) => ({ id, title, triggers })),
    variants,
  };
}

/**
 * Writes `messages/<tag>.js` for each `<tag>.json` in `dir`: `export default`
 * of the catalogue, so a bundler can import it and the page can read it as
 * text. Returns the index's `messages` entries.
 */
export async function writeMessages(
  dir: string,
  out: string,
): Promise<NonNullable<DirectoryIndex["messages"]>> {
  const listed: NonNullable<DirectoryIndex["messages"]> = {};
  await mkdir(join(out, "messages"), { recursive: true });
  // `en.notes.json` and the like are notes for translators, not catalogues.
  for (const name of (await readdir(dir))
    .filter((f) => f.endsWith(".json") && !f.endsWith(".notes.json"))
    .sort()) {
    const tag = name.slice(0, -".json".length);
    const catalogue = JSON.parse(await readFile(join(dir, name), "utf8")) as Catalogue;
    const problems = checkCatalogue(catalogue);
    if (catalogue.$lang !== tag) problems.push(`$lang is "${catalogue.$lang}", not "${tag}"`);
    if (problems.length > 0) throw new Error(`${name}: ${problems.join("; ")}`);
    const text = `export default ${JSON.stringify(catalogue)};\n`;
    await writeFile(join(out, "messages", `${tag}.js`), text);
    listed[tag] = {
      path: `messages/${tag}.js`,
      hash: createHash("sha256").update(text).digest("hex"),
    };
  }
  return listed;
}

type FrameEntries = Record<"wasm" | "eval" | "plain" | "render", { path: string; header: string }>;

/**
 * The frame documents of `dir`, copied to `out/frame/`: the frame build's output
 * (`frames.json`, `frame/`), or the npm package's `cdn/` (`frames/<policy>/<hash>.html`,
 * whose header policy is its `<meta>` policy and `sandbox allow-scripts`, as the build wrote it).
 */
export async function copyFrames(dir: string, out: string): Promise<FrameEntries> {
  const listed = join(dir, "frames.json");
  if (await stat(listed).catch(() => undefined)) {
    await cp(join(dir, "frame"), join(out, "frame"), { recursive: true });
    return JSON.parse(await readFile(listed, "utf8")) as FrameEntries;
  }
  const entries: Partial<FrameEntries> = {};
  for (const kind of ["wasm", "eval", "plain", "render"] as const) {
    const [name, ...more] = (await readdir(join(dir, "frames", kind)).catch(() => [])).filter((f) =>
      f.endsWith(".html"),
    );
    if (name === undefined || more.length > 0)
      throw new Error(`${dir}: frames/${kind}/ must hold one frame document`);
    const html = await readFile(join(dir, "frames", kind, name), "utf8");
    const meta = /<meta http-equiv="Content-Security-Policy" content="([^"]*)">/.exec(html)?.[1];
    if (meta === undefined) throw new Error(`${dir}/frames/${kind}/${name}: no policy in a <meta>`);
    await mkdir(join(out, "frame", kind), { recursive: true });
    await copyFile(join(dir, "frames", kind, name), join(out, "frame", kind, name));
    entries[kind] = { path: `frame/${kind}/${name}`, header: `${meta}; sandbox allow-scripts` };
  }
  return entries as FrameEntries;
}

/**
 * The worker frames made for a network list (D105): each default document with its policy
 * replaced, written to `frame/network/<policy>/<hash>.html`. The entries' keys are the
 * directory under `frame/`, so the header rules and `verify` treat them like any other.
 */
export async function networkFrames(
  out: string,
  frames: Record<"wasm" | "eval" | "plain", { path: string }>,
  network: readonly string[],
  prefix = "frame/",
): Promise<Record<"wasm" | "eval" | "plain", { path: string; header: string }>> {
  const made = {} as Record<"wasm" | "eval" | "plain", { path: string; header: string }>;
  // A frame directory copied from the Nix store keeps its read-only mode.
  const { mode } = await stat(join(out, prefix));
  if (!(mode & 0o200)) await chmod(join(out, prefix), mode | 0o200);
  for (const kind of ["wasm", "eval", "plain"] as const) {
    const html = withNetwork(await readFile(join(out, frames[kind].path), "utf8"), kind, network);
    const meta = /<meta http-equiv="Content-Security-Policy" content="([^"]*)">/.exec(html)?.[1];
    const hash = createHash("sha256").update(html).digest("hex").slice(0, 12);
    const path = `${prefix}network/${kind}/${hash}.html`;
    await mkdir(join(out, prefix, "network", kind), { recursive: true });
    await writeFile(join(out, path), html);
    made[kind] = { path, header: `${meta}; sandbox allow-scripts` };
  }
  return made;
}

/**
 * The page's script for a sandbox the build was given (D105): it loads `define.js` and calls
 * `configure` with the values `index.json` records. A page loads this in place of `define.js`.
 */
export function sandboxScript(sandbox: { network: string[]; renderers?: Renderers }): string {
  const value = {
    ...(sandbox.network.length > 0 ? { network: sandbox.network } : {}),
    ...(sandbox.renderers ? { renderers: sandbox.renderers } : {}),
  };
  return `import { configure } from "./define.js";\nconfigure({ sandbox: ${JSON.stringify(value)} });\n`;
}

/**
 * The packages of a built directory from npm (`<dir>/cdn/index.json`, or `<dir>/index.json`):
 * their directories and blobs copied to `out`, their index entries returned.
 */
async function addBuilt(dir: string, out: string): Promise<IndexPackage[]> {
  const root = (await stat(join(dir, "cdn", "index.json")).catch(() => undefined))
    ? join(dir, "cdn")
    : dir;
  // Validated: its paths stay inside its directory, so a copy never reaches outside it.
  let index: DirectoryIndex;
  try {
    index = validateIndex(JSON.parse(await readFile(join(root, "index.json"), "utf8")));
  } catch (error) {
    throw new Error(`${root}/${error instanceof Error ? error.message : String(error)}`);
  }
  for (const entry of index.packages) {
    const path = entry.path.endsWith("/") ? entry.path : `${entry.path}/`;
    await cp(join(root, path), join(out, path), { recursive: true, dereference: true });
    const text = await readFile(join(root, path, "manifest.json"), "utf8");
    const result = validate(manifestSchema, JSON.parse(text));
    if (!result.ok) throw new Error(`${root}/${path}: ${formatIssues(result.issues)}`);
    for (const piece of pieces(result.value)) {
      const name = blobName(piece.hash, piece.file);
      const target = join(out, "blobs", name);
      if (!(await stat(target).catch(() => undefined)))
        await copyFile(join(root, index.blobs, name), target);
    }
  }
  return index.packages;
}

export async function assembleSite(options: SiteOptions): Promise<void> {
  const { out } = options;
  await mkdir(join(out, "packages"), { recursive: true });
  await mkdir(join(out, "blobs"), { recursive: true });
  const network = validateNetwork(options.network ?? [], "network");
  const frameEntries = await copyFrames(options.frames, out);
  const lowered = network.length > 0 || options.renderers !== undefined;
  const listed = network.length > 0 ? await networkFrames(out, frameEntries, network) : undefined;
  if (options.element) {
    await cp(options.element, join(out, "element"), { recursive: true });
    if (lowered) {
      // A copy from the Nix store keeps its read-only directory.
      await chmod(join(out, "element"), 0o755);
      await writeFile(
        join(out, "element", "sandbox.js"),
        sandboxScript({ network, ...(options.renderers ? { renderers: options.renderers } : {}) }),
      );
    }
  }

  const entries: IndexPackage[] = [];
  for (const dir of options.packages) {
    if (
      !(await stat(join(dir, "manifest.json")).catch(() => undefined)) &&
      ((await stat(join(dir, "cdn", "index.json")).catch(() => undefined)) ||
        (await stat(join(dir, "index.json")).catch(() => undefined)))
    ) {
      const added = await addBuilt(dir, out);
      checkNames([...entries, ...added]);
      entries.push(...added);
      continue;
    }
    const text = await readFile(join(dir, "manifest.json"), "utf8");
    const result = validate(manifestSchema, JSON.parse(text));
    if (!result.ok) throw new Error(`${dir}: ${formatIssues(result.issues)}`);
    const manifest = result.value;
    checkNames([...entries, manifest]);
    const stored = pieces(manifest);
    const hash = createHash("sha256").update(text).digest("hex").slice(0, 12);
    const path = `packages/${manifest.id}.${hash}/`;
    const worker = new Set(stored.map((p) => p.path));
    // Dereferencing: `renamePackage` links its files (modules/engine-lib.nix).
    // The worker files go to `blobs/`, not into the package's directory.
    await cp(dir, join(out, path), {
      recursive: true,
      dereference: true,
      filter: (source) => !worker.has(relative(dir, source).split(sep).join("/")),
    });
    for (const piece of stored) {
      const source = join(dir, piece.path);
      const digest = createHash("sha256")
        .update(await readFile(source))
        .digest("hex");
      if (digest !== piece.hash)
        throw new Error(
          `${manifest.id}: ${piece.path} is not the file the manifest lists (sha256 differs)`,
        );
      const target = join(out, "blobs", blobName(piece.hash, piece.file));
      if (!(await stat(target).catch(() => undefined))) await copyFile(source, target);
    }
    entries.push({
      ...indexEntry(manifest, path),
      hash: createHash("sha256").update(text).digest("hex"),
    });
    // A package's own renderer runs only when the site says so (D109 row 12): say how.
    if (manifest.renderers && manifest.renderers.length > 0) {
      const runs =
        options.renderers === "package" ||
        (Array.isArray(options.renderers) && options.renderers.includes(manifest.id));
      if (!runs)
        console.warn(
          `note: ${manifest.id} declares renderers (${manifest.renderers.map((r) => r.kind).join(", ")}); they draw only if the site allows them: paidia site --renderers package (or --renderers ${manifest.id}), and configure({ sandbox: { renderers } }) to match`,
        );
    }
  }

  const messages = options.messages ? await writeMessages(options.messages, out) : undefined;

  const frames = Object.fromEntries(
    Object.entries(frameEntries).map(([policy, f]) => [policy, f.path]),
  ) as DirectoryIndex["frames"];
  const base = options.base === undefined ? undefined : normaliseBase(options.base);
  const index: DirectoryIndex = {
    paidia: 2,
    ...(options.version === undefined ? {} : { version: options.version }),
    blobs: "blobs/",
    packages: entries,
    ...(messages && Object.keys(messages).length > 0 ? { messages } : {}),
    frames,
    ...(lowered
      ? {
          sandbox: {
            ...(network.length > 0 ? { network } : {}),
            ...(options.renderers
              ? {
                  renderers:
                    typeof options.renderers === "string"
                      ? options.renderers
                      : [...options.renderers],
                }
              : {}),
            ...(listed
              ? {
                  frames: {
                    wasm: listed.wasm.path,
                    eval: listed.eval.path,
                    plain: listed.plain.path,
                  },
                }
              : {}),
          },
        }
      : {}),
    ...(base === undefined ? {} : { headers: { base } }),
  };
  await writeFile(join(out, "index.json"), `${JSON.stringify(index, null, 2)}\n`);

  if (options.headers === false) {
    if (options.precompress) await precompress(out);
    return;
  }
  const data = headersData({
    frames: {
      ...Object.fromEntries(
        Object.entries(frameEntries).map(([policy, f]) => [policy, { header: f.header }]),
      ),
      ...Object.fromEntries(
        Object.entries(listed ?? {}).map(([policy, f]) => [
          `network/${policy}`,
          { header: f.header },
        ]),
      ),
    },
    ...(options.precompress ? { precompressed: true } : {}),
  });
  await writeFile(join(out, "headers.json"), `${JSON.stringify(data, null, 2)}\n`);
  if (base !== undefined) {
    const list = rulesFor(data, { base });
    await mkdir(join(out, "headers"), { recursive: true });
    await writeFile(join(out, "headers", "_headers"), toHeadersFile(list));
    await writeFile(join(out, "headers", "nginx.conf"), toNginx(list));
    await writeFile(join(out, "headers", "Caddyfile"), toCaddy(list));
  }
  if (options.precompress) await precompress(out);
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  let precompressed = false;
  let base: string | undefined;
  let messages: string | undefined;
  const origins: string[] = [];
  let renderers: Renderers | undefined;
  for (;;) {
    if (args[0] === "--precompress") {
      precompressed = true;
      args.shift();
    } else if (args[0] === "--base") {
      args.shift();
      base = args.shift();
    } else if (args[0] === "--messages") {
      args.shift();
      messages = args.shift();
    } else if (args[0] === "--network") {
      args.shift();
      origins.push(args.shift() ?? "");
    } else if (args[0] === "--renderers") {
      args.shift();
      try {
        renderers = parseRenderers(args.shift() ?? "");
      } catch (error) {
        console.error(error instanceof Error ? error.message : String(error));
        process.exit(2);
      }
    } else break;
  }
  const [out, frames, element, ...packages] = args;
  if (!out || !frames || element === undefined) {
    console.error(
      "usage: site.ts [--precompress] [--base <base>] [--messages <dir>] [--network <origin>]… [--renderers package|<ids>] <out> <frames-dir> <element-dir|-> <package-dir>…",
    );
    process.exit(2);
  }
  const root = JSON.parse(
    await readFile(join(dirname(import.meta.filename), "..", "..", "package.json"), "utf8").catch(
      () => "{}",
    ),
  ) as { version?: string };
  await assembleSite({
    out,
    ...(base === undefined ? {} : { base }),
    frames,
    ...(element === "-" ? {} : { element }),
    packages,
    ...(messages === undefined ? {} : { messages }),
    ...(origins.length > 0 ? { network: origins } : {}),
    ...(renderers === undefined ? {} : { renderers }),
    ...(precompressed ? { precompress: true } : {}),
    ...(root.version === undefined ? {} : { version: root.version }),
  });
}
