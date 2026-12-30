/**
 * What every Markdown pipeline shares (docs/plan.md D86): the languages of a
 * built playgrounds directory, and one transform from a fenced code block to
 * an element, so that remark, rehype, markdown-it and Sätteri write the same
 * HTML. The notation is `parseFence`'s (docs/fences.md):
 *
 *   ```ocaml playground id=area {2} "x"
 *   let x = 1
 *   ```
 *
 * The block's code goes inside the element, coloured at build time by the
 * package's own grammar (classes, no inline styles), marked as the fence
 * says, so the page reads well before the element's script runs, and
 * without it. The first playground of a document also emits the element's
 * script: `define.js`, or `sandbox.js` when the directory was built for a `sandbox`
 * (D105), which loads `define.js` and configures the page the same way; none with
 * `script: false`, for a page that loads the elements itself. A block for a language the playgrounds do not have is left as it
 * is. `precompute` in the meta (or the option `precompute: "all"`, where the meta does not say
 * `precompute=false`) marks the element for outputs computed at build time (D41). A fence marked
 * `prelude`, `setup`, `tests` or `stdin` instead of `playground` is removed
 * and given to the next playground of its language, as a child template
 * (D49). So are an exercise's `hint`s and its `solution` (D172); these two are
 * removed also where no playground takes them, so that a solution is never on
 * the page before the reader asks for it. A fence `expected` and the words `fails`, `states` and
 * `untested` are for the build, which runs every playground (D195): they are written as
 * `<template data-expected>` and `data-build`, and `paidia pages` takes them out of the page.
 *
 * Where the site's build says so (`tabGroups`, D196), neighbouring playgrounds whose fences have the word
 * `tab` become one `<paidia-tabs>`. The word is the build's and reaches no element.
 *
 * Text of a fence may be a stranger's: only `FENCE_ATTRIBUTES` (cleaned)
 * and the flags `readonly`, `autorun`, `wrap`, `diff`, `bands`, `inputs` (an attribute, empty) and
 * `precompute` reach the element, and a
 * `/regex/` marker is never read (docs/plan.md D80, D86). The names of `allow` and the flag
 * `notes` (the code's notes, read in the language's line comment, D96) only where the site's build
 * names them.
 *
 * What a fence says and nothing takes is a mistake (D214): a word, a name or a value of a playground or of
 * a part fence that the transform does not know, a part that no playground takes. `end` says each with
 * the document's file, and `mistakes: "error"` fails the build. The parser itself skips them, and a
 * block with neither word is the page's own: nothing guesses at what it meant.
 *
 * `@paidia/core/fences` exports `Fences`, `fencesFor`, `mdxNodes` (./mdx.ts) and what they take, for
 * `@paidia/astro`, outside the semver guarantee (D150); the plugins' own entries (`remark.ts`, `rehype.ts`,
 * `markdown-it.ts`, `vite.ts`) are the API.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { defaultJavaScriptRegexConstructor } from "@shikijs/engine-javascript";
import { type Grammar, Highlighter } from "../core/highlight.ts";
import {
  ATTRIBUTES,
  type AttributeTable,
  GLOBAL_CONTENT,
  type ShownPart,
} from "../data/attributes.ts";
import {
  defaultText,
  FENCE_DEFAULTS,
  type FenceDefaults,
  type SiteRow,
  wrongDefaults,
} from "../data/defaults.ts";
import { splitDiff } from "../data/diff-fence.ts";
import {
  ALLOWABLE_FENCE_ATTRIBUTES,
  type AllowableFenceAttribute,
  contentOff,
  contentValue,
  FENCE_ATTRIBUTES,
  type Fence,
  type FenceRole,
  fenceAttributes,
  fenceInfo,
  type Marker,
  parseFence,
  printMarker,
  readFence,
  resolveMarkers,
} from "../data/fence.ts";
import { checkFiles } from "../data/notes.ts";
import { wrongArgs } from "../data/page-args.ts";
import { printableLine } from "../data/printable.ts";
import { keepsStop } from "../data/toolbar.ts";
import { parseVariant } from "../data/variant.ts";
import type { Manifest } from "../protocol/manifest.ts";
import { isFilePath, pathClash } from "../protocol/outputs.ts";
import { isPlainObject } from "../protocol/schema.ts";
import {
  type PageFile,
  renderStatic,
  type StaticInput,
  type StaticWords,
} from "../static/index.ts";

export type { FenceDefaults };
export { type MdxNode, mdxNodes } from "./mdx.ts";
export { onlyOptions } from "./option-names.ts";

export interface MarkdownOptions {
  /** The built playgrounds directory (`packages.playgrounds`). */
  dir: string;
  /** Where the site serves it: `/paidia/`. */
  base: string;
  /**
   * Outputs computed at build time: of the fences with the word `precompute` (`true`, the default), of
   * every fence (`"all"`, but one that says `precompute=false` or `untested`), or of none (`false`: the word
   * is as absent). A build reads the mark that a fence gets (`paidia pages`, the Astro integration); the
   * page does not.
   */
  precompute?: boolean | "all";
  /**
   * Write the element's script before a document's first playground (default true). `false` for
   * a page whose own bundle imports `@paidia/core/element/define`: beside the tag that copy fails with
   * `two-copies`; a wrapper is the exception and uses the tag's elements (docs/sites.md). Such a
   * page configures its own `base` and `sandbox`.
   */
  script?: boolean;
  /**
   * The options a fence's content may use besides the default list (`id`, `depends-on`, `argv`,
   * `title`, `label`, `tabs`, `editor`, `inputs`, the marks and the flags `readonly`, `autorun`,
   * `wrap`, `diff`, `bands`, `precompute`): any of `toolbar`, `keymap`, `live`, `start`, `disable`,
   * `session` and the flag `notes` (docs/fences.md says what each lets a content author do). Each
   * value is cleaned to a closed vocabulary or a name. `start`, `live`, `session` and `notes` are out
   * unless named here; a name outside the list is a `TypeError`.
   */
  allow?: readonly AllowableFenceAttribute[];
  /**
   * What each playground is given where its fence does not say (docs/fences.md): the keys of
   * `configure({ defaults })` but `share` and `storage`, written as attributes. A fence overrides them
   * only where it may (the default list and `allow`). Anything else is a `TypeError`.
   */
  defaults?: FenceDefaults;
  /**
   * Join neighbouring playgrounds whose fences have the word `tab` into one group with a tab for each
   * (`<paidia-tabs>`, docs/plan.md D196): `true`, or what every group of the site is given. Default:
   * the word means nothing.
   */
  tabGroups?: boolean | FenceTabs;
  /**
   * What the build does where a fence says something that nothing takes (docs/fences.md "Mistakes"):
   * a word or a name it does not know, a value it refuses, a language the playgrounds do not have, a part
   * with no playground after it. `"warn"`
   * (default) says each with its file on the console, `"error"` fails the document, `"off"` says nothing.
   */
  mistakes?: "warn" | "error" | "off";
  /**
   * The words, the names (of `name=value`) and any other pieces that other tools of the site read from a
   * fence, such as `showLineNumbers` or `/x/`: no mistake.
   */
  otherWords?: readonly string[];
  /** The words on the page before the element's script is there, in the site's language (D230); English by default. */
  words?: Pick<Partial<StaticWords>, "prelude" | "setup" | "run">;
}

