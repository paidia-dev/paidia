/**
 * `checks.sandbox-default` (docs/plan.md D105): the default build's frame documents
 * and header files are the goldens in `tests/golden/sandbox-default/`, no bundle
 * of the build names `allow-same-origin`, and one makes a frame with `allow-scripts`.
 *
 *   node tests/sandbox-default.ts <built-directory>            compare
 *   node tests/sandbox-default.ts <built-directory> --update   rewrite the goldens
 *
 * A frame document is compared with its script and the script's hash taken out (the
 * script changes with every code change; the document's structure and policy do not),
 * after checking that the one script is the one the policy's hash names. The header
 * files are rendered from the directory's `headers.json` for the base `/paidia/`, hashes
 * taken out. Changing a golden changes what the default sandbox is: only with the
 * author's approval (`.claude/rules/sandbox.md`).
 */
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import {
  rulesFor,
  toCaddy,
  toHeadersFile,
  toNginx,
  validateHeadersData,
} from "../packages/headers/index.ts";

const goldenDir = join(import.meta.dirname, "golden", "sandbox-default");

const HASH = /'sha256-[A-Za-z0-9+/=]+'/g;
const SCRIPT = /<script>([\s\S]*?)<\/script>/g;

/** The frame document without its script, and its policies without the script's hash. */
export function normaliseDocument(html: string, kind: string): string {
  const scripts = [...html.matchAll(SCRIPT)];
  if (scripts.length !== 1 || (html.match(/<script/g) ?? []).length !== 1)
    throw new Error(`${kind}: a frame document holds exactly one inline script`);
  const script = (scripts[0] as RegExpMatchArray)[1] as string;
  const hashes = html.match(HASH) ?? [];
  const expected = `'sha256-${createHash("sha256").update(script).digest("base64")}'`;
  if (hashes.length !== 1 || hashes[0] !== expected)
    throw new Error(`${kind}: the policy's script hash is not the hash of the document's script`);
  return html
    .replace(SCRIPT, "<script>/* the frame's script */</script>")
    .replace(HASH, "'sha256-HASH'");
}

/** The header files `headers.json` renders to under `/paidia/`, hashes taken out. */
export function headerFiles(headersJson: string): Record<string, string> {
  const rules = rulesFor(validateHeadersData(JSON.parse(headersJson)), { base: "/paidia/" });
  const hash = (text: string) => text.replace(HASH, "'sha256-HASH'");
  return {
    _headers: hash(toHeadersFile(rules)),
    "nginx.conf": hash(toNginx(rules)),
    Caddyfile: hash(toCaddy(rules)),
  };
}

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)],
  );
}

/** What the golden directory should hold for a built directory. */
export function expected(built: string): Record<string, string> {
  const index = JSON.parse(readFileSync(join(built, "index.json"), "utf8")) as {
    frames: Record<string, string>;
  };
  const out: Record<string, string> = {};
  for (const [kind, path] of Object.entries(index.frames))
    out[`frame-${kind}.html`] = normaliseDocument(readFileSync(join(built, path), "utf8"), kind);
  Object.assign(out, headerFiles(readFileSync(join(built, "headers.json"), "utf8")));
  return out;
}

/** The problems of a built directory, as lines: golden differences and `allow-same-origin`. */
export function problems(built: string): string[] {
  const found: string[] = [];
  const want = expected(built);
  for (const [name, text] of Object.entries(want)) {
    let golden: string | undefined;
    try {
      golden = readFileSync(join(goldenDir, name), "utf8");
    } catch {
      found.push(`${name}: no golden (node tests/sandbox-default.ts <dir> --update writes it)`);
      continue;
    }
    if (golden !== text) found.push(`${name}: differs from tests/golden/sandbox-default/${name}`);
  }
  for (const name of readdirSync(goldenDir))
    if (!(name in want)) found.push(`${name}: a golden the build has no file for`);
  let sandboxed = false;
  for (const file of files(built))
    if (/\.(js|html|mjs)$/.test(file)) {
      const text = readFileSync(file, "utf8");
      if (text.includes("allow-same-origin"))
        found.push(`${relative(built, file)}: names allow-same-origin`);
      // The string literal in any of JavaScript's quotes: minified code writes `allow-scripts`.
      if (/(["'`])allow-scripts\1/.test(text)) sandboxed = true;
    }
  if (!sandboxed) found.push('no bundle makes a frame with sandbox="allow-scripts"');
  return found;
}

if (import.meta.main) {
  const [built, flag] = process.argv.slice(2);
  if (!built) {
    console.error("usage: sandbox-default.ts <built-directory> [--update]");
    process.exit(2);
  }
  if (flag === "--update") {
    rmSync(goldenDir, { recursive: true, force: true });
    mkdirSync(goldenDir, { recursive: true });
    for (const [name, text] of Object.entries(expected(built)))
      writeFileSync(join(goldenDir, name), text);
    console.log(`wrote ${Object.keys(expected(built)).length} goldens`);
  } else {
    const found = problems(built);
    for (const line of found) console.error(line);
    if (found.length > 0) {
      console.error(
        "the default sandbox changed: that needs the author's approval (.claude/rules/sandbox.md)",
      );
      process.exit(1);
    }
    console.log("the default sandbox is the golden one");
  }
}
