/**
 * Builds the one-script embed (docs/plan.md D88) and the framed embed's scripts into the
 * framework's npm package directory, after the elements (`build.ts` into `cdn/`, then
 * `packages/build/npm-mapped.ts` into `cdn/mapped/`), the frame documents (`packages/frame/build.ts`) and, if there, the
 * package's `themes/` and `locales/`:
 *
 *   node packages/element/embed-build.ts <package-dir> <frames-dir>
 *
 * It writes `cdn/frames/<policy>/<hash>.html` (the frame documents, for a site
 * to copy and for an inline frame to fetch), completes `cdn/mapped/chunks.json`, the loader's
 * table, with those and the theme sheets and catalogues (each SHA-384), checks the directory
 * against it (`pinned.ts`), and writes `cdn/embed.js`: `embed.ts` with that table inside. Then
 * `cdn/embed-frame.js`, the client a framing page imports (`embed-frame.ts`), and
 * `cdn/embed-page.js`, the script of the page `paidia site --embed-page` writes
 * (`embed-page.ts`), for the framed embed (D101); and `cdn/pack.js`, the code that `paidia pack` writes
 * into a pack (`pack.ts`, D251). Each is one file; none names `allow-same-origin`.
 */
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { build } from "vite";
import { noNodeEntry } from "./no-node-entry.ts";
import { noFramework } from "./no-framework.ts";
import { type Asset, type ChunkTable, sri } from "./chunks.ts";
import { checkPinned } from "./pinned.ts";

/** The files of `dir` with `extension`, as table entries (paths relative to `cdn/mapped/`). */
function assets(
  dir: string,
  extension: string,
  relative: string,
  skip: (name: string) => boolean = () => false,
): Record<string, Asset> {
  const found: Record<string, Asset> = {};
  if (!existsSync(dir)) return found;
  for (const file of readdirSync(dir)
    .filter((f) => f.endsWith(extension) && !skip(f))
    .sort())
    found[file.slice(0, -extension.length)] = {
      path: `${relative}/${file}`,
      hash: sri(readFileSync(join(dir, file))),
    };
  return found;
}

/**
 * One script of `cdn/`, `entry` and what it imports bundled into one minified file. None of
 * them makes a sandboxed frame, so none may name the token a sandboxed frame must never carry
 * (D105): the framed embed's client makes a frame of another origin, without the attribute. It is a module, or
 * with `name` the text of a classic script that puts the entry's exports in the variable `name`.
 */
async function bundleOne(
  entry: string,
  file: string,
  { define = {}, name }: { define?: Record<string, string>; name?: string } = {},
): Promise<string> {
  const result = await build({
    configFile: false,
    logLevel: "warn",
    plugins: [noNodeEntry, noFramework],
    resolve: { preserveSymlinks: true },
    define,
    build: {
      write: false,
      minify: process.env["PG_NOMINIFY"] === undefined,
      target: "es2022",
      lib: {
        entry: join(import.meta.dirname, entry),
        ...(name === undefined ? { formats: ["es"] } : { formats: ["iife"], name }),
        fileName: () => file,
      },
    },
  });
  const chunks = (Array.isArray(result) ? result : [result]).flatMap((output) =>
    "output" in output ? output.output.filter((c) => c.type === "chunk") : [],
  );
  const [chunk, ...more] = chunks;
  if (chunk === undefined || more.length > 0) throw new Error(`${file} must be one file`);
  if (chunk.code.includes("allow-same-origin")) throw new Error(`${file} names allow-same-origin`);
  return chunk.code;
}

export async function buildEmbed(pkg: string, frames: string): Promise<ChunkTable> {
  const mapped = join(pkg, "cdn", "mapped");
  const table = JSON.parse(readFileSync(join(mapped, "chunks.json"), "utf8")) as ChunkTable;

  // The frame documents: `frame/<policy>/<hash>.html` of the frames build, as `cdn/frames/…`.
  const documents: Record<string, Asset> = {};
  const index = JSON.parse(readFileSync(join(frames, "frames.json"), "utf8")) as Record<
    string,
    { path: string }
  >;
  for (const [kind, { path }] of Object.entries(index)) {
    const target = path.replace(/^frame\//, "frames/");
    mkdirSync(join(pkg, "cdn", target, ".."), { recursive: true });
    copyFileSync(join(frames, path), join(pkg, "cdn", target));
    documents[kind] = {
      path: `../${target}`,
      hash: sri(readFileSync(join(frames, path))),
    };
  }
  table.frames = documents;
  // The theme sheets and the message catalogues stay where the package keeps them: one copy.
  const styles = assets(join(pkg, "themes"), ".css", "../../themes", (n) => n === "all.css");
  if (Object.keys(styles).length > 0) table.styles = styles;
  const locales = assets(join(pkg, "locales"), ".js", "../../locales");
  if (Object.keys(locales).length > 0) table.locales = locales;
  writeFileSync(join(mapped, "chunks.json"), `${JSON.stringify(table, null, 1)}\n`);
  checkPinned(mapped);

  const cdn = join(pkg, "cdn");
  writeFileSync(
    join(cdn, "embed.js"),
    await bundleOne("embed.ts", "embed.js", { define: { __PG_TABLE__: JSON.stringify(table) } }),
  );
  // The framed embed (D101): the framing page's client, and the script of the page that
  // `paidia site --embed-page` writes into a built directory.
  writeFileSync(join(cdn, "embed-frame.js"), await bundleOne("embed-frame.ts", "embed-frame.js"));
  writeFileSync(join(cdn, "embed-page.js"), await bundleOne("embed-page.ts", "embed-page.js"));
  // A pack's code (D251), in the variable that its writer calls (`packages/build/pack.ts`).
  writeFileSync(
    join(cdn, "pack.js"),
    await bundleOne("pack.ts", "pack.js", { name: "paidiaPack" }),
  );
  return table;
}

if (import.meta.main) {
  const [pkg, frames] = process.argv.slice(2);
  if (!pkg || !frames) {
    console.error("usage: embed-build.ts <package-dir> <frames-dir>");
    process.exit(2);
  }
  await buildEmbed(pkg, frames);
}
