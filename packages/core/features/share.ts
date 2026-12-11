/**
 * The `share` feature (docs/plan.md D105, D117): a link carries a program in the page's
 * fragment, `#pg.<share>=…`, and opens it as that playground's code. A program from a link is
 * somebody else's: its provenance is `foreign` (D105). A read-only playground ignores it.
 *
 * Loads with a playground that names a `share`.
 */
import { builtin } from "../model/internals.ts";
import { decodeProgram, encodeProgram, type Program } from "../storage.ts";

/** What `loadFeature("share")` gives, and the facade's `shareLink()` calls. */
export interface ShareApi {
  /** The page's address with this playground's code in its fragment. */
  shareLink(): Promise<string>;
}

declare module "../model/feature.ts" {
  interface FeatureApis {
    share: ShareApi;
  }
}

export const share = /* @__PURE__ */ builtin<ShareApi>("share", (host) => {
  const core = host.core;
  const model = host.model;
  const options = core.options;

  core.source({
    rank: 0,
    // A link has no say on what the store holds: `openKey` asks the store alone.
    async lookup(names, force) {
      const name = options.share;
      if (force || !name || typeof location === "undefined") return undefined;
      const prefix = `pg.${name}=`;
      const part = location.hash
        .slice(1)
        .split("&")
        .find((p) => p.startsWith(prefix));
      const program = part ? await decodeProgram(part.slice(prefix.length)) : undefined;
      const text = program && names.has(program.language) ? program.files[0]?.text : undefined;
      return text === undefined
        ? undefined
        : { text, provenance: "foreign", input: program?.input };
    },
  });

  return {
    async shareLink() {
      const name = options.share;
      if (!name) throw new Error("shareLink() needs the share option: a name for the link");
      await core.ready.catch(() => {});
      const program: Program = {
        language: core.connection()?.package.manifest.id ?? options.language,
        files: [{ name: "main", text: model.code }],
        // JSON drops it when there is none.
        input: model.installed("input")?.carried(),
      };
      const url = new URL(location.href);
      const prefix = `pg.${name}=`;
      // Only this playground's part of the fragment: the page's own and the others' stay.
      const others = url.hash
        .slice(1)
        .split("&")
        .filter((p) => p !== "" && !p.startsWith(prefix));
      url.hash = [...others, `${prefix}${await encodeProgram(program)}`].join("&");
      return url.href;
    },
  };
});
