/** The files of the elements that a page requests, by the rows of `modules.ts` and not by name. */
import { readdirSync } from "node:fs";
import { MODULES, type ModuleName } from "../packages/element/modules.ts";
import { fileOf } from "../packages/element/sizes.ts";

/**
 * The request path of each row's own file in the built directory `element`. It throws for a row
 * with no file there: "the page did not fetch it" would hold for any page.
 */
export const requestsOf = (element: string, ...rows: ModuleName[]): string[] => {
  const built = readdirSync(element);
  return rows.map((row) => {
    const file = fileOf(MODULES[row], built);
    if (file === undefined) throw new Error(`${element} has no file for the row ${row}`);
    return `/element/${file}`;
  });
};
