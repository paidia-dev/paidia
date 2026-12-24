/**
 * The playgrounds of a built site's pages, finished by the build (docs/plan.md D195): `paidia pages`
 * and the Astro integration. A generator has written the pages; each step below goes over every
 * `.html` file under the site, in this order:
 *
 * - `fences`: the code blocks of a generator with no plugin that were fences for a playground become
 *   what a Markdown plugin writes for them (`fence-blocks.ts`);
 * - `notes`: the notes in the code are answered (`annotate.ts`, D96);
 * - `outputs`: the playgrounds marked `precompute` get their outputs (`precompute.ts`, D41);
 * - `runs`: every playground is run, as a press of Run on the page would, and is held to what the
 *   page says of it (`runs.ts`). The words for that (`BuildWords`) are then taken out of the page.
 *
 * `outputs` and `runs` are one pass over a page, so a playground runs once for both.
 * - `states`: the proofs of the playgrounds marked `states` (or all that step, with the option `states`)
 *   are checked a step at a time, and what their outputs show after each step goes into a file of the
 *   site (`states.ts`, D199).
 *
 * All of it is one run of the packages' workers, whatever the steps: each package the pages use starts
 * once and does its work in turn, and up to `jobs` packages work side by side (`packages.ts`).
 *
 * What is wrong with a page fails the build, once every page was read: each problem is a line that
 * names the page and the playground, and then no file of the site is changed. A playground whose
 * package is not there, or whose workers do not start here, is left as it is; the build says how
 * many, and why. It also says of a package that ran by another variant than its first, which most
 * readers get.
 *
 * An image of pixels among the outputs (D168) is in the page's copy as a file of the site, named by the hash
 * of its bytes in `paidia-images/` at the site's root, and written once however many pages show it.
 */
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";
import type { RemoteOptions } from "../conformance/index.ts";
import type { ItemsHtmlOptions } from "../data/items-html.ts";
import { Fences, type MarkdownOptions } from "../markdown/fences.ts";
import { Annotator, annotatePage } from "./annotate.ts";
import { convertFences } from "./fence-blocks.ts";
import { Unreadable } from "./html.ts";
import { type Hears, Packages } from "./packages.ts";
import { type PageRunOptions, Precomputer, runPage } from "./precompute.ts";

/** What `buildPages` does, in its order. */
export const PAGES_STEPS = ["fences", "notes", "outputs", "runs", "states"] as const;
export type PagesStep = (typeof PAGES_STEPS)[number];

export interface PagesOptions {
  /** The built playgrounds directory (`packages.playgrounds`): its index.json and packages. */
  playgrounds: string;
  /** The steps to do (default: all). */
  only?: readonly PagesStep[];
  /**
   * How the step `fences` writes playgrounds: a Markdown plugin's options (docs/fences.md), of which
   * `base`, where the site serves the playgrounds directory, is `/paidia/` by default. A page that has
   * the element's script tag gets no other, and `script: false` is for one whose own bundle loads the
   * elements.
   */
  fences?: Partial<Omit<MarkdownOptions, "dir">>;
  /**
   * How long a package's workers may take to start, and for each answer or each step of a run, in ms
   * (default 60 000).
   */
  timeoutMs?: number;
  /**
   * How long to wait for a package's diagnostics once its notes are answered (default 3 s): one that
   * says nothing by then has no error. While it says it has ranges left to check
   * (`playground/checking`), the wait goes on; `timeoutMs` bounds it whole.
   */
  diagnosticsMs?: number;
  /**
   * A remote (`startPackage`'s `remote`) for the packages it holds, such as those with no browser
   * variant; the others run in this process.
   */
  remote?: RemoteOptions;
  /**
   * Write the proof states (D199) of every playground whose package checks in steps; without it, of
   * those marked `states` in their fence. Either way only in the step `states`.
   */
  states?: boolean;
  /** How many packages work at the same time (default: one less than the processor's cores, 1 to 4). */
  jobs?: number;
  /** Where to say what the build does not fail for (default `console.warn`). */
  warn?: (message: string) => void;
}

