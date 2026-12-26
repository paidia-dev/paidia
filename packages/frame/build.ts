/**
 * Builds the sandbox frame documents (docs/plan.md D6):
 *
 *   <out>/frame/wasm/<hash>.html    may compile WebAssembly
 *   <out>/frame/eval/<hash>.html    may also evaluate JavaScript
 *   <out>/frame/plain/<hash>.html   neither: plain JavaScript
 *   <out>/frame/render/<hash>.html  draws renderers' output (D13)
 *   <out>/frames.json               their paths and policies, for the site build
 *
 * `<hash>` is that of the document and of the headers it is served with (`FRAME_HEADERS`).
 * A directory per policy: one header rule ending in `*` covers a policy's
 * documents, with or without `.html` (D68).
 *
 * Each document is one inline script (./main.ts, bundled), allowed by its
 * sha256, and a `<meta>` policy, so a host that sends no headers still
 * contains it. The header policy adds what a meta tag cannot carry:
 * `frame-ancestors` and `sandbox`.
 *
 *   node packages/frame/build.ts <out>
 */
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { build } from "vite";
import type { Policy } from "../protocol/manifest.ts";
import { FRAME_HEADERS, policies, renderPolicy } from "../sandbox/frame/policy.ts";

export { policies, renderPolicy };

type FramePolicy = Policy;

export interface FrameEntry {
  /** Relative to the output directory. */
  path: string;
  /** The policy in the document's `<meta>` tag. */
  meta: string;
  /** The policy for the header, without `frame-ancestors` (the site decides it). */
  header: string;
}

/** The worker frames by policy, and the renderer frame (D13). */
export type Frames = Record<FramePolicy | "render", FrameEntry>;

/** A frame's script, bundled into one classic script. */
export async function bundle(entry = "main.ts"): Promise<string> {
  const result = await build({
    configFile: false,
    logLevel: "warn",
    resolve: { preserveSymlinks: true },
    build: {
      write: false,
      minify: true,
      target: "es2022",
      lib: {
        entry: join(import.meta.dirname, entry),
        formats: ["iife"],
        name: "playgroundFrame",
        fileName: () => "frame.js",
      },
    },
  });
  const outputs = Array.isArray(result) ? result : [result];
  for (const output of outputs) {
    if (!("output" in output)) continue;
    for (const chunk of output.output) if (chunk.type === "chunk") return chunk.code;
  }
  throw new Error("vite produced no chunk for the frame");
}

const sha256 = (text: string, encoding: "base64" | "hex") =>
  createHash("sha256").update(text).digest(encoding);

/**
 * The renderer document's nested frame, where the renderer runs (`./render.ts`): the renderer
 * document's policy refuses each of its navigations.
 */
export const NESTED_FRAME = '<iframe sandbox="allow-scripts" title="Output"></iframe>';

/** A frame document: its policy, then `body` (the renderer's `NESTED_FRAME`) and its one script. */
export function documentFor(code: string, meta: string, body = ""): string {
  if (/<\/script|<!--/i.test(code))
    throw new Error("the frame's script contains </script or <!--, which would end it early");
  return [
    "<!doctype html>",
    '<html lang="en">',
    "<head>",
    '<meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="${meta}">`,
    "<title>Playground sandbox</title>",
    "</head>",
    "<body>",
    ...(body ? [body] : []),
    `<script>${code}</script>`,
    "</body>",
    "</html>",
    "",
  ].join("\n");
}

export async function buildFrames(out: string): Promise<Frames> {
  const code = await bundle();
  const scriptHash = sha256(code, "base64");
  const frames = {} as Frames;
  for (const [policy, csp] of Object.entries(policies(scriptHash)) as [
    FramePolicy,
    { meta: string; header: string },
  ][]) {
    const html = documentFor(code, csp.meta);
    const path = `frame/${policy}/${sha256(html + FRAME_HEADERS, "hex").slice(0, 12)}.html`;
    await mkdir(join(out, "frame", policy), { recursive: true });
    await writeFile(join(out, path), html);
    frames[policy] = { path, meta: csp.meta, header: csp.header };
  }
  const renderCode = await bundle("render-main.ts");
  const render = renderPolicy(sha256(renderCode, "base64"));
  const renderHtml = documentFor(renderCode, render.meta, NESTED_FRAME);
  const renderPath = `frame/render/${sha256(renderHtml + FRAME_HEADERS, "hex").slice(0, 12)}.html`;
  await mkdir(join(out, "frame", "render"), { recursive: true });
  await writeFile(join(out, renderPath), renderHtml);
  frames.render = { path: renderPath, meta: render.meta, header: render.header };
  await writeFile(join(out, "frames.json"), `${JSON.stringify(frames, null, 2)}\n`);
  return frames;
}

if (import.meta.main) {
  const [out] = process.argv.slice(2);
  if (!out) {
    console.error("usage: build.ts <out>");
    process.exit(2);
  }
  const frames = await buildFrames(out);
  for (const f of Object.values(frames)) console.log(f.path);
}
