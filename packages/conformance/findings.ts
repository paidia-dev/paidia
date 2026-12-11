/**
 * What the conformance kit (./kit.ts) and the exercise harness
 * (./exercises.ts) share: the report of their findings, and the probes Node.js has.
 */

import type { Finding } from "../protocol/finding.ts";

/** Whether the running Node.js has the WebAssembly feature a variant probes for. */
export const hasProbe = (feature: string): boolean => {
  // Node.js 24 (V8 13) has GC, tail calls, exceptions (with exnref), SIMD,
  // memory64 and multi-memory; JSPI only behind a flag.
  if (feature === "jspi") return "Suspending" in WebAssembly;
  return true;
};

/** The findings as lines for a person, failures first. */
export function report(findings: Finding[]): string {
  const sorted = [...findings].sort((a, b) => Number(a.ok) - Number(b.ok));
  return sorted
    .map((f) => `${f.ok ? "ok  " : "FAIL"} ${f.check}${f.message ? `: ${f.message}` : ""}`)
    .join("\n");
}
