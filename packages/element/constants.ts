/**
 * The constants that a build of the framework writes into its code (docs/plan.md D135): which of
 * the npm package's two trees it makes, and the package's version. The sources have neither, as
 * the tests run them: each use asks with `typeof` first.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

const manifest = JSON.parse(
  readFileSync(join(import.meta.dirname, "..", "..", "package.json"), "utf8"),
) as { paidia: { version: string } };

/** For `cdn/`, and any built directory, whose files a page loads as they are; or for `dist/`. */
export const constantsOf = (tree: "cdn" | "dist"): Record<string, string> => ({
  // The default base is the directory above a file of `cdn/element/` or `cdn/chunks/`, else `/paidia/`.
  __PAIDIA_BUILT__: String(tree === "cdn"),
  // What a second copy on a page says of the first (`kernel/reader.ts`).
  __PAIDIA_VERSION__: JSON.stringify(manifest.paidia.version),
});
