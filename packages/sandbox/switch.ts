// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * What a security switch is (docs/plan.md D119, D134). A switch is a directory of this one, and
 * nothing outside it knows its rules: the kernel, the build tools and the command line loop over
 * three lists, the rules (`rules.ts`), the page sides (`index.ts`) and the Node sides
 * (`node.ts`). The files of a directory are the parts of the switch:
 *
 * - `validate.ts`: its `SwitchRules` (the key, the default, the checks, when its page side loads),
 *   synchronous and in the page's first script, so `configure()` throws at the call;
 * - `page.ts`: its `SwitchPage`, a chunk loaded through the loader's guard for the values
 *   `loads` names, at an engine's start or at the first use (`at`); a chunk that fails to load
 *   fails what asked for it;
 * - `build.ts` and, where the record has more to check than its shape, `verify.ts`: its
 *   `SwitchBuild` and `SwitchVerify`, Node only;
 * - `policy.ts` (the frame's policy rules, where the switch changes them) and `expected.json`
 *   (the escape table of a page with this switch lowered).
 *
 * Each object is frozen where it is written: the built page's chunks export them, and no script of
 * the page may change what `stricter` or `validate` is.
 *
 * The set is closed: a switch from outside this directory is not a seam, and adding or
 * widening one needs the author's approval and a table (`.claude/rules/sandbox.md`).
 */
import type { By } from "../kernel/admit.ts";
import type { FrameSource, FrameVariant, Release } from "../kernel/frames.ts";
import type { Launched, Launcher } from "../kernel/sandbox.ts";
import type { CanvasInput } from "../protocol/canvas.ts";
import type { Finding } from "../protocol/finding.ts";
import type { Manifest, Policy } from "../protocol/manifest.ts";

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
  /**
   * The text the playground holds now, and what the page's markup said when its element was parsed:
   * the texts, as a stranger can make another with the same short hash.
   */
  readonly text: string;
  readonly original: string;
  /** Who wrote each part of the composed document: the cells it builds on, then its own code. */
  readonly provenances: readonly ("site" | "reader" | "foreign")[];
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

/** What the page wants of the frame that shows a canvas: all of it, each time (D203). */
export interface CanvasShown {
  /** Its size, in its own units, and how many pixels of the screen each has. */
  readonly width: number;
  readonly height: number;
  readonly ratio: number;
  /** What it shows, in words, and how the reader leaves it. */
  readonly alt: string;
  readonly hint: string;
  /** What of the reader's the program reads. */
  readonly keys: boolean;
  readonly pointer: boolean;
  /** The colours around it: the scheme, the colour behind the output, and the ring of the focus. */
  readonly scheme: "light" | "dark";
  readonly ground?: string | undefined;
  readonly accent?: string | undefined;
  /** The room around it for that ring, in CSS pixels. */
  readonly ring: number;
  /** It stands still: nothing the reader does goes to the program. */
  readonly held: boolean;
  /**
   * The program is done with the canvas: `whole`, its worker answered the run, and its last picture comes
   * on the port `last` (`GivenCanvas`); `cut`, its worker ended with the run, and may have taken the picture.
   */
  readonly over?: "whole" | "cut" | undefined;
}

/** A canvas on its way from the frame that shows it to the worker of the run that asked for it. */
export interface GivenCanvas {
  readonly canvas: OffscreenCanvas;
  /**
   * Where the sandbox frame, which keeps it, says once what stays of the canvas: the worker's last picture,
   * an `ImageBitmap`, or `null` for none. The page passes it on, and so holds no pixel.
   */
  readonly last: MessagePort;
}

/** What that frame says. */
export type CanvasSaid =
  | ({ readonly type: "canvas" } & GivenCanvas)
  /** What the reader did on it since the last message: only while it had the focus. */
  | { readonly type: "input"; readonly events: CanvasInput[] }
  /** The reader pressed Escape. */
  | { readonly type: "leave" };

/** What shows a program's canvas (the canvas switch, D203). */
export interface CanvasFrame {
  /** The source of the module that the frame runs: `render({ port, …CanvasShown }, element)`. */
  source(): string;
  /** What the frame said on that port, checked; none for anything else. */
  read(said: unknown): CanvasSaid | undefined;
}

/** The renderers switch's answer to the package index (D109 row 12, D273). */
export interface RendererHook {
  /** Whether a site package's own renderers run (never asked of a foreign package). */
  allows(packageId: string): boolean;
  /** The frame for such a renderer that compiles WebAssembly. */
  wasmFrame(): FrameVariant;
}

/**
 * What a switch's `page.ts` hands the kernel. Each hook is a function, or an object whose own
 * members are functions: an answer with anything else for its switch's hook is a failed load.
 */
export interface PageHooks {
  /** Shows Markdown as text (the markup switch's page chunk). */
  markup?: MarkupText;
  /** Runs marked playgrounds when they come near. */
  autorun?: Autorun;
  /** Replaces how this page's worker frames are opened: `inner` is the default's way. */
  launcher?(inner: FrameOpener): FrameOpener;
  /** Which packages' own renderers run, and where (the renderers switch). */
  renderer?: RendererHook;
  /**
   * Opens a frame whose workers share memory, for a variant that needs threads (the threads
   * switch, D160); rejects, saying why, where none does. Never asked for foreign code.
   */
  isolated?: FrameOpener;
  /** Shows the canvas that a program of the site's own code draws on (never asked for foreign code). */
  canvas?: CanvasFrame;
}

/** A member of `PageHooks`: a place where the kernel asks a switch's page side. */
export type Hook = keyof PageHooks;

/**
 * What the kernel lends the page side that gives a hook. An engine's start lends the `PageHost` to
 * every switch it waits for; the kernel also asks whose renderers run when no engine starts, and
 * then lends nothing.
 */
export interface HookHosts {
  markup: undefined;
  autorun: PageHost;
  launcher: PageHost;
  renderer: PageHost | undefined;
  isolated: PageHost;
  canvas: undefined;
}

/** A switch's `validate.ts`: all of it but its page side, with no `import()`. */
export interface SwitchRules<S, H extends Hook = Hook> {
  /** The key of `configure({ sandbox })` and of `index.json`'s record, the flag's name and the directory's. */
  readonly id: string;
  /** The value of a page and of a build that set none (D109). */
  readonly default: S;
  /**
   * `value`, checked: a frozen value, its lists sorted and without repeats. Throws a
   * `TypeError` that says what is wrong with it; `what` names it there (the id, if left out).
   */
  validate(value: unknown, what?: string): S;
  /** Whether `next` is `current` or stricter: what a call may still set after the first engine. */
  stricter(next: S, current: S): boolean;
  /**
   * The value in one line, the same line for the same setting: the texts show it, and it compares
   * a page's value with a build's. The `network` list is in brackets; a word is as it is.
   */
  describe(value: S): string;
  /** What to do where the page and the build differ: the end of that error's text. */
  readonly remedy: string;
  /** Whether a page with this value needs the page side. */
  loads(value: S): boolean;
  /**
   * When it loads: `"engine"`, before each engine's start, which fails without it; or `"use"`,
   * when the kernel first asks for its hook.
   */
  readonly at: "engine" | "use";
  /** Which member of `PageHooks` its page side gives. Each member has one switch. */
  readonly hook: H;
}

/** A switch's `page.ts`. */
export interface SwitchPage<S, H extends Hook = Hook> {
  /** The hooks for `value`, one for which `loads` holds; an answer without the switch's `hook` is a failed load. */
  page(value: S, host: HookHosts[H]): PageHooks | Promise<PageHooks>;
}

/** A switch, as the kernel has it: its rules, and the import of its page side. */
export interface Switch<S, H extends Hook = Hook> {
  readonly rules: SwitchRules<S, H>;
  load(): Promise<SwitchPage<S, H>>;
}

/** Where a switch's `build.ts` finds the default's frame documents and writes its own. */
export interface FrameTarget {
  /** The directory the paths are in. */
  readonly out: string;
  /** The renderer's document, `render`, is there where a whole directory is built. */
  readonly frames: Readonly<Record<Policy, { path: string }>> & {
    readonly render?: { path: string };
  };
  /** What every frame's path starts with: `frame/` in a built directory, nothing in a copy of it. */
  readonly prefix: string;
}

/** A frame document a switch's `build.ts` wrote. */
export interface BuiltFrame {
  readonly path: string;
  /** The policy its header carries, without `frame-ancestors`. */
  readonly header: string;
  /** Further headers of its response; one of the rule's own names replaces the rule's value. */
  readonly headers?: Readonly<Record<string, string>>;
}

/** The frame documents a switch made for a directory's packages, and the key of `index.json` that lists them. */
export type PackageFrames =
  /** For the workers of variants that need threads (D160). */
  | { readonly listed: "isolatedFrames"; readonly frames: Readonly<Record<Policy, BuiltFrame>> }
  /** For renderers, by the policy they ask for (D273). */
  | { readonly listed: "rendererFrames"; readonly frames: { readonly wasm: BuiltFrame } };

/** What of a manifest says that its package needs a frame document of its own. */
export type NeedsFrames = Pick<Manifest, "id" | "workers" | "renderers">;

/** A switch's `build.ts`: what `paidia site` does with a value. Node only. */
export interface SwitchBuild<S> {
  /** The flag `--<id>`: the words it takes, or what a value is, and whether it may be repeated. */
  readonly flag: (
    | { readonly choices: readonly [string, ...string[]] }
    | { readonly value: string }
  ) & { readonly multiple?: true };
  /**
   * The value that the texts given to the flag say, for `validate` to check; without it, the texts
   * where it may be repeated, else the last. Throws an `Error` for a text the flag does not take.
   */
  parse?(texts: readonly string[]): unknown;
  /** What `index.json` records of the value, as JSON; `undefined` for the default. */
  record(value: S): unknown;
  /** Writes a frame document per worker policy for the value: its path, and the policy its header carries. */
  frames?(value: S, at: FrameTarget): Promise<Record<Policy, BuiltFrame>>;
  /**
   * Writes the frame documents that some of the directory's packages need at the value, the default too;
   * none when none does. `workersElsewhere`: another switch's value has worker frames of its own, which every
   * worker of the page runs in.
   */
  packageFrames?(
    value: S,
    packages: readonly NeedsFrames[],
    at: FrameTarget & { readonly workersElsewhere: boolean },
  ): Promise<PackageFrames | undefined>;
  /** What the author of a site with this value and this package should know, if anything. */
  note?(manifest: Pick<Manifest, "id" | "renderers">, value: S): string | undefined;
}

/** A switch's `verify.ts`: what `paidia verify` checks of a record beyond its shape. Node only. */
export interface SwitchVerify {
  /** What is wrong with `recorded`, the `sandbox` of an `index.json`; nothing when it is sound. */
  findings(recorded: Readonly<Record<string, unknown>>): Finding[];
}
