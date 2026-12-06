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
 *   the autorun switch's is loaded instead by the first playground that carries its mark;
 * - `build.ts`, `verify.ts`: Node only, what `paidia site` writes for a value and what
 *   `paidia verify` checks of the record;
 * - `policy.ts` (the frame's policy rules, where the switch changes them) and `expected.json`
 *   (the escape table of a page with this switch lowered).
 *
 * The set is closed: a switch from outside this directory is not a seam, and adding or
 * widening one needs the author's approval and a table (`.claude/rules/sandbox.md`).
 */
import type { By } from "../kernel/admit.ts";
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
  /**
   * A fresh `by` that the kernel admits as an autorun (D123): for the page's own text and
   * nothing else, while `sandbox.autorun` is `"marked"`. Only the autorun switch's `page.ts`
   * asks for one.
   */
  autorunBy(): By;
}

export type { FrameSource, FrameVariant, Release };

/** What the page knows of a marked playground when an autorun is weighed (D123). */
export interface AutorunFacts {
  /** The hash of the text the playground holds now, and of the page's markup when its element was parsed. */
  readonly hash: string;
  readonly originalHash: string;
  /** Who wrote each part of the composed document: the cells it builds on, then its own code. */
  readonly provenances: readonly string[];
  /** Whether a worker of the package would run on a remote. */
  readonly remote: boolean;
}

/** A marked playground that waits for its turn (D123). */
export interface AutorunEntry {
  /** The element whose box says when the playground is near the viewport. */
  readonly near: Element;
  facts(): AutorunFacts;
  /** Runs the playground with `by`, the kernel's admission for an autorun; settles when the run ends. */
  start(by: By): Promise<unknown>;
}

/** The autorun switch's answer to the `autorun` feature (D123). */
export interface Autorun {
  /** Whether the rules allow this playground to autorun now, for the facts as they are. */
  permits(facts: AutorunFacts): boolean;
  /** Starts `entry` once, when the rules allow it and it is its turn; returns what withdraws it. */
  enlist(entry: AutorunEntry): () => void;
}

/** A server's Markdown shown as text (the markup switch's `"text"`, D122): the words, their nodes and their HTML. */
export type MarkupText = (parts: readonly { readonly value: string }[]) => {
  text: string;
  nodes: DocumentFragment;
  html: string;
};

/** What a switch's `page.ts` hands the kernel. */
export interface PageHooks {
  /** Shows Markdown as text (the markup switch's page chunk). */
  markup?: MarkupText;
  /** Runs marked playgrounds when they come near. */
  autorun?: Autorun;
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
