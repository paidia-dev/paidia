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
 * an inline frame's text is the default's with the list, `withNetwork`), and the release's
 * recorded sandbox must equal the page's (`checkIndexSandbox`).
 *
 * The inline form needs `configure({ frameDocument })`, the source of its text
 * (`embed.js` and `defineFrom` set it, each checking the text against a hash).
 */
import { PlaygroundError } from "../protocol/error.ts";
import { renderersKey } from "../protocol/directory.ts";
import { withNetwork } from "../frame/policy.ts";
import { type FrameKind, frameSettings, sandboxSettings } from "./config.ts";

/** A frame document: where it is served, or its text. */
export type FrameSource = { url: string } | { srcdoc: string };

/** What an `index.json` lists of frames, and the sandbox its build recorded (D105). */
export interface FrameIndex {
  frames: Record<FrameKind, string>;
  sandbox?:
    | {
        network?: readonly string[] | undefined;
        renderers?: "package" | readonly string[] | undefined;
        /** The worker frames made for `network`, in the directory `frame/network/`. */
        frames?: Partial<Record<"wasm" | "eval" | "plain", string>> | undefined;
      }
    | undefined;
}

/** The elements' own frame documents: the index of the page's default base, and its URL. */
export interface Release {
  index: FrameIndex;
  /** The URL of that `index.json`. */
  root: URL;
}

/** The page's origin, when it has one (none on a server). */
const pageOrigin = () => globalThis.location?.origin;

/**
 * Refuses an index whose build recorded another sandbox than the page's `configure` (D105):
 * the build and the page must be given the same values. The page never adopts the record
 * (a page merges indexes from third parties). An index with no record is the default's.
 */
export function checkIndexSandbox(index: FrameIndex, served: boolean): void {
  const page = sandboxSettings();
  const recorded = index.sandbox;
  if (recorded === undefined && !served) return;
  const network = [...(recorded?.network ?? [])].sort().join(" ");
  const renderers = renderersKey(recorded?.renderers);
  if (network !== page.network.join(" "))
    throw new PlaygroundError(
      "sandbox-mismatch",
      `the directory was built with network [${network}] and the page's configure({ sandbox }) says [${page.network.join(" ")}]: give \`paidia site\` (\`--network\`) and configure the same list`,
    );
  if (renderers !== renderersKey(page.renderers))
    throw new PlaygroundError(
      "sandbox-mismatch",
      `the directory was built with renderers "${renderers}" and the page's configure({ sandbox }) says "${renderersKey(page.renderers)}": give \`paidia site --renderers\` and configure the same value`,
    );
}

/** A frame document's path in a built directory: `frame/<kind>/<name>.html`, or under `frame/network/`. */
const FRAME_PATH = /^frame\/(network\/)?(wasm|eval|plain|render)\/[A-Za-z0-9_-]+\.html$/;

/**
 * The source for `kind` from the elements' release. The engine's `network` (the page's list,
 * or none for foreign code, which runs at the default) picks the document: the default's, or
 * the one the build made for the list.
 */
export async function frameSource(
  kind: FrameKind,
  release: Release,
  network: readonly string[] = sandboxSettings().network,
): Promise<FrameSource> {
  const { index, root } = release;
  const { frames, frameDocument } = frameSettings();
  const listed = kind !== "render" && network.length > 0;
  const path = (): string => {
    const own = listed ? index.sandbox?.frames?.[kind] : index.frames[kind];
    if (own === undefined)
      throw new PlaygroundError(
        "sandbox-mismatch",
        `the directory has no frame for network [${network.join(" ")}]: build it with \`paidia site --network\``,
      );
    const match = FRAME_PATH.exec(own);
    if (match?.[2] !== kind || (match[1] !== undefined) !== listed)
      throw new PlaygroundError(
        "package-invalid",
        `${root.href} names ${JSON.stringify(own)} as the ${kind} frame document: a frame document is frame/${listed ? "network/" : ""}${kind}/<hash>.html of the built directory`,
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
          "frame-blocked",
          `the frame documents of ${root.href} are on another origin than the page, and a page opens a served frame only from its own: serve the built directory from this origin, copy the documents (\`paidia frames <dir>\`) and call configure({ frames: "<their URL>" }), or load the elements through embed.js or defineFrom(), which pin an inline copy`,
          { url: root.href },
        );
  // The pinned default document, its policy line made for the list.
  const text = await frameDocument(kind);
  return { srcdoc: listed ? withNetwork(text, kind, network) : text };
}
