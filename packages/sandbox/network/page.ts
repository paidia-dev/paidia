// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The network switch on the page (docs/plan.md D105, D119): this page's worker frames are
 * the documents the build made for its list (`frame/network/<policy>/`, or the pinned
 * default's with the list for an inline frame), and each must report the policy with
 * `connect-src <list>`. Foreign code never gets this: it runs at the default (D115). A page
 * with no list never loads this file.
 */
import type { FrameVariant, PageHooks, PageHost } from "../switch.ts";
import { connectSrc, withNetwork } from "./policy.ts";

/** The documents the build made for `network`. */
export const frameVariant = (network: readonly string[]): FrameVariant => ({
  directory: "network",
  listed: (index, kind) => index.sandbox?.frames?.[kind],
  missing: `network [${network.join(" ")}]: build it with \`paidia site --network\``,
  text: (html) => withNetwork(html, network),
});

export async function page(network: readonly string[], host: PageHost): Promise<PageHooks> {
  const extra = connectSrc(network);
  const variant = frameVariant(network);
  return {
    launcher: () => async (policy) => {
      const source = await host.frameSource(policy, variant);
      // The source's own key: a `url` on `Object.prototype` must not turn the pinned text into a URL.
      return Object.hasOwn(source, "url")
        ? host.openFrame((source as { url: string }).url, { policy, extra })
        : host.openInlineFrame((source as { srcdoc: string }).srcdoc, { policy, extra });
    },
  };
}
