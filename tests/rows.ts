/** The files of the elements that a page requests, by the rows of `modules.ts` and not by name. */
import { readdirSync } from "node:fs";
import { join, posix } from "node:path";
import { CHUNKS } from "../packages/element/chunks.ts";
import { MODULES, type ModuleName } from "../packages/element/modules.ts";
import { fileOf } from "../packages/element/sizes.ts";

/**
 * The request path of each row's own file in the built directory `site`. It throws for a row
 * with no file there: "the page did not fetch it" would hold for any page.
 */
export const requestsOf = (site: string, ...rows: ModuleName[]): string[] => {
  const element = join(site, "element");
  const built = [
    ...readdirSync(element),
    ...readdirSync(join(element, CHUNKS)).map((name) => CHUNKS + name),
  ];
  return rows.map((row) => {
    const file = fileOf(MODULES[row], built);
    if (file === undefined) throw new Error(`${site} has no file for the row ${row}`);
    return posix.join("/element", file);
  });
};
