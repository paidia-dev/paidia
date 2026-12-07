/**
 * The Download control (docs/plan.md D91): the reader's press saves a store-only ZIP of the
 * project, the reader's code under the manifest's `project.main` (default `main` with the
 * package's first extension) and each of `project.files` beside it, named after the
 * playground's title. The code comes from the page; the project files, if the package lists
 * any, are the package's own, fetched from its directory and checked against the manifest's
 * hashes. It is not there for a package from outside the site's sources: the page has no
 * business making files out of another site's package.
 */
import type { Control } from "./control.ts";
import { isPress } from "./press.ts";
import { type ZipFile, zip } from "../zip.ts";

const hex = (bytes: ArrayBuffer): string =>
  [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");

/** A file name from a title: letters, digits, dots and dashes, else the package's id. */
export function archiveName(title: string | undefined, fallback: string): string {
  const slug = (title ?? "")
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}.]+/gu, "-")
    .replace(/^[-.]+|-+$/g, "")
    .slice(0, 64);
  return `${slug || fallback}.zip`;
}

export const download: Control = {
  name: "download",
  messages: ["download"],
  state: (s, t) =>
    s.language === undefined || s.language.foreign || s.output !== undefined
      ? { label: "", hidden: true }
      : { label: t("download") },
  async press(pg, event, s) {
    if (!isPress(event) || !pg.language || pg.language.foreign) return;
    const entry = await pg.catalog.language(pg.language.id);
    if (entry.provenance === "foreign") return;
    const project = entry.manifest.project;
    const main = project?.main ?? `main${entry.manifest.extensions[0] ?? ""}`;
    const files: ZipFile[] = [{ name: main, data: pg.code }];
    for (const file of project?.files ?? []) {
      const url = new URL(file.source, entry.base);
      const response = await fetch(url);
      if (!response.ok) throw new Error(`${file.source}: HTTP ${response.status}`);
      const bytes = await response.arrayBuffer();
      const got = file.hash && (await crypto.subtle.digest("SHA-256", bytes).then(hex));
      if (file.hash && got !== file.hash)
        throw new Error(`${file.source}: its sha256 differs from the manifest's`);
      files.push({ name: file.path, data: new Uint8Array(bytes) });
    }
    const url = URL.createObjectURL(new Blob([zip(files)], { type: "application/zip" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = archiveName(s.title, entry.manifest.id);
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  },
};

export const controls = { download };