/** What each group of a site's fences is given: the attributes of `<paidia-tabs>`. */
export interface FenceTabs {
  /** What the reader chooses with the tabs, for screen readers: `Language`. */
  label?: string;
  /** A choice in one group holds in every group of this name, on every page of the site. */
  sync?: string;
}

/**
 * The flags that a site may say for every fence, and that one fence may say `false` of: `wrap`, `inputs`, and
 * `precompute`, which the build's `precompute: "all"` says for all.
 */
const OFFABLE: readonly string[] = [
  ...[...FENCE_DEFAULTS.values()].flatMap(([name, row]) =>
    row.content?.fence && (row.type === "boolean" || row.flag) ? [name] : [],
  ),
  "precompute",
];

/** `allow`, checked: names from the closed list, once each. */
function checkedAllow(given: unknown): readonly AllowableFenceAttribute[] {
  if (given === undefined) return [];
  if (!Array.isArray(given))
    throw new TypeError(
      `allow: an array of ${ALLOWABLE_FENCE_ATTRIBUTES.join(", ")}, got ${JSON.stringify(given)}`,
    );
  for (const name of given)
    if (!(ALLOWABLE_FENCE_ATTRIBUTES as readonly unknown[]).includes(name))
      throw new TypeError(
        `allow: ${JSON.stringify(name)} is not an option a fence may be given (${ALLOWABLE_FENCE_ATTRIBUTES.join(", ")}; the rest are in the default list or never reach an element)`,
      );
  return [...new Set(given as AllowableFenceAttribute[])];
}

/** `defaults`, checked: as the attributes they are. A flag that is `false` is as absent. */
function checkedDefaults(given: unknown): Readonly<Record<string, string>> {
  if (given === undefined) return {};
  if (typeof given !== "object" || given === null || Array.isArray(given))
    throw new TypeError(`defaults: an object, got ${JSON.stringify(given)}`);
  const own = given as Readonly<Record<string, unknown>>;
  const wrong = wrongDefaults(own, FENCE_DEFAULTS);
  if (wrong !== undefined) throw new TypeError(`defaults: ${wrong}`);
  const out: Record<string, string> = {};
  for (const [key, [name, row]] of FENCE_DEFAULTS) {
    const value = own[key];
    if (value !== undefined && value !== false) out[name] = defaultText(row, value);
  }
  return out;
}

/** `precompute`, checked. */
function checkedPrecompute(given: unknown): boolean | "all" {
  if (given === undefined) return true;
  if (typeof given === "boolean" || given === "all") return given;
  throw new TypeError(`precompute: true, false or "all", got ${JSON.stringify(given)}`);
}

/** `mistakes`, checked. */
function checkedMistakes(given: unknown): "warn" | "error" | "off" {
  if (given === undefined) return "warn";
  if (given === "warn" || given === "error" || given === "off") return given;
  throw new TypeError(`mistakes: "warn", "error" or "off", got ${JSON.stringify(given)}`);
}

/** `otherWords`, checked. */
function checkedWords(given: unknown): ReadonlySet<string> {
  if (given === undefined) return new Set();
  if (!Array.isArray(given) || !given.every((word) => typeof word === "string"))
    throw new TypeError(`otherWords: an array of words, got ${JSON.stringify(given)}`);
  return new Set(given);
}

