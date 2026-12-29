/**
 * The `share` feature (docs/plan.md D105, D117): a link carries a program in the page's
 * fragment, `#pg.<id>=…` (`#pg=…` where the playground has no `id`), and opens it as that
 * playground's code. A program from a link is
 * somebody else's: its provenance is `foreign` (D105). A link that cannot be opened is said, in the state and
 * on the console (D246). A read-only playground ignores it.
 *
 * Loads with a playground that has `share`.
 */
import { exampleParts } from "../examples.ts";
import { coreFeature } from "../model/core-port.ts";
import { sharedPart, sharePrefix } from "../share-address.ts";
import { decodeProgram, encodeProgram, exampleOf, type Program } from "../storage.ts";

/** What `feature("share")` gives. */
export interface ShareApi {
  /**
   * The page's address with this playground's code in its fragment. Rejects with a `RangeError` for a program over
   * 1 MB, which no link opens.
   */
  shareLink(): Promise<string>;
}

declare module "../model/feature.ts" {
  interface FeatureApis {
    share: ShareApi;
  }
}

export const share = coreFeature({
  name: "share",
  install: (host, core): ShareApi => {
    const model = host.model;
    /** The address has a part for this playground that gave no program. */
    let broken = false;
    const changed = core.says(() => (broken ? { linkFailed: true } : {}));
    const mended = () => {
      if (!broken) return;
      broken = false;
      changed();
    };
    // The reader's own text or the site's is there now. What the store gives beside the link is no answer to it.
    host.document.onCode((change) => {
      if (change.by !== "foreign") mended();
    });
    host.onReset(mended);

    core.source({
      rank: 0,
      // A link has no say on what the store holds: `openKey` asks the store alone.
      async lookup(names, force) {
        const { share, id } = host.options();
        if (force || !share) return undefined;
        const part = sharedPart(id);
        if (part === undefined) return undefined;
        const program = await decodeProgram(part);
        const text = program && names.has(program.language) ? program.files[0]?.text : undefined;
        if (!program || text === undefined) {
          const why = program
            ? "it holds a program of another language, or none"
            : "it is damaged, or holds more than 1 MB";
          console.warn(`paidia: the link's program (#${sharePrefix(id)}…) was not opened: ${why}`);
          broken = true;
          changed();
          return undefined;
        }
        // By own key: an `input` on Object.prototype is no part of the link.
        const input = Object.hasOwn(program, "input") ? program.input : undefined;
        // The link chooses among the package's examples: it brings no part of one itself.
        const example = exampleOf(program);
        await exampleParts(model, example);
        return { text, provenance: "foreign", input, opened: { ...core.opened(), example } };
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
          example: core.opened().example,
        };
        const url = new URL(location.href);
        const prefix = sharePrefix(options.id);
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