/** What `buildPages` did. */
export interface PagesReport {
  /** The pages written. */
  pages: number;
  /** The code blocks that became playgrounds. */
  fences: number;
  /** The playgrounds whose notes were answered. */
  notes: number;
  /** The playgrounds that got outputs. */
  outputs: number;
  /** The playgrounds that ran and were held to what their page says. */
  runs: number;
  /** The playgrounds that got the states of their proof (D199). */
  states: number;
  /** The playgrounds that ask not to be run (`untested`). */
  untested: number;
}

/** A page with a block that kept some of its fence's words, by the look of its text. */
const WORDS = /\sdata-meta\s*=|\bclass\s*=\s*["'](?:[^"']*\s)?lang(?:uage)?-[^\s"']+\s/i;

/** Where the images of a site's copies are, from its root (D168). */
const IMAGES = "paidia-images";

/** Where the files of proof states are, from the site's root (D199). */
const STATES = "paidia-states";

/** One page: where it is, its text, and what the steps say of it. */
interface Page {
  file: string;
  html: string;
  /** Its text after the step `fences`. */
  fenced: string;
  warnings: string[];
  problems: string[];
}

/** A page that is not read (./html.ts) has that as its problem, once: another error goes on. */
function unread(page: Page, error: unknown): void {
  if (!(error instanceof Unreadable)) throw error;
  if (!page.problems.includes(error.message)) page.problems.push(error.message);
}

/** The `.html` files under `site`, by path. */
async function filesOf(site: string): Promise<string[]> {
  const entries = await readdir(site, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(".html"))
    .map((entry) => join(entry.parentPath, entry.name))
    .sort();
}