/** The words that a `Fence` holds as flags of its own; `readonly` and the like, which only a playground takes. */
const FLAGS = ["readonly", "autorun", "wrap", "diff", "bands", "precompute", "notes"] as const;

/** What a fence may say of its run in the build (D195, D199); each word reaches the page once. */
const BUILD_WORDS = ["untested", "fails", "states"] as const;

/** `tabGroups`, checked: the attributes of each group, or undefined for none. */
function checkedTabs(given: unknown): Readonly<Record<string, string>> | undefined {
  if (given === undefined || given === false) return undefined;
  if (given === true) return {};
  if (typeof given !== "object" || given === null || Array.isArray(given))
    throw new TypeError(`tabGroups: true or an object, got ${JSON.stringify(given)}`);
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(given)) {
    if (value === undefined) continue;
    if (name !== "label" && name !== "sync")
      throw new TypeError(`tabGroups: ${JSON.stringify(name)} is not an option (label, sync)`);
    if (typeof value !== "string" || value === "")
      throw new TypeError(`tabGroups.${name}: a text, got ${JSON.stringify(value)}`);
    out[name] = value;
  }
  return out;
}

interface Entry {
  id: string;
  name?: string;
  aliases: string[];
  path: string;
}

export interface Language {
  id: string;
  /** What a reader calls it: the index's `name`. */
  name: string;
  highlighter: Highlighter;
  grammar: string;
  /** The manifest's `editor.comments.line`: what a fence's notes are written in (D96). */
  comment: string | undefined;
  /** The manifest's `document.terminator`, which a prelude that is shown ends with (D197). */
  terminator: string | undefined;
  /**
   * `tabs="none"` for a package that declares no outputs: the static view then keeps no place for
   * tabs and a pane, which the mounted playground would take away (D80, D190).
   */
  tabs: { tabs?: "none" };
  /** The manifest's `editor.wrap`: its long lines wrap where nobody says (D259). */
  wraps: boolean;
  /** `data-pg-numbers="none"` for the manifest's `editor.lineNumbers: false`: the static view keeps no place for them (D259). */
  numbers: { "data-pg-numbers"?: "none" };
  /** What the manifest declares of its outputs: the component's `args` are checked by it, and the tabs have room by it. */
  declares: Pick<Manifest, "id" | "outputs" | "groups">;
}

/** The languages of a directory, by id and by alias. */
export type Languages = Map<string, Language>;

/** What an element is made of, each value checked. */
interface Made {
  code: string;
  markers: readonly Marker[];
  /** What content says, cleaned (`contentValue`). */
  attributes: Readonly<Record<string, string>>;
  flags: Readonly<Record<(typeof FLAGS)[number], boolean>>;
  /** The flags it says `false` of (`wrap=false`, `inputs=false`): the site's default does not hold for it. */
  off: readonly string[];
  /** The words for the build. */
  build: readonly string[];
  parts: Pick<StaticInput, "parts" | "shown" | "hints" | "solution">;
  outputs?: readonly unknown[];
  /** What the site's own markup says of this one, checked as its `defaults` are: no content gives it. */
  own: Readonly<Record<string, string | boolean>>;
  /** The settings of its outputs' runs (D264): the site's own markup too. */
  args?: Readonly<Record<string, unknown>>;
  /** The files beside the code: as `args`. */
  files?: readonly PageFile[];
}

/**
 * The languages a playgrounds directory has, loaded once, with one highlighter
 * for all their grammars (Shiki warns of more than ten instances).
 */
export function load(dir: string): Languages {
  const index = JSON.parse(readFileSync(join(dir, "index.json"), "utf8")) as { packages: Entry[] };
  const entries = index.packages.map((entry) => {
    const manifest = JSON.parse(readFileSync(join(dir, entry.path, "manifest.json"), "utf8")) as {
      grammar: { path: string };
      editor?: { comments?: { line?: string }; lineNumbers?: boolean; wrap?: boolean };
      document?: { terminator?: string };
      outputs?: Manifest["outputs"];
      groups?: Manifest["groups"];
    };
    const grammar = JSON.parse(
      readFileSync(join(dir, entry.path, manifest.grammar.path), "utf8"),
    ) as Grammar;
    const tabs = manifest.outputs?.length === 0 ? ({ tabs: "none" } as const) : {};
    return {
      entry,
      grammar,
      comment: manifest.editor?.comments?.line,
      terminator: manifest.document?.terminator,
      tabs,
      wraps: manifest.editor?.wrap === true,
      numbers:
        manifest.editor?.lineNumbers === false ? ({ "data-pg-numbers": "none" } as const) : {},
      declares: { id: entry.id, outputs: manifest.outputs ?? [], groups: manifest.groups ?? [] },
    };
  });
  // Build time, in Node: every grammar is translated, whatever compiled forms its package has (D121).
  const highlighter = new Highlighter(
    entries.map((e) => e.grammar),
    { translate: (p) => defaultJavaScriptRegexConstructor(p, { target: "auto" }) },
  );
  const languages: Languages = new Map();
  for (const { entry, grammar, ...read } of entries) {
    const language = {
      id: entry.id,
      name: entry.name ?? entry.id,
      highlighter,
      grammar: grammar.scopeName,
      ...read,
    };
    for (const name of [entry.id, ...entry.aliases]) languages.set(name, language);
  }
  return languages;
}

