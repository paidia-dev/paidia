/**
 * What the conformance kit (./kit.ts) and the exercise harness
 * (./exercises.ts) share: the report of their findings, and the probes Node.js has.
 */

import { printable } from "../data/printable.ts";
import type { Finding } from "../protocol/finding.ts";

/** Whether the running Node.js has the WebAssembly feature a variant probes for. */
export const hasProbe = (feature: string): boolean => {
  // Node.js 24 has GC, tail calls, exceptions (with exnref), SIMD, memory64 and multi-memory;
  // JSPI without a flag only since 24.20.
  if (feature === "jspi") return "Suspending" in WebAssembly;
  return true;
};

/** The findings as lines for a person: failures, then warnings, then the rest. */
export function report(findings: Finding[]): string {
  const rank = (f: Finding) => (f.ok ? (f.warning ? 1 : 2) : 0);
  const sorted = [...findings].sort((a, b) => rank(a) - rank(b));
  return printable(
    sorted
      .map(
        (f) =>
          `${f.ok ? (f.warning ? "warn" : "ok  ") : "FAIL"} ${f.check}${f.message ? `: ${f.message}` : ""}`,
      )
      .join("\n"),
  );
}
