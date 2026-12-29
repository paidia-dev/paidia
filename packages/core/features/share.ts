/**
 * The `share` feature (docs/plan.md D105, D117, D270): a link carries a program in the page's
 * fragment, `#pg.<id>=…` (`#pg=…` where the playground has no `id`), and opens it as that
 * playground's code: when the page is opened, and when its address changes later, as a link pressed on the page itself
 * does, which loads nothing anew. A later one leaves what the reader has here, and the state says so. A program from a link is
 * somebody else's: its provenance is `foreign` (D105). A link that cannot be opened is said, in the state and
 * on the console (D246). A read-only playground ignores it.
 *
 * Loads with a playground that has `share`.
 */
import { exampleParts } from "../examples.ts";
import { coreFeature, type StoredSource, type WorkState } from "../model/core-port.ts";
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
    /** What is said of the address: its program could not be opened, or waits for a reload. */
    let said: WorkState = {};
    const changed = core.says(() => said);
    const say = (next: WorkState) => {
      if (Object.keys(said).length + Object.keys(next).length === 0) return;
      said = next;
      changed();
    };

    /** What the page's address carries for this playground now. */
    const part = (): string | undefined => {
      const { share, id } = host.options();
      return share ? sharedPart(id) : undefined;
    };
    /** The part that was read last. */
    let read: string | undefined;
    /** The one that the reader has had here: whose program was open last, or that was there at the start. */
    let had = part();
    /** The address is being read, until it is the one that was read. */
    let reading = false;

    /** The program in `part`, or why there is none. */
    async function programOf(part: string, names: ReadonlySet<string>) {
      const program = await decodeProgram(part);
      if (!program) return "it is damaged, or holds more than 1 MB";
      const text = names.has(program.language) ? program.files[0]?.text : undefined;
      if (text === undefined) return "it holds a program of another language, or none";
      // By own key: an `input` on Object.prototype is no part of the link.
      const input = Object.hasOwn(program, "input") ? program.input : undefined;
      // The link chooses among the package's examples: it brings no part of one itself.
      const example = exampleOf(program);
      await exampleParts(model, example);
      return { text, provenance: "foreign", input, opened: { ...core.opened(), example } } as const;
    }

    const source: StoredSource = {
      rank: 0,
      // A link has no say on what the store holds: `openKey` asks the store alone.
      async lookup(names, force) {
        if (force || reading) return undefined;
        reading = true;
        try {
          // The last change of the address counts, also one that comes while a link is read.
          for (;;) {
            const now = part();
            read = now;
            if (now === undefined) return undefined;
            const found = await programOf(now, names);
            if (part() !== now) continue;
            if (typeof found !== "string") return found;
            const { id } = host.options();
            console.warn(
              `paidia: the link's program (#${sharePrefix(id)}…) was not opened: ${found}`,
            );
            say({ linkFailed: true });
            return undefined;
          }
        } finally {
          reading = false;
        }
      },
      taken() {
        had = read;
      },
      left: () => say({ linkWaits: true }),
    };
    core.source(source);

    // The browser goes to an address that differs in its fragment alone without loading the page.
    const moved = () => {
      const now = part();
      if (now === read) return;
      read = now;
      say({});
      if (now !== undefined && now !== had) void core.loadStored(false, false, source);
    };
    // Under Node.js there is neither a page nor its events.
    globalThis.addEventListener?.("hashchange", moved);
    host.onDispose(() => globalThis.removeEventListener?.("hashchange", moved));

    // The reader's own text or the site's is there now. What the store gives beside the link is no answer to it.
    host.document.onCode((change) => {
      if (change.by !== "foreign") say({});
    });
    host.onReset(() => {
      had = undefined;
      say({});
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