/** `base` with its trailing slash. */
export const normaliseBase = (base: string) => (base.endsWith("/") ? base : `${base}/`);

/** A fenced block as a Markdown parser gives it: the info string split (mdast) or whole. */
export interface Block {
  lang?: string | null | undefined;
  meta?: string | null | undefined;
  value?: string | undefined;
}

/** The block's language and meta, from `lang` and `meta` (mdast), or from `lang` holding the whole info string. */
export function blockInfo(block: Block): { lang: string; meta: string } {
  if (block.meta !== undefined && block.meta !== null)
    return { lang: block.lang ?? "", meta: block.meta };
  return fenceInfo(block.lang ?? "");
}

/** What a block has beside its meta, below the meta's own words. */
export interface BlockExtra {
  attributes?: Record<string, string>;
  markers?: string;
  wrap?: boolean;
}

/**
 * What the `data-pg-*` attributes of a block's HTML give (docs/fences.md): `read` gives one by its
 * name without the prefix, `allowed` are the names of the site's `allow`.
 */
export function blockExtra(
  read: (name: string) => string | undefined,
  allowed: readonly string[],
): BlockExtra {
  const attributes: Record<string, string> = {};
  for (const name of [...FENCE_ATTRIBUTES, ...allowed]) {
    const value = read(name);
    if (value !== undefined) attributes[name] = value;
  }
  const markers = read("markers");
  const wrap = read("wrap");
  return {
    attributes,
    ...(markers === undefined ? {} : { markers }),
    ...(wrap === undefined ? {} : { wrap: wrap !== "false" }),
  };
}

/** The part fences before a playground: each hint, of any other role the last. */
interface Waiting {
  readonly parts: NonNullable<StaticInput["parts"]>;
  /** The parts whose fence had the word `shown` (D197). */
  readonly shown: ShownPart[];
  readonly hints: string[];
  solution?: string;
}

/** One document's state: the script goes out once, and part fences wait for their playground. */
export class Document {
  readonly #fences: Fences;
  /** Whether the next playground writes the element's script before it. */
  #script: boolean;
  /** What waits for the next playground, by language. */
  readonly #pending = new Map<string, Waiting>();
  /** The playgrounds of the group being joined. */
  #tabs: string[] = [];
  /** What the fences say that nothing takes. */
  readonly #mistakes: string[] = [];
  readonly #ids = new Set<string>();

  constructor(fences: Fences, script: boolean) {
    this.#fences = fences;
    this.#script = script;
  }

