// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * What a security switch is (docs/plan.md D119). A switch is a directory of this one, and
 * nothing else knows its rules; the kernel loads its page side, the build tools its Node
 * side. The files of a directory are the parts of the `Switch`:
 *
 * - `validate.ts`: `validate`, synchronous and in `define.js`, so `configure()` throws at the
 *   call (the validators together stay under 1.5 kB of lean script);
 * - `page.ts`: `page`, a chunk loaded through the loader's guard at the first engine start,
 *   only when the page's value is not the default (a chunk that fails to load fails the start);
 * - `build.ts`, `verify.ts`: Node only, what `paidia site` writes for a value and what
 *   `paidia verify` checks of the record;
 * - `policy.ts` (the frame's policy rules, where the switch changes them) and `expected.json`
 *   (the escape table of a page with this switch lowered).
 *
 * The set is closed: a switch from outside this directory is not a seam, and adding or
 * widening one needs the author's approval and a table (`.claude/rules/sandbox.md`).
 */
import type { FrameSource, FrameVariant, Release } from "../kernel/frames.ts";
import type { Launched, Launcher } from "../kernel/sandbox.ts";
import type { Policy } from "../protocol/manifest.ts";

/** Starts a sandbox frame for a worker policy (what an engine's `launch` is). */
export type FrameOpener = (policy: Policy) => Promise<Launcher>;

export type { Launched, Launcher };

/**
 * What the kernel lends a switch's `page.ts` (D119): the three things a launcher needs, and
 * nothing else of the kernel, so that a page chunk imports no kernel module.
 */
export interface PageHost {
  /** The elements' own frame documents (the default's, or `variant`'s). */
  frameSource(kind: Policy, variant?: FrameVariant): Promise<FrameSource>;
  openFrame(url: string, options: { policy: Policy; extra?: readonly string[] }): Promise<Launcher>;
  openInlineFrame(
    html: string,
    options: { policy: Policy; extra?: readonly string[] },
  ): Promise<Launcher>;
}

export type { FrameSource, FrameVariant, Release };

/** What a switch's `page.ts` hands the kernel. */
export interface PageHooks {
  /** Replaces how this page's worker frames are opened: `inner` is the default's way. */
  launcher?(inner: FrameOpener): FrameOpener;
  /** Whether a site package's own renderers run (never asked of a foreign package). */
  renderer?(packageId: string): boolean;
}

/** What a switch's `build.ts` produced for a value. */
export interface SwitchBuild {
  /** What `index.json`'s `sandbox` holds for this switch. */
  record: Record<string, unknown>;
}

export interface Switch<S> {
  /** The key of `configure({ sandbox })`, the flag's name and the directory's. */
  readonly id: string;
  /** Throws a `TypeError` that says what is wrong with `value`. */
  validate(value: unknown): S;
  /** The page's side; absent when the default needs nothing from the page. */
  page?(settings: S, host: PageHost): Promise<PageHooks>;
}
