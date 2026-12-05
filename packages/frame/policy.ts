/**
 * The sandbox frames' Content-Security-Policies (docs/plan.md D6, D13, D105), as
 * data both sides use: the build writes them into the frame documents, and the page
 * compares what a frame reports (`listening`) with what it expects of that kind, and
 * refuses another (`sandbox-mismatch`). No imports: the page loads this with the core.
 */
import type { Policy } from "../protocol/manifest.ts";

/** What a page asks for: a worker policy, or the renderer frame (D13). */
export type FrameKind = Policy | "render";

/** The script hash in a policy: the one part a page cannot know before the frame has spoken. */
const SCRIPT_HASH = /'sha256-[A-Za-z0-9+/=]+'/g;
const PLACEHOLDER = "'sha256-HASH'";

/** The worker policies, in their meta and header forms. */
export function policies(scriptHash: string): Record<Policy, { meta: string; header: string }> {
  const base = (evaluates: boolean, wasm = true) =>
    [
      "default-src 'none'",
      `script-src 'sha256-${scriptHash}' blob:${wasm ? " 'wasm-unsafe-eval'" : ""}${evaluates ? " 'unsafe-eval'" : ""}`,
      "worker-src blob:",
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
 * styles, images and fonts from inside it; nothing over the network, no
 * eval, no WebAssembly.
 */
export function renderPolicy(scriptHash: string): { meta: string; header: string } {
  const meta = [
    "default-src 'none'",
    `script-src 'sha256-${scriptHash}' blob:`,
    "style-src 'unsafe-inline'",
    "img-src data: blob:",
    "font-src data:",
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");
  return { meta, header: `${meta}; sandbox allow-scripts` };
}

/** The meta policy a frame of this kind must report, its script hash left out. */
export function expectedPolicy(kind: FrameKind): string {
  return (kind === "render" ? renderPolicy("HASH") : policies("HASH")[kind]).meta;
}

/**
 * Whether `reported`, the policy a frame says it runs under, is exactly the policy of
 * `kind`, apart from the script's hash (one hash, in `script-src`).
 */
export function policyMatches(kind: FrameKind, reported: string): boolean {
  if ((reported.match(SCRIPT_HASH) ?? []).length !== 1) return false;
  return reported.replace(SCRIPT_HASH, PLACEHOLDER) === expectedPolicy(kind);
}
