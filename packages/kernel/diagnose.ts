/**
 * A frame that never spoke, diagnosed (docs/plan.md D69): the page fetches the frame document
 * itself and names the cause. A chunk of its own, loaded when a frame fails.
 */
import { codeOf } from "../data/not-loaded.ts";
import { PlaygroundError } from "../protocol/error.ts";

/**
 * What the page finds when it fetches a frame document itself (docs/plan.md
 * D69): `frame-blocked` when the fetch fails, `frame-policy` when the page is isolated whole, `file-not-found` when the
 * server says that it is not there (another error of its own: `network`), `frame-headers` when the
 * response lacks the frame's own policy or forbids the page, `frame-silent`
 * when the headers are right and the frame still never spoke.
 */
export async function diagnoseSandbox(url: string): Promise<PlaygroundError> {
  const where = { url };
  let response: Response;
  try {
    response = await fetch(url, { cache: "no-store" });
  } catch (cause) {
    return new PlaygroundError(
      "frame-blocked",
      `the sandbox frame ${url} could not be fetched: a content blocker or the network refused it`,
      where,
      { cause },
    );
  }
  const csp = response.headers.get("content-security-policy") ?? "";
  const xfo = response.headers.get("x-frame-options");
  const ancestors = /(?:^|;)\s*frame-ancestors\s+([^;]*)/i.exec(csp)?.[1]?.trim();
  if (!response.ok)
    return new PlaygroundError(
      codeOf(response.status),
      `the sandbox frame ${url} answered HTTP ${response.status}`,
      where,
    );
  if (xfo !== null && /^(deny|sameorigin)$/i.test(xfo.trim()))
    return new PlaygroundError(
      "frame-headers",
      `the sandbox frame ${url} comes with X-Frame-Options: ${xfo}, which forbids framing it; expected none (its Content-Security-Policy frame-ancestors decides)`,
      where,
    );
  if (!/(?:^|;)\s*sandbox\b/i.test(csp) || ancestors === undefined)
    return new PlaygroundError(
      "frame-headers",
      `the sandbox frame ${url} comes without its own Content-Security-Policy (with sandbox and frame-ancestors); got ${csp === "" ? "none" : `"${csp}"`}`,
      where,
    );
  if (ancestors === "'none'")
    return new PlaygroundError(
      "frame-headers",
      `the sandbox frame ${url} comes with Content-Security-Policy frame-ancestors 'none', which forbids the page; expected 'self'`,
      where,
    );
  // By its value: `unsafe-none`, which some hosts must send, is as no header.
  const embedder = response.headers.get("cross-origin-embedder-policy") ?? "";
  if (
    globalThis.crossOriginIsolated &&
    !/^\s*(?:require-corp|credentialless)\s*(?:;|$)/.test(embedder)
  )
    // `frameSource` says it at more length; importing it from there would cost every page a chunk.
    return new PlaygroundError(
      "frame-policy",
      `the sandbox frame ${url} does not open on this page, which is cross-origin isolated: isolate only the pages that need threads (docs/hosts.md, "Threads")`,
      where,
    );
  return new PlaygroundError(
    "frame-silent",
    `the sandbox frame ${url} has the right headers and never spoke: a content blocker or the page's Cross-Origin-Embedder-Policy stopped it, or the embedder (an Electron webview, say) runs no script in a sandboxed frame`,
    where,
  );
}
