/**
 * The one script a page adds to use playgrounds with no build (docs/plan.md D88):
 *
 *   <script type="module" crossorigin="anonymous" integrity="sha384-…"
 *     src="https://cdn.jsdelivr.net/npm/@paidia/core@1.0.0/cdn/embed.js"
 *     data-sources="https://cdn.jsdelivr.net/npm/@scope/language@1.0.0/cdn/ sha256-…"
 *     data-upgrade="pre > code[class*='language-']"></script>
 *
 * after the page's import map, which puts the package's files where the page loads them from:
 *
 *   <script type="importmap">{"imports":{"@paidia/core/":"https://cdn.jsdelivr.net/npm/@paidia/core@1.0.0/"}}</script>
 *
 * The page's `integrity` checks this file. It holds the SHA-384 of every module
 * of the elements (`cdn/mapped/`), of the frame documents, the theme sheets and the message
 * catalogues of its release (`chunks.json`, written in by `embed-build.ts`), so one
 * hash pins all of them: the loader (`loader.ts`) loads each module as a script
 * with its `integrity`, imports first, from the directory the import map gives the table's
 * prefix, and an inline frame's document is fetched with `integrity` too. Without the map the
 * loader loads nothing and says which line to add (D151). `data-sources` pins the index of the language packages the
 * same way. No language is named here: a language's own embed supplies the table
 * of its languages.
 *
 * It reads its own `data-*`, only when exactly one script in the document has its
 * `src` and that script is in `document.head` (content placed in the page cannot put
 * one there; a second tag, or one in the body, configures nothing and says why):
 *
 * - `sources`: directories of built language packages (each has an `index.json`), each
 *   optionally followed by the Subresource Integrity value of that `index.json`; several
 *   are merged, and a language two have is the first one's. Resolved against the page's
 *   own address, never `document.baseURI`, which a `<base>` element moves;
 * - `upgrade`: a selector; matching `<pre><code class="language-x">` blocks, and the generators' (docs/generators.md),
 *   become playgrounds, those that arrive later too (`upgrade()` with `observe`, docs/plan.md D80, D128);
 * - `frames`: `inline` or `auto` (the default). A URL of frame documents is the site
 *   script's own `configure({ frames })`, never an attribute;
 * - `lang`: language tags (space-separated) whose message catalogue to load;
 * - `theme`: a theme preset's name, linked as a stylesheet with its hash.
 */
import type { ChunkTable } from "./chunks.ts";
import { loadWith } from "./loader-core.ts";

/** Written in by the build (`embed-build.ts`). */
declare const __PG_TABLE__: ChunkTable;

/** What the embed's own tag says. */
export interface EmbedSettings {
  sources: { base: string; integrity?: string }[];
  frames?: "inline" | "auto";
  upgrade: string | null;
  lang: string[];
  theme?: string;
}

/**
 * What `embed.js` gives `configure()`: the first source as the default base, with every source,
 * and the frames. The list's own first element: an empty one names no base, whatever
 * `Object.prototype[0]` holds.
 */
export function configureOf({ sources, frames }: EmbedSettings): {
  base?: string;
  sources?: EmbedSettings["sources"];
  frames?: "inline" | "auto";
} {
  const [first] = sources;
  return { ...(first ? { base: first.base, sources } : {}), ...(frames ? { frames } : {}) };
}

/** The part of a document `embedSettings` reads. */
interface Page {
  head: unknown;
  querySelectorAll(selector: "script"): Iterable<{
    src: string;
    parentElement: unknown;
    getAttribute(name: string): string | null;
  }>;
}

/**
 * The settings of the one tag whose `src` is `here`, in the head; or why there are none.
 * Sources resolve against `href`, the page's own address. `problems` are what the tag got
 * wrong and was left out.
 */
export function embedSettings(
  page: Page,
  here: string,
  href: string,
): { settings: EmbedSettings; problems: string[] } | { refused: string } {
  const tags = [...page.querySelectorAll("script")].filter((s) => s.src === here);
  if (tags.length !== 1)
    return {
      refused: `${tags.length} scripts load ${here}; its data-* are read from exactly one, in <head>`,
    };
  const [tag] = tags as [(typeof tags)[number]];
  if (tag.parentElement !== page.head)
    return {
      refused: `the script that loads ${here} is not in <head>, so its data-* are not read`,
    };
  const data = (name: string): string | null => tag.getAttribute(`data-${name}`);
  const problems: string[] = [];
  // `<url> [<SRI>]`, repeated: a directory of packages and the hash of its `index.json`.
  const sources: EmbedSettings["sources"] = [];
  for (const token of (data("sources") ?? "").trim().split(/\s+/).filter(Boolean)) {
    const last = sources[sources.length - 1];
    if (/^sha(256|384|512)-/.test(token) && last && last.integrity === undefined)
      last.integrity = token;
    else sources.push({ base: new URL(token, href).href });
  }
  const frames = data("frames")?.trim();
  const theme = data("theme")?.trim();
  if (frames && frames !== "inline" && frames !== "auto")
    problems.push(
      `data-frames is "inline" or "auto"; frame documents at a URL come only from configure({ frames }) in the site's own script`,
    );
  return {
    settings: {
      sources,
      ...(frames === "inline" || frames === "auto" ? { frames } : {}),
      upgrade: data("upgrade"),
      lang: (data("lang") ?? "").split(/\s+/).filter(Boolean),
      ...(theme ? { theme } : {}),
    },
    problems,
  };
}

// On a page (a test imports the function alone).
if (typeof document !== "undefined") {
  const here = import.meta.url;
  const read = embedSettings(document, here, location.href);
  // Where the page's import map puts the files, whatever address this file came from; without a
  // map, the directory beside it, which the loader refuses with the line to add.
  let base: string;
  try {
    base = import.meta.resolve(__PG_TABLE__.prefix ?? "");
  } catch {
    base = new URL("mapped/", here).href;
  }
  const loaded = await loadWith(base, __PG_TABLE__, (specifier) => import.meta.resolve(specifier));
  if ("refused" in read) console.error(`embed.js: ${read.refused}; nothing is configured`);
  else {
    const { upgrade, lang, theme } = read.settings;
    for (const problem of read.problems) console.error(`embed.js: ${problem}`);
    loaded.configure(configureOf(read.settings));
    // Side by side, and all there before the first block is upgraded.
    await Promise.all([
      ...lang.map((tag) => loaded.language(tag)),
      ...(theme ? [loaded.theme(theme)] : []),
    ]);
    if (upgrade !== null) {
      // The upgrader is part of `index.js`; its chunk is checked like the others.
      const index = await loaded.entry<{
        upgrade(selector?: string, options?: { observe: boolean }): Promise<unknown>;
      }>("index.js");
      await index.upgrade(upgrade.trim() || undefined, { observe: true });
    }
  }
}
