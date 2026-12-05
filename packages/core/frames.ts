/**
 * Which way a frame document is opened (docs/plan.md D88). Two forms, both
 * `<iframe sandbox="allow-scripts">`: the served document, and an inline `srcdoc`
 * made from text the page fetched. `configure({ frames })` chooses:
 *
 * - `"auto"` (the default): the served document when its URL is on the page's own
 *   origin, else the inline frame (a CDN serves no document that runs in a frame:
 *   `.html` as `text/plain`, or with a policy that forbids scripts);
 * - `"inline"`: always the inline frame;
 * - a URL: the document `<url><policy>/<hash>.html`, a copy of the built directory's
 *   `frame/` that the site serves (`paidia frames`) or a frame host serves as `text/html`.
 *
 * With `sandbox.network` the documents are the build's for that list (`index.sandbox.frames`;
 * an inline frame's text is the default's with the list, `withNetwork`), and a frame's recorded
 * sandbox must equal the page's (`checkIndexSandbox`).
 *
 * The inline form needs `configure({ frameDocument })`, the source of its text
 * (`embed.js` and `defineFrom` set it, each checking the text against a hash);
 * without one, `"auto"` serves the document by URL as it always did.
 */
import { PlaygroundError } from "../protocol/error.ts";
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
        renderers?: "built-in" | undefined;
        /** The worker frames made for `network`, in the directory `frame/network/`. */
        frames?: Partial<Record<"wasm" | "eval" | "plain", string>> | undefined;
      }
    | undefined;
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
  const renderers = recorded?.renderers ?? "default";
  if (network !== page.network.join(" "))
    throw new PlaygroundError(
      "sandbox-mismatch",
      `the directory was built with network [${network}] and the page's configure({ sandbox }) says [${page.network.join(" ")}]: give \`paidia site\` (\`--network\`) and configure the same list`,
    );
  if (renderers !== page.renderers)
    throw new PlaygroundError(
      "sandbox-mismatch",
      `the directory was built with renderers "${renderers}" and the page's configure({ sandbox }) says "${page.renderers}": give \`paidia site --renderers\` and configure the same value`,
    );
}

/**
 * The source for `kind`, from the directory whose `index.json` is at `root`'s `index.json`. The
 * engine's `network` (the page's list, or none for foreign code, which runs at the default)
 * picks the document: the default's, or the one the build made for the list.
 */
export async function frameSource(
  kind: FrameKind,
  index: FrameIndex,
  root: URL,
  network: readonly string[] = sandboxSettings().network,
): Promise<FrameSource> {
  const { frames, frameDocument } = frameSettings();
  const listed = kind !== "render" && network.length > 0;
  const path = (): string => {
    if (!listed) return index.frames[kind];
    const own = index.sandbox?.frames?.[kind];
    if (own === undefined)
      throw new PlaygroundError(
        "sandbox-mismatch",
        `the directory has no frame for network [${network.join(" ")}]: build it with \`paidia site --network\``,
      );
    return own;
  };
  if (frames !== "auto" && frames !== "inline") {
    checkIndexSandbox(index, true);
    const where = new URL(frames, globalThis.location?.href);
    return { url: new URL(path().replace(/^frame\//, ""), where).href };
  }
  const served =
    frames === "auto" &&
    (frameDocument === undefined || new URL(index.frames[kind], root).origin === pageOrigin());
  checkIndexSandbox(index, served);
  if (served) return { url: new URL(path(), root).href };
  if (frameDocument === undefined)
    throw new Error(
      'configure({ frames: "inline" }) needs a frameDocument: load the elements through embed.js or defineFrom()',
    );
  // The pinned default document, its policy line made for the list.
  const text = await frameDocument(kind);
  return { srcdoc: listed ? withNetwork(text, kind, network) : text };
}
