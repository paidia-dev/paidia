// A third party's feature: it adds a line to the document of the playgrounds that ask for it. It
// is loaded by `configure({ features })` in `client.ts`, only for a playground whose `when` says yes.
import type { Feature } from "paidia/core";

export const feature: Feature = {
  name: "acme.mark",
  install(host) {
    host.document.contribute(() => ({
      before: [{ name: "acme mark", code: "# acme mark", provenance: "page" }],
    }));
    return {};
  },
};
