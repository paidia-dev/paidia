/**
 * The sandbox frames' Content-Security-Policies (docs/plan.md D6, D13, D105, D119), as
 * data both sides use: the build writes them into the frame documents, and the page
 * compares what a frame reports (`listening`) with what it expects of that kind, and
 * refuses another (`sandbox-mismatch`). A switch that changes what a frame may do adds
 * directives through `extra` (the network switch's `connect-src`, `../network/policy.ts`).
 * No imports but a type: the page loads this with the core.
 */
import type { Policy } from "../../protocol/manifest.ts";

/** What a page asks for: a worker policy, or the renderer frame (D13). */
export type FrameKind = Policy | "render";

/** The kinds of policy that a frame document has: the page's, and the renderer frame's that allows WebAssembly (D273). */
export type PolicyKind = FrameKind | "render-wasm";

/**
 * What the headers of every frame document come to, as a short hash. A browser keeps a frame document for a year, together
 * with the headers it came with, so a document's name is the hash of its text and this: a change of a header gives each
 * a new name, and every reader's browser asks for it. `headers/index.test.ts` holds it to the headers.
 */
export const FRAME_HEADERS = "3670c25d86b0";

/** The script hash in a policy: the one part a page cannot know before the frame has spoken. */
export const SCRIPT_HASH = /'sha256-[A-Za-z0-9+/=]+'/g;
const PLACEHOLDER = "'sha256-HASH'";

/**
 * The worker policies, in their meta and header forms; `extra` adds directives a switch asks
 * for (a whole directive each, as `connect-src https://api.example.org`) after `worker-src`.
 */
export function policies(
  scriptHash: string,
  options: { extra?: readonly string[] } = {},
): Record<Policy, { meta: string; header: string }> {
  const extra = options.extra ?? [];
  const base = (evaluates: boolean, wasm = true) =>
    [
      "default-src 'none'",
      `script-src 'sha256-${scriptHash}' blob:${wasm ? " 'wasm-unsafe-eval'" : ""}${evaluates ? " 'unsafe-eval'" : ""}`,
      "worker-src blob:",
      ...extra,
      "base-uri 'none'",
      "form-action 'none'",
    ].join("; ");
  return {
    wasm: { meta: base(false), header: `${base(false)}; sandbox allow-scripts` },
    eval: { meta: base(true), header: `${base(true)}; sandbox allow-scripts` },
    // Plain JavaScript: no WebAssembly either.
    plain: { meta: base(false, false), header: `${base(false, false)}; sandbox allow-scripts` },
  };
}

/**
 * The renderer frame's policy: its script and the renderer module (blob:);
 * styles, images and fonts from inside it; no worker (`worker-src` would fall
 * back to `script-src`'s `blob:`); nothing over the network, no eval, no
 * WebAssembly. `default-src 'none'` is also the frame's `frame-src`: it refuses
 * every navigation of the nested frame the renderer runs in (`frame/render.ts`).
 * With `wasm` it may compile WebAssembly too, and nothing else changes: the frame for a
 * package's renderer that asks for it, on a site that lets the package draw (D273).
 */
export function renderPolicy(scriptHash: string, wasm = false): { meta: string; header: string } {
  const meta = [
    "default-src 'none'",
    `script-src 'sha256-${scriptHash}' blob:${wasm ? " 'wasm-unsafe-eval'" : ""}`,
    "style-src 'unsafe-inline'",
    "img-src data: blob:",
    "font-src data:",
    "worker-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");
  return { meta, header: `${meta}; sandbox allow-scripts` };
}

/**
 * The meta policy a frame of this kind must report, its script hash left out. Only worker
 * frames take extra directives: the renderer frame never reaches the network.
 */
export function expectedPolicy(kind: PolicyKind, extra: readonly string[] = []): string {
  if (kind === "render" || kind === "render-wasm")
    return renderPolicy("HASH", kind === "render-wasm").meta;
  return policies("HASH", { extra })[kind].meta;
}

/**
 * Whether `reported`, the policy a frame says it runs under, is exactly the policy of
 * `kind` (and `extra`), apart from the script's hash (one hash, in `script-src`).
 */
export function policyMatches(
  kind: PolicyKind,
  reported: string,
  extra: readonly string[] = [],
): boolean {
  if ((reported.match(SCRIPT_HASH) ?? []).length !== 1) return false;
  return reported.replace(SCRIPT_HASH, PLACEHOLDER) === expectedPolicy(kind, extra);
}
