/**
 * The `share` feature (docs/plan.md D105, D117): a link carries a program in the page's
 * fragment, `#pg.<id>=…` (`#pg=…` where the playground has no `id`), and opens it as that
 * playground's code. A program from a link is
 * somebody else's: its provenance is `foreign` (D105). A read-only playground ignores it.
 *
 * Loads with a playground that has `share`.
 */
import { coreFeature } from "../model/core-port.ts";
import { decodeProgram, encodeProgram, type Program } from "../storage.ts";

/** What `feature("share")` gives, and the facade's `shareLink()` calls. */
export interface ShareApi {
  /** The page's address with this playground's code in its fragment. */
  shareLink(): Promise<string>;
}

declare module "../model/feature.ts" {
  interface FeatureApis {
    share: ShareApi;
  }
}

/** How a playground's part of the fragment starts: its `id`, written as an address writes it. */
const prefixOf = (id: string | undefined): string => `pg${id ? `.${encodeURIComponent(id)}` : ""}=`;

export const share = coreFeature({
  name: "share",
  install: (host, core): ShareApi => {
    const model = host.model;

    core.source({
      rank: 0,
      // A link has no say on what the store holds: `openKey` asks the store alone.
      async lookup(names, force) {
        const { share, id } = host.options();
        if (force || !share || typeof location === "undefined") return undefined;
        const prefix = prefixOf(id);
        const part = location.hash
          .slice(1)
          .split("&")
          .find((p) => p.startsWith(prefix));
        const program = part ? await decodeProgram(part.slice(prefix.length)) : undefined;
        if (!program || !names.has(program.language)) return undefined;
        const text = program.files[0]?.text;
        // By own key: an `input` on Object.prototype is no part of the link.
        const input = Object.hasOwn(program, "input") ? program.input : undefined;
        return text === undefined ? undefined : { text, provenance: "foreign", input };
      },
    });

    return {
      async shareLink() {
        const options = host.options();
        if (!options.share) throw new Error("shareLink() needs the share option");
        await model.ready.catch(() => {});
        const program: Program = {
          language: model.language?.id ?? options.language,
          files: [{ name: "main", text: model.code }],
          // JSON drops it when there is none.
          input: model.installed("input")?.carried(),
        };
        const url = new URL(location.href);
        const prefix = prefixOf(options.id);
        // Only this playground's part of the fragment: the page's own and the others' stay.
        const others = url.hash
          .slice(1)
          .split("&")
          .filter((p) => p !== "" && !p.startsWith(prefix));
        url.hash = [...others, `${prefix}${await encodeProgram(program)}`].join("&");
        return url.href;
      },
    };
  },
});
