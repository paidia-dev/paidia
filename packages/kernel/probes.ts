/**
 * WebAssembly feature probes (docs/plan.md D8): one tiny module per feature
 * of the manifest's `probes`, each valid only where its feature is. Asked
 * before anything is fetched, to pick a package's variant. Validating
 * compiles nothing, so a page whose policy forbids WebAssembly can ask.
 *
 * Each was made with wasm-tools 1.263.0 (gc, exceptions and tail-calls on
 * 2026-11-16, the others on 2026-11-30):
 * `wasm-tools parse` of the text below, `wasm-tools strip --all`, and
 * `wasm-tools validate --features=mvp,<feature>` passing while `mvp` alone
 * fails. JSPI has no module to validate; its JavaScript API is the probe.
 */
import type { Probe } from "../protocol/index.ts";

const bytes = (base64: string) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));

export const PROBE_MODULES: Record<Exclude<Probe, "jspi">, string> = {
  /** `(type $box (struct (field i32)))`; `i32.const 0 struct.new $box struct.get $box 0`. */
  gc: "AGFzbQEAAAABCQJfAX8AYAABfwMCAQEKDQELAEEA+wAA+wIAAAs=",
  /** Legacy exceptions: `(tag $oops)`; `try (result i32) throw $oops catch $oops i32.const 0 end`. */
  exceptions: "AGFzbQEAAAABCAJgAABgAAF/AwIBAQ0DAQAACg0BCwAGfwgABwBBAAsL",
  /** `(tag $e)`; `block (result exnref) try_table (catch_all_ref 0) throw $e end unreachable end drop i32.const 0`. Needs reference types too. */
  exnref: "AGFzbQEAAAABCAJgAABgAAF/AwIBAQ0DAQAAChMBEQACaR9AAQMACAALAAsaQQAL",
  /** `(func $zero (result i32) i32.const 0)`; `return_call $zero`. */
  "tail-calls": "AGFzbQEAAAABBQFgAAF/AwMCAAAKCwIEAEEACwQAEgAL",
  /** `(func (result v128) v128.const i32x4 0 0 0 0)`. */
  simd: "AGFzbQEAAAABBQFgAAF7AwIBAAoWARQA/QwAAAAAAAAAAAAAAAAAAAAACw==",
  /** `(memory i64 1)`. */
  memory64: "AGFzbQEAAAAFAwEEAQ==",
  /** `(memory 1) (memory 1)`. */
  "multi-memory": "AGFzbQEAAAAFBQIAAQAB",
  /**
   * `(import "wasm:js-string" "length" (func))`: a wrong type for the builtin. Valid as an import like
   * any other, and invalid where the engine knows the builtins it is asked with (`BUILTINS`).
   */
  "js-string": "AGFzbQEAAAABBAFgAAACGQEOd2FzbTpqcy1zdHJpbmcGbGVuZ3RoAAA=",
};

/** JavaScript's string functions as WebAssembly imports; an engine without them ignores the option. */
const BUILTINS = { builtins: ["js-string"] };

interface Wasm {
  validate(bytes: BufferSource, options?: typeof BUILTINS): boolean;
  Suspending?: unknown;
}

/** The probes this WebAssembly (`scope`'s) fails, in the order asked; all of them without WebAssembly. */
export function missingProbes(
  probes: readonly Probe[],
  scope: { WebAssembly?: Wasm } = globalThis,
): Probe[] {
  const wasm = scope.WebAssembly;
  if (typeof wasm?.validate !== "function") return [...probes];
  return probes.filter((probe) => {
    if (probe === "jspi") return typeof wasm.Suspending !== "function";
    try {
      const module = bytes(PROBE_MODULES[probe]);
      return probe === "js-string" ? wasm.validate(module, BUILTINS) : !wasm.validate(module);
    } catch {
      return true;
    }
  });
}

/** Whether WebAssembly exists here at all (Lockdown Mode turns it off). */
export const hasWebAssembly = (scope: { WebAssembly?: Wasm } = globalThis): boolean =>
  typeof scope.WebAssembly?.validate === "function";
