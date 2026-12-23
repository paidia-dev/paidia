/**
 * The Download control (docs/plan.md D91, D194): the reader's press saves a store-only ZIP of the
 * project, the reader's code under the manifest's `project.main` (default `main` with the
 * package's first extension) with the files the page put beside it (D152) and each of the package's
 * `project.files`, named after the playground's title. The code and the page's files come from the
 * page; the project files, if the package lists any, are the package's own, fetched from its
 * directory and checked against the manifest's hashes. Of two files with one path the code is in
 * the archive, else the page's file: what a run takes.
 *
 * One that stands for an output (`<paidia-control name="download" output="…">`), a part, a group or
 * several names (D174) saves what that holds to save (`saved-items.ts`): files, images, tables. It is
 * disabled while there is none, and where a stranger's program made them (D115) its name says so.
 *
 * Neither is there for a package from outside the site's sources: the page has no business making
 * files out of another site's package. A file item of one has its own button, and its own sentence.
 */
import type { Control } from "./control.ts";
import { saveFile } from "../save.ts";
import { foreignNamed, itemsNamed } from "./named-items.ts";
import { savedItems, saves } from "./saved-items.ts";
import { type ZipFile, zip } from "../zip.ts";

const hex = (bytes: ArrayBuffer): string =>
  [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");

/** A part of a file name from a title: letters, digits, dots and dashes; nothing where it has none. */
const slug = (title: string | undefined): string =>
  (title ?? "")
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}.]+/gu, "-")
    .replace(/^[-.]+|-+$/g, "")
    .slice(0, 64);

/** A path as an archive holds it: the page may write `./lib//a.ml`. */
const path = (name: string) =>
  name
    .split("/")
    .filter((part) => part !== "" && part !== ".")
    .join("/");

export const download: Control = {
  name: "download",
  messages: ["download", "fileFromOutside"],
  state(s, t) {
    if (s.language === undefined || s.language.foreign) return { label: "", hidden: true };
    const label = t("download");
    if (s.output === undefined) return { label };
    if (!itemsNamed(s).some((items) => items.some(saves))) return { label, disabled: true };
    return foreignNamed(s) ? { label, words: `${label}: ${t("fileFromOutside")}` } : { label };
  },
  async press(pg, event, s) {
    const { language } = pg;
    if (!language || language.foreign) return;
    if (s.output !== undefined) {
      const items = itemsNamed(s);
      const stem = [s.title, s.output].map(slug).filter(Boolean).join("-") || language.id;
      if (items.some((list) => list.some(saves)))
        await saveFile(event, () => savedItems(items, stem));
      return;
    }
    // Judged as the press is made: the files may take longer to come than a press is one.
    await saveFile(event, async () => {
      const entry = await pg.packages.language(language.id);
      if (entry.provenance === "foreign") throw new Error(`${language.id} is another site's`);
      const project = entry.manifest.project;
      // By path, the first of a name: the code, the page's files, the package's.
      const files = new Map<string, ZipFile["data"]>();
      const add = (name: string, data: ZipFile["data"]) => {
        const at = path(name);
        if (at !== "" && !files.has(at)) files.set(at, data);
      };
      add(project?.main ?? `main${entry.manifest.extensions[0] ?? ""}`, pg.code);
      for (const file of pg.snapshot.files ?? []) add(file.name, file.text);
      for (const file of project?.files ?? []) {
        const response = await fetch(new URL(file.source, entry.base));
        if (!response.ok) throw new Error(`${file.source}: HTTP ${response.status}`);
        const bytes = await response.arrayBuffer();
        const got = file.hash && (await crypto.subtle.digest("SHA-256", bytes).then(hex));
        if (file.hash && got !== file.hash)
          throw new Error(`${file.source}: its sha256 differs from the manifest's`);
        add(file.path, new Uint8Array(bytes));
      }
      return {
        name: `${slug(s.title) || language.id}.zip`,
        data: zip([...files].map(([name, data]) => ({ name, data }))),
      };
    });
  },
};
