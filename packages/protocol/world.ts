// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * What a package's worker finds as `self.playground` (docs/protocol.md §3.1). `packages/frame/world.ts` makes
 * it, in the sandbox frame and in the conformance kit; `@paidia/worker` declares it for a worker's code.
 */
export interface World {
  /** The paths of the package's files, the lazy ones too. */
  readonly files: readonly string[];
  /** A `blob:` URL of a file, for a loader that wants a URL. Throws for a lazy one until a `fetch` of it resolved. */
  url(path: string): string;
  /**
   * The worker is not ready before `promise` resolves, and unavailable if it rejects: for a runtime
   * that loads after the entry returned. `serve()` of a promise calls it.
   */
  starting(promise: PromiseLike<unknown>): void;
  /**
   * The worker's interrupt word (§4.4); only where the frame is isolated and the variant names the
   * feature `interrupt`.
   */
  readonly interrupt?: Int32Array;
  /** The canvas the page handed over for a run, once (§5.2.2); only in the sandbox frame. */
  canvas?(request: number): Promise<OffscreenCanvas>;
  /** Hands over that canvas's last picture, once, before the run's answer (§5.2.2). */
  picture?(request: number, picture: ImageBitmap): void;
  /** Node's module loader; only in the conformance kit and a remote's Node.js, never in a browser. */
  readonly node?: { getBuiltinModule(id: string): unknown };
}