  /**
   * The HTML a block becomes: `""` for a part (it is removed), the element for a
   * playground, `undefined` for a block to leave as it is. The playgrounds of a group become the
   * group in the place of its last one, and `""` before. `after` gives the blocks that follow this
   * one with nothing between them: asked only for a group.
   */
  convert(
    block: Block,
    extra: BlockExtra = {},
    after: () => Iterable<Block> = () => [],
  ): string | undefined {
    const { languages, base, otherWords } = this.#fences;
    const { lang, meta } = blockInfo(block);
    const skipped: string[] = [];
    const fence = readFence(meta, {}, (piece) => skipped.push(piece));
    const role = fence.playground ? undefined : fence.role;
    const language = languages.get(lang);
    if (!language) {
      const word = fence.playground ? "playground" : role;
      if (word === undefined) return undefined;
      // A solution is never a block of the page, whatever its language (D172).
      const gone = word === "hint" || word === "solution";
      if (!otherWords.has(word))
        this.#mistakes.push(
          `the playgrounds have no language ${JSON.stringify(lang)}, so this fence ${gone ? "is left out" : "stays a code block"}: ${shown(block)}`,
        );
      return gone ? "" : undefined;
    }
    // Attributes and markers a generator kept as `data-pg-*`: below the meta's own, and as untrusted.
    fence.attributes = { ...extra.attributes, ...fence.attributes };
    if (extra.markers) fence.markers.push(...parseFence(extra.markers).markers);
    if (role || fence.playground)
      for (const mistake of [
        ...skipped
          .filter((piece) => ![piece, piece.split("=", 1)[0]].some((p) => otherWords.has(p ?? "")))
          .map(
            (piece) =>
              `${JSON.stringify(piece)} sets nothing: no fence may give it, or another takes its place`,
          ),
        ...this.#mistakesOf(fence, block.value ?? ""),
      ])
        this.#mistakes.push(`${mistake}: ${shown(block)}`);
    if (role) {
      const beside = fence.flags.includes("shown");
      // The text after the code is the page's, hidden code that a run reads: only where it is shown
      // (D197).
      if (role === "after" && !beside)
        this.#mistakes.push(
          `a ${lang} fence "after" is left out: it needs the word "shown", so that the text a run reads is the text the page shows`,
        );
      else this.#wait(language.id, role, block.value ?? "", beside);
      return "";
    }
    if (!fence.playground) return undefined;
    const code = block.value ?? "";
    const { allowed, tabGroups } = this.#fences;
    const given = fenceAttributes(fence, allowed);
    // The meta's own word wins over the block's `data-pg-wrap`, also where it says `false`.
    const wrap =
      fence.wrap || (extra.wrap === true && !contentOff("wrap", fence.attributes["wrap"]));
    const off = OFFABLE.filter(
      (name) =>
        contentOff(name, fence.attributes[name]) ||
        (name === "wrap" && !wrap && extra.wrap === false),
    );
    const waiting = this.#pending.get(language.id);
    this.#pending.delete(language.id);
    const inGroup =
      tabGroups !== undefined &&
      isTab(fence) &&
      (this.#tabs.length > 0 || this.#tabFollows(after()));
    const html = this.#fences.element(language, {
      code,
      markers: fence.markers,
      attributes: given,
      flags: {
        readonly: fence.readonly,
        autorun: fence.autorun,
        wrap,
        diff: fence.diff,
        bands: fence.bands,
        precompute: fence.precompute,
        // The code's notes only where the build allows them: they hide code a run evaluates (D96).
        notes: fence.notes && allowed.includes("notes"),
      },
      off,
      build: BUILD_WORDS.filter((word) => fence.flags.includes(word)),
      parts: waiting ?? {},
      own: {},
    });
    let out = html;
    if (inGroup) {
      this.#tabs.push(html);
      if (this.#tabFollows(after())) return "";
      const attributes = Object.entries(tabGroups)
        .map(([name, value]) => ` ${name}="${escapeAttr(value)}"`)
        .join("");
      out = `<paidia-tabs${attributes}>\n${this.#tabs.join("\n")}\n</paidia-tabs>`;
      this.#tabs = [];
    }
    const script = this.#script
      ? `<script type="module" src="${escapeAttr(`${base}element/${this.#fences.script}`)}"></script>\n`
      : "";
    this.#script = false;
    return script + out;
  }

  /** Whether the next of these blocks that stays on the page is a tab of the same group. */
  #tabFollows(blocks: Iterable<Block>): boolean {
    for (const block of blocks) {
      const { lang, meta } = blockInfo(block);
      const fence = parseFence(meta);
      const known = this.#fences.languages.has(lang);
      if (known && fence.playground) return isTab(fence);
      const removed = known
        ? fence.role !== undefined
        : fence.role === "hint" || fence.role === "solution";
      if (!removed) return false;
    }
    return false;
  }

  /** What the words of a playground's fence, or of a part's, ask for in vain; `code` is its text. */
  #mistakesOf(fence: Fence, code: string): string[] {
    const { allowed, otherWords, tabGroups } = this.#fences;
    const out: string[] = [];
    const say = (word: string, why: string) => {
      if (!otherWords.has(word)) out.push(`${JSON.stringify(word)} ${why}`);
    };
    const known = (name: string, list: readonly string[]) => list.includes(name);
    const noPart = "says nothing on a part fence: write it on the playground";
    const unallowed = "is not among the options the site allows a fence (`allow`)";
    if (fence.playground && fence.role)
      say(fence.role, "says nothing beside `playground`: a fence is a playground or a part of one");
    // A mark is the fence's own, whatever `otherWords` names: it is said as the build prints it.
    const mark = (marker: Marker, why: string) =>
      out.push(`the mark ${printMarker(marker)} ${why}`);
    if (fence.playground) {
      if (fence.notes && !known("notes", allowed)) say("notes", unallowed);
      // A `diff` fence's marks count in the text after the change, which the page shows (D90).
      const marked = fence.diff ? splitDiff(code).code : code;
      for (const marker of fence.markers) {
        const { lines, words } = resolveMarkers(marked, [marker]);
        if (lines.length + words.length === 0) mark(marker, "marks nothing in the code");
      }
    } else {
      for (const flag of FLAGS) if (fence[flag]) say(flag, noPart);
      for (const marker of fence.markers) mark(marker, noPart);
    }
    for (const flag of fence.flags) {
      if (flag === "shown") {
        if (fence.role !== "prelude" && fence.role !== "after")
          say(flag, "is a word of the part fences `prelude` and `after`");
      } else if (flag === "tab" && fence.playground) {
        if (!tabGroups) say(flag, "joins no group: the site's options have no `tabGroups`");
      } else if (flag === "tab" || known(flag, BUILD_WORDS)) {
        if (!fence.playground) say(flag, noPart);
      } else say(flag, "is no word of a fence");
    }
    for (const [name, value] of Object.entries(fence.attributes)) {
      // `wrap=false` says what holds without a default of the site, and turns one off.
      if (fence.playground && contentOff(name, value)) continue;
      if (!known(name, FENCE_ATTRIBUTES) && !known(name, ALLOWABLE_FENCE_ATTRIBUTES))
        say(name, "is no option of a fence");
      else if (!fence.playground) say(name, noPart);
      else if (!known(name, FENCE_ATTRIBUTES) && !known(name, allowed)) say(name, unallowed);
      else {
        // A list of `inputs` keeps the kinds it knows: each is asked alone.
        const values = name === "inputs" ? value.split(/[\s,]+/) : [value];
        const refused = values.find((one) => contentValue(name, one) === undefined);
        if (refused !== undefined) say(name, `does not take ${JSON.stringify(refused)}`);
      }
    }
    const id = contentValue("id", fence.attributes["id"] ?? "");
    if (fence.playground && id !== undefined) {
      if (this.#ids.has(id)) say("id", `is ${JSON.stringify(id)} for an earlier playground too`);
      this.#ids.add(id);
    }
    return out;
  }

  /**
   * To be called after the last block: says the document's mistakes, as the option `mistakes` asks. On
   * the console, since no generator prints what a plugin tells the processor (a VFile's messages,
   * Sätteri's diagnostics). `file` is the document's path, if known.
   */
  end(file?: string): void {
    const at = file === undefined ? "" : `${printableLine(file)}: `;
    const said = this.mistakes().map((message) => `${at}${message}`);
    if (this.#fences.mistakes === "warn") for (const one of said) console.warn(`paidia: ${one}`);
    if (this.#fences.mistakes === "error" && said.length > 0)
      throw new Error(`paidia: ${said.join("\n")}`);
  }

  /**
   * The document's mistakes, to be asked for after the last block: what its fences say in vain, and the
   * part fences that no playground takes, which are nowhere on the page. Each is a line for a terminal.
   */
  mistakes(): string[] {
    const mistakes = [...this.#mistakes];
    for (const [id, { parts, hints, solution }] of this.#pending) {
      const roles = Object.keys(parts);
      if (hints.length > 0) roles.push("hint");
      if (solution !== undefined) roles.push("solution");
      mistakes.push(
        `no ${id} playground comes after these fences, which are left out: ${roles.join(", ")}`,
      );
    }
    return mistakes.map(printableLine);
  }

  /** Keeps a part fence's text for the next playground of the language `id`. */
  #wait(id: string, role: FenceRole, text: string, shown: boolean): void {
    const waiting = this.#pending.get(id) ?? { parts: {}, hints: [], shown: [] };
    if (shown && (role === "prelude" || role === "after") && !waiting.shown.includes(role))
      waiting.shown.push(role);
    if (role === "hint") waiting.hints.push(text);
    else if (role === "solution") waiting.solution = text;
    else waiting.parts[role] = text;
    this.#pending.set(id, waiting);
  }
}

/** A block's first line as its author wrote it, for a message: what to search the document for. */
function shown(block: Block): string {
  const { lang, meta } = blockInfo(block);
  const line = printableLine(`${lang} ${meta}`.trim());
  return `\`\`\`${line.length > 100 ? `${line.slice(0, 100)}…` : line}`;
}

/** The word of a fence that joins it to its neighbours. */
const isTab = (fence: Fence): boolean => fence.flags.includes("tab");

const escapeAttr = (value: string) =>
  value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");

/** The languages and options of one site; `document()` for each page. */
export class Fences {
  readonly languages: Languages;
  readonly base: string;
  readonly options: MarkdownOptions;
  /** The element's script in the directory: `sandbox.js` if the build was given a `sandbox`, else `define.js`. */
  readonly script: "define.js" | "sandbox.js";
  /** The options content may use besides the default list (`allow`). */
  readonly allowed: readonly AllowableFenceAttribute[];
  /** The attributes of every playground whose fence does not say (`defaults`). */
  readonly defaults: ReturnType<typeof checkedDefaults>;
  /** Whose outputs the build computes (`precompute`). */
  readonly precompute: ReturnType<typeof checkedPrecompute>;
  /** The attributes of each group of fences; undefined where the build joins none (`tabGroups`). */
  readonly tabGroups: ReturnType<typeof checkedTabs>;

  readonly mistakes: ReturnType<typeof checkedMistakes>;
  readonly otherWords: ReadonlySet<string>;

  constructor(options: MarkdownOptions) {
    this.mistakes = checkedMistakes(options.mistakes);
    this.otherWords = checkedWords(options.otherWords);
    this.allowed = checkedAllow(options.allow);
    this.defaults = checkedDefaults(options.defaults);
    this.precompute = checkedPrecompute(options.precompute);
    this.tabGroups = checkedTabs(options.tabGroups);
    this.options = options;
    this.languages = load(options.dir);
    this.base = normaliseBase(options.base);
    this.script = existsSync(join(options.dir, "element", "sandbox.js"))
      ? "sandbox.js"
      : "define.js";
  }

  /** One page's fences. `script: false` for a page that has the element's script tag already. */
  document({ script = this.options.script !== false }: { script?: boolean } = {}): Document {
    return new Document(this, script);
  }

  /**
   * The element's HTML, for a fence and for `<Playground>` alike: what `made` has, and where it does not
   * say, the site's `defaults`. What the site says, for all or of this one (`own`), is written as the site
   * gave it, and is not held to what content may write (D228).
   */
  element(language: Language, made: Made): string {
    const { base, defaults, precompute } = this;
    const { code, markers, attributes, flags, off, build, parts, outputs, own, args, files } = made;
    // A package with no outputs has no tabs, whoever asks for them.
    const site: Record<string, string | boolean> = { ...own, ...language.tabs };
    const isFlag = (name: string) => (FLAGS as readonly string[]).includes(name);
    const holds = (name: string) =>
      !off.includes(name) &&
      attributes[name] === undefined &&
      site[name] === undefined &&
      defaults[name] !== undefined;
    // The flags are the static renderer's own: what the fence says, else what the site does.
    const flag = (name: "readonly" | "autorun" | "wrap") => flags[name] || holds(name);
    // A language's own word is written, so that the code without scripts breaks its lines where the editor will.
    const refused = off.includes("wrap") || this.options.defaults?.wrap === false;
    const wrap = flag("wrap") || (language.wraps && !refused);
    if (language.wraps && !wrap) site["wrap"] = "false";
    const fromSite = Object.fromEntries(
      Object.entries(defaults).filter(([name]) => !isFlag(name) && holds(name)),
    );
    // What the static renderer takes as content's; an option that a site's `allow` names is beside it.
    const known = (name: string) => (FENCE_ATTRIBUTES as readonly string[]).includes(name);
    const here = Object.fromEntries(Object.entries(attributes).filter(([name]) => known(name)));
    const more = Object.fromEntries(Object.entries(attributes).filter(([name]) => !known(name)));
    // Content leaves no playground that starts by itself without its Stop.
    if (more["toolbar"] !== undefined && flag("autorun"))
      more["toolbar"] = keepsStop(more["toolbar"].split(" ")).join(" ");
    if (flags.notes && !language.comment)
      throw new Error(
        `paidia: a ${language.id} playground has notes, and its package names no line comment (editor.comments.line) to read them in`,
      );
    return renderStatic(
      {
        language: language.id,
        code,
        markers,
        ...(outputs === undefined ? {} : { outputs }),
        attributes: {
          ...here,
          readonly: flag("readonly"),
          autorun: flag("autorun"),
          wrap,
          diff: flags.diff,
          bands: flags.bands,
          precompute:
            precompute === "all"
              ? flags.precompute || !(build.includes("untested") || off.includes("precompute"))
              : precompute && flags.precompute,
        },
        ...parts,
      },
      {
        base,
        declared: () => language.declares,
        highlight: (_, text) => language.highlighter.tokenize(language.grammar, text),
        attributes: {
          ...fromSite,
          ...more,
          ...site,
          // What the page says of the code without scripts, and a tab's name where it has no label.
          "data-pg-name": language.name,
          ...language.numbers,
          ...(build.length > 0 ? { "data-build": build.join(" ") } : {}),
        },
        ...(args === undefined ? {} : { args }),
        ...(files === undefined ? {} : { files }),
        ...(flags.notes && language.comment ? { notes: { comment: language.comment } } : {}),
        ...(language.terminator ? { terminator: language.terminator } : {}),
        ...(this.options.words ? { words: this.options.words } : {}),
        // A package with no output has nothing to run.
        ...(language.tabs.tabs === "none" ? { runButton: false } : {}),
      },
    );
  }

  /**
   * The element for the props of `<Playground>` (the Astro component): what a fence with its parts says,
   * and more, since the site's own page writes it. `allow` holds content back, not the site, and so does
   * what content may write in an option: a prop takes what the attribute takes from the site, as a key of
   * `defaults` does (D228). Every attribute is a prop but `base`, which the integration gives, and so are the
   * outputs' `args` (D264). A prop it does not know, or a value that the attribute or the package does not take, is
   * a `TypeError`: the site's own mistake.
   */
  component(props: Readonly<Record<string, unknown>>): string {
    const { language: name, code, markers = "", outputs, args, files: beside, ...more } = props;
    const { shown = [], hints = [], ...rest } = more;
    const wrong = (why: string) =>
      new TypeError(`<Playground language=${JSON.stringify(name)}>: ${why}`);
    const language = this.languages.get(String(name));
    if (!language) throw wrong(`the playgrounds in ${this.options.dir} have no such language`);
    if (typeof code !== "string") throw wrong("code is a text");
    if (typeof markers !== "string") throw wrong('markers is a text, as {2} "x"');
    const skipped: string[] = [];
    const marks = readFence(markers, {}, (piece) => skipped.push(piece));
    skipped.push(...marks.flags, ...Object.keys(marks.attributes));
    if (skipped.length > 0) throw wrong(`markers: ${JSON.stringify(skipped[0])} is no mark`);
    if (outputs !== undefined && !Array.isArray(outputs)) throw wrong("outputs is a list");
    if (args !== undefined && !isPlainObject(args))
      throw wrong("args is an object by the outputs' ids, as {{ run: { seed: 7 } }}");
    const refused = args && wrongArgs(language.declares, args);
    if (refused !== undefined) throw wrong(`args: ${refused}`);
    const listed = Array.isArray(beside) ? beside.map((one) => ({ text: "", ...one })) : [beside];
    const files = beside === undefined ? undefined : checkFiles(listed);
    // One that is no file leaves an empty list.
    if (files && (files.length !== listed.length || !files.every(isMade)))
      throw wrong(
        "files is a list of { name, text } or { name, from, output }, each name a relative path",
      );
    const clash = files && pathClash(files.map(({ name }) => name));
    if (clash !== undefined) throw wrong(`files: ${clash}`);
    if (!isTexts(hints)) throw wrong("hints is a list of texts");
    if (!isTexts(shown) || !shown.every((part) => part === "prelude" || part === "after"))
      throw wrong('shown is a list of "prelude" and "after"');
    const texts: Partial<Record<(typeof PART_PROPS)[number], string>> = {};
    const flags: Record<string, boolean> = {};
    const off: string[] = [];
    const own: Record<string, string | boolean> = {};
    const oneOf = <T extends string>(list: readonly T[], prop: string): T | undefined =>
      list.find((one) => one === prop);
    for (const [prop, value] of Object.entries(rest)) {
      // Astro's own: where the component stands in its parent, and the mark of a page's scoped `<style>`.
      if (value === undefined || prop === "slot" || prop.startsWith("data-astro-")) continue;
      const part = oneOf(PART_PROPS, prop);
      if (part !== undefined) {
        if (typeof value !== "string") throw wrong(`${prop} is a text`);
        texts[part] = value;
      } else if (oneOf(FLAG_PROPS, prop) !== undefined) {
        if (typeof value !== "boolean") throw wrong(`${prop} is true or false`);
        if (oneOf(OWN_FLAGS, prop) === undefined) flags[prop] = value;
        else own[prop] = value;
        // `wrap={false}` turns off what the site's `defaults` say for all.
        if (!value) off.push(prop);
      } else if (VALUE_PROPS.has(prop)) {
        const [, row] = VALUE_PROPS.get(prop) as readonly [string, SiteRow];
        // `inputs={false}` or `"false"`: none, also where the site's `defaults` ask for them.
        const none = typeof value === "string" ? contentOff(prop, value) : row.flag && !value;
        if (none) off.push(prop);
        else {
          // `inputs=""` is the attribute alone: every field.
          const said = row.flag && value === "" ? true : value;
          const must = wrongDefaults({ [prop]: said }, VALUE_PROPS);
          if (must !== undefined) throw wrong(must);
          own[prop] = defaultText(row, said);
          if (prop === "variant" && parseVariant(own[prop]) === undefined)
            throw wrong(
              `variant ${JSON.stringify(value)} must be "auto", "single", "threads" or the numbers of variants in the package's order, from 0`,
            );
        }
      } else
        throw wrong(
          `${JSON.stringify(prop)} is no prop of it (docs/frameworks.md in the package @paidia/core)`,
        );
    }
    const { afterCode, solution, ...parts } = texts;
    if (afterCode !== undefined && !shown.includes("after"))
      throw wrong('afterCode needs shown={["after"]}: a run reads only text that the page shows');
    const flag = (prop: string) => flags[prop] === true;
    return this.element(language, {
      code,
      markers: marks.markers,
      attributes: {},
      flags: {
        readonly: flag("readonly"),
        autorun: flag("autorun"),
        wrap: flag("wrap"),
        diff: flag("diff"),
        bands: flag("bands"),
        precompute: flag("precompute"),
        notes: flag("notes"),
      },
      off,
      build: BUILD_WORDS.filter(flag),
      parts: {
        parts: { ...parts, ...(afterCode === undefined ? {} : { after: afterCode }) },
        shown: shown as readonly ShownPart[],
        hints,
        ...(solution === undefined ? {} : { solution }),
      },
      ...(outputs === undefined ? {} : { outputs }),
      ...(args === undefined ? {} : { args }),
      ...(files === undefined ? {} : { files }),
      own,
    });
  }
}

/** The props of `<Playground>` that are a part's text, as the wrappers name them. */
const PART_PROPS = [
  "setup",
  "prelude",
  "tests",
  "stdin",
  "afterCode",
  "expected",
  "solution",
] as const;
/**
 * The attributes of the element (D264): each is a prop by its row, but those that the integration gives
 * (`base`) or that `component` reads by itself.
 */
const ROWS = Object.entries<SiteRow>({
  ...GLOBAL_CONTENT,
  ...(ATTRIBUTES as AttributeTable),
}).filter(([name]) => !["base", "language", "markers", "shown"].includes(name));
/** The true or false ones that no fence has. */
const OWN_FLAGS = ROWS.flatMap(([name, { type }]) =>
  type === "boolean" && !(FLAGS as readonly string[]).includes(name) ? [name] : [],
);
/** The props that are true or false: a fence's flags, the words for the build, and the site's own. */
const FLAG_PROPS: readonly string[] = [...FLAGS, ...BUILD_WORDS, ...OWN_FLAGS];
/** The props that are an attribute's text or number, each with its row. */
const VALUE_PROPS: ReadonlyMap<string, readonly [string, SiteRow]> = new Map(
  ROWS.flatMap(([name, row]) => (row.type === "boolean" ? [] : [[name, [name, row]] as const])),
);
const isTexts = (given: unknown): given is readonly string[] =>
  Array.isArray(given) && given.every((text) => typeof text === "string");

/** Whether a file has a path as its name, and names the playground that an output is of. */
const isMade = ({ name, from, output }: PageFile): boolean =>
  isFilePath(name) && (output === undefined || from !== undefined);

const cache = new Map<string, Fences>();

/** The `Fences` of a directory and base, loaded once per process. */
export function fencesFor(options: MarkdownOptions): Fences {
  const key = JSON.stringify([
    options.dir,
    options.base,
    options.precompute ?? true,
    options.script !== false,
    options.allow ?? [],
    options.defaults ?? {},
    options.tabGroups ?? false,
    options.mistakes ?? "warn",
    options.otherWords ?? [],
    options.words ?? {},
  ]);
  let fences = cache.get(key);
  if (!fences) {
    fences = new Fences(options);
    cache.set(key, fences);
  }
  return fences;
}
