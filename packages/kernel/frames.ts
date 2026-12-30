/**
 * Which frame document a page opens, and how (docs/plan.md D68, D88). The documents are the
 * elements' own release: the frame documents of the page's default base (`release`, the index
 * of `configure({ base })`, the first of `sources`, or the built directory beside the
 * elements), or the copies `configure({ frames })` names, or the text the loader pins. Never a
 * package's index: a directory a `base` attribute or a listed source names gives packages,
 * not the frame their code runs in.
 *
 * Two forms, both `<iframe sandbox="allow-scripts">`: the served document, and an inline
 * `srcdoc` made from text the page fetched with its hash. `configure({ frames })` chooses:
 *
 * - `"auto"` (the default): the served document when the release is on the page's own
 *   origin, else the inline frame. A document on another origin is never opened by URL: the
 *   page cannot check it (a fetch and the navigation are two requests a server may answer
 *   differently), and a CDN serves no document that runs in a frame;
 * - `"inline"`: always the inline frame;
 * - a URL: the document `<url><policy>/<hash>.html`, a copy of the built directory's
 *   `frame/` that the site serves (`paidia frames`) or a frame host serves as `text/html`.
 *
 * With `sandbox.network` the documents are the build's for that list (`index.sandbox.frames`;
 * an inline frame's text is the default's with the list, `withNetwork`): the switch's page
 * side (`sandbox/network/page.ts`) asks for them through a `FrameVariant`. Either way the
 * release's recorded sandbox must equal the page's (`checkIndexSandbox`).
 *
 * A variant that needs threads runs in documents of its own (`index.isolatedFrames`, D160), which
 * the threads switch's page side (`sandbox/threads/page.ts`) asks for the same way: served only,
 * since an inline frame has no header to isolate it.
 *
 * A package's renderer that compiles WebAssembly draws in a document of its own too
 * (`index.rendererFrames`, D273), which the renderers switch's page side
 * (`sandbox/renderers/page.ts`) gives. Where that switch is off, nothing asks for it.
 *
 * On a page that its site isolates whole, those are the only frames opened (D109 row 25): an inline
 * frame inherits the page's isolation, and a served one has it where a host adds the site's headers, so
 * Firefox and WebKit would give every program in it shared memory.
 *
 * The inline form needs `configure({ frameDocument })`, the source of its text
 * (`embed.js` and `defineFrom` set it, each checking the text against a hash).
 */
import type { DirectoryIndex } from "../protocol/directory.ts";
import { PlaygroundError } from "../protocol/error.ts";
import { own } from "../protocol/freeze.ts";
import { type AnyRules, RULES, type SwitchValues, switchValue } from "../sandbox/rules.ts";
import { type FrameKind, frameSettings, sandboxSettings } from "./config.ts";

/** A frame document: where it is served, or its text. */
export type FrameSource = { url: string } | { srcdoc: string };

/** The elements' own frame documents: the index of the page's default base, and its URL. */
export interface Release {
  /** What it lists of frames, and the sandbox its build recorded (D105). */
  index: Pick<DirectoryIndex, "frames" | "isolatedFrames" | "rendererFrames" | "sandbox">;
  /** The URL of that `index.json`. */
  root: URL;
}

/** The page's origin, when it has one (none on a server). */
const pageOrigin = () => globalThis.location?.origin;

/**
 * What to tell a site whose directory was built for other values than its page's (D105); nothing
 * when they are the same. `recorded` is the `sandbox` of its `index.json`: a switch it leaves out
 * was built at its default.
 */
export function mismatchOf(
  recorded: object | undefined,
  page: SwitchValues,
  rules: AnyRules = RULES,
): string | undefined {
  const built = own((recorded ?? {}) as Readonly<Record<string, unknown>>);
  // A list is shown in its brackets, a word in quotes.
  const quoted = (line: string) => (line.startsWith("[") ? line : `"${line}"`);
  for (const s of rules) {
    const theirs = s.describe(built[s.id] ?? s.default);
    const ours = s.describe(switchValue(page, s));
    if (theirs !== ours)
      return `the directory was built with ${s.id} ${quoted(theirs)} and the page's configure({ sandbox }) says ${quoted(ours)}: ${s.remedy}`;
  }
  return undefined;
}

