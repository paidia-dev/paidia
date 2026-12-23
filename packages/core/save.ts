/**
 * The one way a file leaves the page (docs/plan.md D91, D194): on the reader's press, as a download.
 * What a program made is foreign, its name and its bytes, so the browser is told nothing of it but
 * that it is bytes: a `blob:` URL has the page's own origin, and a type that a browser opens (HTML,
 * SVG, a PDF with a script) would run there wherever a browser offers to view a download first.
 */
import { fileName } from "../data/file-name.ts";
import { isReaderPress } from "../kernel/index.ts";

/** How long the browser has to begin the download. */
const HELD_MS = 10_000;

/** A file to save: its name, whoever gave it, and its content. */
export interface SavedFile {
  readonly name: string;
  readonly data: string | Uint8Array<ArrayBuffer>;
}

/**
 * Saves what `make` gives, its name cleaned (`fileName`); false, with nothing made, where `by` is no
 * press of the reader's (`isReaderPress`). `make` may take its time: the press was theirs.
 */
export async function saveFile(
  by: unknown,
  make: () => SavedFile | Promise<SavedFile>,
): Promise<boolean> {
  if (!isReaderPress(by)) return false;
  const { name, data } = await make();
  const url = URL.createObjectURL(new Blob([data], { type: "application/octet-stream" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName(name);
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), HELD_MS);
  return true;
}
