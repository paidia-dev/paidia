/**
 * What an output holds that a reader can save (docs/plan.md D194), as files: a file the program
 * handed over, an image, a sound, a table as CSV. One is saved as it is; several go in one ZIP, for a browser
 * asks the reader before it saves a second file by itself.
 */
import { bytesOf } from "../../data/base64.ts";
import { tableCsv } from "../../data/csv.ts";
import { fileName } from "../../data/file-name.ts";
import { applyItems } from "../../protocol/items.ts";
import type { Item, KindData } from "../../protocol/outputs.ts";
import type { SavedFile } from "../save.ts";
import { zip } from "../zip.ts";

type Table = KindData<"application/vnd.playground.table+json">;
type Base64 = { base64: string };

const FILE = "application/vnd.playground.file+json";

/** By kind, what a file of it is named and holds. A graph has a button of its own (D14). */
const SAVED: Readonly<Record<string, { ending: string; data(data: unknown): SavedFile["data"] }>> =
  {
    "image/svg+xml": { ending: "svg", data: String },
    "image/png": { ending: "png", data: (data) => bytesOf((data as Base64).base64) },
    "image/jpeg": { ending: "jpg", data: (data) => bytesOf((data as Base64).base64) },
    "image/webp": { ending: "webp", data: (data) => bytesOf((data as Base64).base64) },
    "application/vnd.playground.table+json": {
      ending: "csv",
      data: (data) => tableCsv(data as Table),
    },
    "audio/wav": { ending: "wav", data: (data) => bytesOf((data as Base64).base64) },
    [FILE]: { ending: "", data: (data) => bytesOf((data as Base64).base64) },
  };

/** Whether an item can be saved. */
export const saves = (item: Item): boolean => Object.hasOwn(SAVED, item.kind);

/** `name`, or the first of `name-2`, `name-3` … that no other has, in a file system that tells no case apart. */
function unused(name: string, taken: Set<string>): string {
  const dot = name.lastIndexOf(".");
  const [stem, ending] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
  let one = name;
  for (let n = 2; taken.has(one.toLowerCase()); n++) one = `${stem}-${n}${ending}`;
  taken.add(one.toLowerCase());
  return one;
}

/** What to save of `outputs`, and its name: `stem` with what it is, or the program's own name for its file. */
export function savedItems(outputs: readonly (readonly Item[])[], stem: string): SavedFile {
  const taken = new Set<string>();
  const files = outputs.flatMap((items) =>
    applyItems([], items)
      .filter(saves)
      .map((item): SavedFile => {
        const row = SAVED[item.kind] as (typeof SAVED)[string];
        const name =
          item.kind === FILE
            ? fileName((item.data as { name: string }).name)
            : `${stem}.${row.ending}`;
        return { name: unused(name, taken), data: row.data(item.data) };
      }),
  );
  const [only, ...more] = files;
  return only && more.length === 0 ? only : { name: `${stem}.zip`, data: zip(files) };
}