/** Does the steps for every page under `site`, and writes the pages that changed. */
export async function buildPages(site: string, options: PagesOptions): Promise<PagesReport> {
  const { only = PAGES_STEPS, timeoutMs = 60_000, diagnosticsMs = 3000 } = options;
  for (const step of only)
    if (!PAGES_STEPS.includes(step))
      throw new TypeError(
        `only: ${JSON.stringify(step)} is no step of the pages (${PAGES_STEPS.join(", ")})`,
      );
  const warn = options.warn ?? ((message: string) => console.warn(message));
  const report: PagesReport = {
    pages: 0,
    fences: 0,
    notes: 0,
    outputs: 0,
    runs: 0,
    states: 0,
    untested: 0,
  };
  /** Why playgrounds were left as they are, and which. */
  const left = new Map<string, Set<string>>();
  const hearsOf = (page: Page): Hears => ({
    warn: (message) => page.warnings.push(message),
    fail: (message) => page.problems.push(message),
    leave: (name, why) => left.set(why, (left.get(why) ?? new Set()).add(`${page.file}\0${name}`)),
    ran: () => report.runs++,
    stated: () => report.states++,
    untested: () => report.untested++,
  });
  /** The pages with a playground, or something to say of one: the others are not looked at again. */
  const found: Page[] = [];
  let fences: Fences | undefined;
  for (const file of await filesOf(site)) {
    const html = await readFile(file, "utf8");
    const page: Page = { file, html, fenced: html, warnings: [], problems: [] };
    // Only a block that kept some words can be one.
    if (only.includes("fences") && /<pre\b/i.test(html) && WORDS.test(html)) {
      fences ??= new Fences({ base: "/paidia/", ...options.fences, dir: options.playgrounds });
      try {
        const converted = convertFences(html, fences, hearsOf(page));
        page.fenced = converted.html;
        report.fences += converted.made;
      } catch (error) {
        unread(page, error);
      }
    }
    const { fenced, warnings, problems } = page;
    if (
      /<paidia-playground\b/i.test(fenced) ||
      fenced !== html ||
      warnings.length + problems.length > 0
    )
      found.push(page);
  }
  const notes =
    only.includes("notes") &&
    found.some(({ fenced }) => /<template[^>]*\sdata-notes/i.test(fenced));
  const packages = new Packages({
    playgrounds: options.playgrounds,
    timeoutMs,
    remote: options.remote,
    jobs: options.jobs,
    // Notes ask the language servers too; a run, as on the page, needs none (D178).
    ...(notes ? { features: { checking: true } } : { roles: ["outputs"] }),
  });
  const annotator = new Annotator(packages, { timeoutMs, diagnosticsMs });
  const precomputer = new Precomputer(packages, timeoutMs);
  const images = new Map<string, Uint8Array>();
  const stateFiles = new Map<string, string>();
  const built = async (page: Page): Promise<string> => {
    const hears = hearsOf(page);
    let html = page.fenced;
    if (notes)
      html = await annotatePage(
        html,
        async (...asked) => {
          const answered = await annotator.answer(...asked);
          report.notes++;
          return answered;
        },
        hears,
      );
    const write = only.includes("outputs");
    const check = only.includes("runs");
    if (write || check || only.includes("states")) {
      // Relative URLs, as the site's own base is not known here.
      const directory = relative(dirname(page.file), join(site, IMAGES)).split(sep).join("/");
      const imageUrl: ItemsHtmlOptions["imageUrl"] = ({ kind, base64 }) => {
        const bytes = Buffer.from(base64, "base64");
        const hash = createHash("sha256").update(bytes).digest("hex");
        const name = `${hash}.${kind.slice("image/".length)}`;
        images.set(name, bytes);
        return `${directory}/${name}`;
      };
      const before = countOutputs(html);
      const stateUrl: PageRunOptions["stateUrl"] = (file) => {
        const text = JSON.stringify(file);
        const name = `${createHash("sha256").update(text).digest("hex").slice(0, 32)}.json`;
        stateFiles.set(name, text);
        return `${relative(dirname(page.file), join(site, STATES)).split(sep).join("/")}/${name}`;
      };
      html = await runPage(html, precomputer, hears, {
        write,
        check,
        imageUrl,
        ...(only.includes("states")
          ? { states: options.states === true ? "all" : "marked", stateUrl }
          : {}),
      });
      report.outputs += countOutputs(html) - before;
    }
    return html;
  };
  let pages: string[];
  try {
    pages = await Promise.all(
      found.map((page) =>
        built(page).catch((error) => {
          unread(page, error);
          return page.fenced;
        }),
      ),
    );
  } finally {
    await packages.close();
  }
  for (const { file, warnings } of found)
    for (const message of warnings) warn(`${file}: ${message}`);
  for (const [why, names] of left)
    warn(
      `${names.size} ${names.size === 1 ? "playground is" : "playgrounds are"} left out: ${why}`,
    );
  for (const [id, said] of packages.fallbacks) warn(`${id}: ${said}`);
  const problems = found.flatMap(({ file, problems }) => problems.map((m) => `${file}: ${m}`));
  if (problems.length > 0) {
    const words = only.includes("runs")
      ? "\nA fence that is meant to fail says `fails`; one that is not to be run here, `untested`."
      : "";
    throw new Error(`the pages are not built:\n${problems.join("\n")}${words}`);
  }
  if (stateFiles.size > 0) await mkdir(join(site, STATES), { recursive: true });
  for (const [name, text] of stateFiles) await writeFile(join(site, STATES, name), text);
  if (images.size > 0) await mkdir(join(site, IMAGES), { recursive: true });
  for (const [name, bytes] of images) await writeFile(join(site, IMAGES, name), bytes);
  for (const [i, { file, html }] of found.entries()) {
    if (pages[i] === html) continue;
    await writeFile(file, pages[i] as string);
    report.pages++;
  }
  return report;
}

/** How many playgrounds of a page hold outputs. */
const countOutputs = (html: string): number => html.split("<template data-outputs>").length - 1;
