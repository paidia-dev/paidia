/**
 * The way to the page's one HTML sink (`html.ts`): a chunk loaded when a server's Markdown is first
 * shown or an inline frame needs its document (docs/plan.md D111, D134).
 */
import type * as html from "./html.ts";

/**
 * For the kernel alone: `html.ts` also gives an inline frame its document. Frozen: no other module
 * can put another sink in its place.
 */
export const sink = Object.freeze({ load: () => import("./html.ts") });

/** For code outside the kernel: what makes safe nodes of markup, a link of a text and a URL, and what writes nodes as HTML. */
export async function htmlSink(): Promise<Pick<typeof html, "toNodes" | "linkTo" | "htmlOf">> {
  const { toNodes, linkTo, htmlOf } = await sink.load();
  return { toNodes, linkTo, htmlOf };
}
