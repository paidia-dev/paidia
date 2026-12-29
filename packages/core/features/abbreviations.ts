/**
 * The `abbreviations` feature (docs/plan.md D260): the reader types a symbol that their keyboard has not by
 * a name, from the table that the package's manifest names (`editor.abbreviations`). The table is fetched
 * with the editor, from the package's directory, and checked against the manifest's hash (D51) and the
 * file's schema; what does with it is the part (`abbreviations.editor.ts`). An editor that is no CodeMirror
 * goes without.
 */
import { packageFile } from "../../kernel/index.ts";
import {
  abbreviationsFile,
  formatIssues,
  PlaygroundError,
  validate,
} from "../../protocol/index.ts";
import { coreFeature } from "../model/core-port.ts";
import type { FeatureHost } from "../model/feature.ts";

/** Nothing to call: the feature is a part of the editor. */
export type AbbreviationsApi = Record<never, never>;

declare module "../model/feature.ts" {
  interface FeatureApis {
    abbreviations: AbbreviationsApi;
  }
}

const PART = {
  load: () => import("./abbreviations.editor.ts").then((m) => m.abbreviationsPart),
};

export const abbreviations = coreFeature({
  name: "abbreviations",
  install: (host: FeatureHost): AbbreviationsApi => {
    /** The table, and what begins a name. */
    const read = async () => {
      await host.model.ready;
      const { language, packages } = host.model;
      if (!language) throw new PlaygroundError("cancelled", "the playground was disposed");
      const entry = await packages.language(language.id);
      const { path = "", hash, leader } = entry.manifest.editor?.abbreviations ?? {};
      const text = new TextDecoder().decode(await packageFile(entry, { path, hash }));
      const table = validate(abbreviationsFile, JSON.parse(text));
      if (!table.ok)
        throw new PlaygroundError("package-invalid", `${path}: ${formatIssues(table.issues)}`);
      return [table.value, leader] as const;
    };
    host.editor.part({
      codemirror: {
        load: () => Promise.all([PART.load(), read()]).then(([part, table]) => part(...table)),
      },
    });
    return {};
  },
});
