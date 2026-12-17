// A third party's feature: it adds a line to the document of the playgrounds that ask for it, and
// asks the language server how long that document is, with a row of `METHOD` (docs/plan.md D137);
// it says the answer in an event of its own, which the element dispatches, and holds a state of its
// own, which is the element's `:state()`. It is loaded by
// `configure({ features })` in `client.ts`, only for a playground whose `when` says yes.
import { type Feature, METHOD } from "@paidia/core";
import { schema } from "@paidia/core/items";

// The feature's event, declared as a site declares it: `emit` and the element's listeners take it.
declare module "@paidia/core" {
  interface PlaygroundEvents {
    "acme.counted": { contents: string };
  }
}

/** What `feature("acme.mark")` gives. */
export interface MarkApi {
  /** The language server's hover at the start of the document: echo says its length. */
  count(): Promise<string>;
}

export const feature: Feature<MarkApi> = {
  name: "acme.mark",
  install(host) {
    host.state("acme--marked", () => true);
    host.document.contribute(() => ({
      before: [{ name: "acme mark", code: "# acme mark", provenance: "page" }],
    }));
    return {
      async count() {
        const answer = await host.engine.call(METHOD.hover, {
          position: { line: 0, character: 0 },
        });
        const read = answer.validate(schema.object({ contents: schema.string() }));
        if (!read.ok) throw new TypeError("echo's hover has no contents");
        host.emit("acme.counted", { contents: read.value.contents });
        return read.value.contents;
      },
    };
  },
};
