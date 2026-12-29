/**
 * The page's side of a pack (docs/plan.md D251): what makes one classic script of Paidia and the chosen
 * languages, for a page whose files no module script and no `fetch` can reach, such as one opened from disk.
 *
 * `embed-build.ts` bundles it into `cdn/pack.js`, which does nothing by itself. `paidia pack`
 * (`packages/build/pack.ts`) writes that code and a call of `start()` with everything the page needs into the
 * script that a page loads. While the page is still being read, that script
 *
 * - makes a `blob:` module of each module of the elements, and adds the import map that finds them: by the
 *   names they import each other by (`cdn/mapped/`, D151), and by the names of `@paidia/core` that a page
 *   imports (`@paidia/core/element`). So a page's code is what it is anywhere, and all of it shares one copy;
 * - leaves the settings where the module `@paidia/core/pack` finds them, which every public name imports
 *   first. That module calls `configure()` as any page does, before an element is defined or a package read.
 *
 * It defines no element: the page imports `@paidia/core/element/define`, as it would from npm.
 *
 * A page whose own bundler has Paidia takes the languages alone: `paidia pack --module` writes a module that
 * exports `settingsOf()` of them. The files of each language are then modules of their own (`Parts`), which the
 * bundler makes chunks of, and a page loads one when a reader first needs what is in it.
 */
import type { ConfigureOptions, FrameKind } from "../kernel/index.ts";
import { bytesOf } from "../data/base64.ts";

/** A file of a pack, in base64: its bytes, or what gzip made of them. */
export interface PackedFile {
  readonly base64: string;
  readonly gzip?: true;
}

/** Files by their paths below a pack's `base`. */
export type PackedFiles = Readonly<Record<string, PackedFile>>;

/**
 * Files that are loaded when one of them is first asked for: what gives them, by the path of a file or of a
 * directory, which ends in `/`.
 */
export type Parts = Readonly<Record<string, () => Promise<{ readonly default: PackedFiles }>>>;

/** The languages of a pack, with the frames that they run in. */
export interface Languages {
  /** The address that its files are named below. Nothing is asked there. */
  readonly base: string;
  /** The hash of its `index.json`, a Subresource Integrity value. */
  readonly integrity: string;
  /** The frame documents. */
  readonly frames: Readonly<Record<FrameKind, string>>;
  /** The files of the languages, all of them where `parts` is absent. */
  readonly files: PackedFiles;
  readonly parts?: Parts;
}

/** What a pack holds for a page that has nothing else of Paidia. */
export interface Pack extends Languages {
  /** The text of each module, by the name that an import calls it. */
  readonly modules: Readonly<Record<string, string>>;
}

/** Where the module `@paidia/core/pack` finds the page's settings; one pack a page. */
export const SLOT = "paidia.pack";

const at = <T>(record: Readonly<Record<string, T>>, key: string): T | undefined =>
  Object.hasOwn(record, key) ? record[key] : undefined;

/** The file at `url`, as a server would answer. */
async function answer({ base, files, parts = {} }: Languages, url: URL): Promise<Response> {
  const path = url.href.startsWith(base) ? url.href.slice(base.length) : "";
  const part = at(parts, path) ?? at(parts, /^[^/]+\/[^/]+\//.exec(path)?.[0] ?? "");
  const file = at(files, path) ?? at((await part?.())?.default ?? {}, path);
  if (file === undefined) return new Response(null, { status: 404 });
  const bytes = bytesOf(file.base64);
  if (!file.gzip) return new Response(bytes);
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")));
}

/** What the page's `configure()` is called with. */
export const settingsOf = (languages: Languages) =>
  ({
    sources: [
      {
        base: languages.base,
        integrity: languages.integrity,
        fetch: (url: URL) => answer(languages, url),
      },
    ],
    frames: "inline",
    frameDocument: async (kind: FrameKind) => languages.frames[kind],
  }) satisfies ConfigureOptions;

/** Gives the page the modules and the settings of `pack`; a second pack of a page is refused. */
export function start(pack: Pack): void {
  const slot = Symbol.for(SLOT);
  if (slot in globalThis) {
    console.error("paidia: this page loads a second pack, which is left out: a page has one");
    return;
  }
  Object.defineProperty(globalThis, slot, { value: Object.freeze(settingsOf(pack)) });
  const imports = Object.fromEntries(
    Object.entries(pack.modules).map(([name, text]) => [
      name,
      URL.createObjectURL(new Blob([text], { type: "text/javascript" })),
    ]),
  );
  const map = document.createElement("script");
  map.type = "importmap";
  map.textContent = JSON.stringify({ imports });
  document.head.append(map);
}