/**
 * Refuses an index whose build recorded another sandbox than the page's `configure` (D105):
 * the build and the page must be given the same values. The page never adopts the record
 * (a page merges indexes from third parties). An index with no record is the default's.
 */
export function checkIndexSandbox(index: Release["index"], served: boolean): void {
  if (index.sandbox === undefined && !served) return;
  const problem = mismatchOf(index.sandbox, sandboxSettings());
  if (problem !== undefined) throw new PlaygroundError("sandbox-mismatch", problem);
}

/**
 * The documents a switch made for its value, beside the default's (D119): the directory they
 * are in under `frame/`, where the index lists them, and how an inline frame's pinned
 * default document becomes one.
 */
export interface FrameVariant {
  readonly directory: string;
  /** Set for a document that draws renderers' output, not one of workers: the directory of it in `directory`. */
  readonly renders?: "wasm";
  /** Where the index lists the variant's document: of a worker policy, or its one that draws. */
  listed(index: Release["index"], kind: Exclude<FrameKind, "render">): string | undefined;
  /** The documents are made to share memory: they open on a page isolated whole too. */
  readonly isolated?: true;
  /** What the missing document asks the site to build. */
  readonly missing: string;
  /** The inline frame's text for the variant, from the default document's. */
  text(html: string, kind: Exclude<FrameKind, "render">): string;
}

/** A frame document's path in a built directory: `frame/<kind>/<name>.html`, or under `frame/<directory>/`. */
const framePath = (directory?: string): RegExp =>
  new RegExp(
    `^frame/${directory === undefined ? "" : `${directory}/`}(wasm|eval|plain|render)/[A-Za-z0-9_-]+\\.html$`,
  );

/**
 * The source for `kind` from the elements' release: the default's document, or with a
 * `variant` (a switch's, for a worker policy or for `render`) the one the build made for the page's value.
 * Every frame the kernel opens asks here first.
 */
export async function frameSource(
  kind: FrameKind,
  release: Release,
  variant?: FrameVariant,
): Promise<FrameSource> {
  const { index, root } = release;
  const { frames, frameDocument } = frameSettings();
  // Workers' variant never changes the frame that draws, nor the other way round.
  const made = (kind === "render") === (variant?.renders !== undefined) ? variant : undefined;
  if (globalThis.crossOriginIsolated && made?.isolated !== true)
    throw new PlaygroundError(
      "frame-policy",
      'this page is cross-origin isolated (Cross-Origin-Opener-Policy and Cross-Origin-Embedder-Policy), and only a variant that needs threads runs on such a page. Isolate only the pages that need threads (docs/hosts.md, "Threads")',
    );
  const path = (): string => {
    const own = made ? made.listed(index, kind as "wasm") : index.frames[kind];
    if (own === undefined)
      throw new PlaygroundError(
        "sandbox-mismatch",
        `the directory has no frame for ${made?.missing}`,
      );
    const last = made?.renders ?? kind;
    if (framePath(made?.directory).exec(own)?.[1] !== last)
      throw new PlaygroundError(
        "package-invalid",
        `${root.href} names ${JSON.stringify(own)} as the ${kind} frame document: a frame document is frame/${made ? `${made.directory}/` : ""}${last}/<hash>.html of the built directory`,
        { url: root.href },
      );
    return own;
  };
  if (frames !== "auto" && frames !== "inline") {
    checkIndexSandbox(index, true);
    const where = new URL(frames, globalThis.location?.href);
    return { url: new URL(path().replace(/^frame\//, ""), where).href };
  }
  const served = frames === "auto" && root.origin === pageOrigin();
  checkIndexSandbox(index, served);
  if (served) return { url: new URL(path(), root).href };
  if (frameDocument === undefined)
    throw frames === "inline"
      ? new Error(
          'configure({ frames: "inline" }) needs a frameDocument: load the elements through embed.js or defineFrom()',
        )
      : new PlaygroundError(
          "frame-policy",
          `the frame documents of ${root.href} are on another origin than the page, and a page opens a served frame only from its own: serve the built directory from this origin, copy the documents (\`paidia frames <dir>\`) and call configure({ frames: "<their URL>" }), or load the elements through embed.js or defineFrom(), which pin an inline copy`,
          { url: root.href },
        );
  // The pinned default document, its policy line made for the variant.
  const text = await frameDocument(kind);
  return { srcdoc: made ? made.text(text, kind as "wasm") : text };
}
