/**
 * Outputs computed at build time (docs/plan.md D41): for each
 * `<paidia-playground precompute>` in a built site's HTML, runs its code once
 * under Node.js, with the package's own workers (`startPackage` of the conformance kit,
 * D155; through a remote with `remote`), and writes the outputs into the element as
 * `<template data-outputs>{ "<output>": [items…] }</template>` and a static copy
 * of each in a slotted `<div class="pg-static-output">`, as `renderStatic` writes it (D86), so
 * the box does not grow when the element mounts. The element shows them as seeded outputs at once, before any engine downloads; a
 * reader's Run replaces them. Nothing runs in the reader's browser by itself
 * (D5).
 *
 * An image of pixels among the items (D168) is in the copy as a file of the site, named by the hash
 * of its bytes in `paidia-images/` at the site's root, and written once however many pages show it.
 *
 * An element's `depends-on` names elements of the same page (by `id`) whose
 * documents come before its own, as in the editor (`composeChain`, D92).
 *
 * Its `<template data-after>` is hidden text after the code, in the document as the editor
 * composes it, and each `<template data-file="<path>">` a file beside the code (D96, D152). A
 * worker that names the feature `files` is sent each file and the text after the code as context
 * of the roles `file` and `after`, as the element sends them. An element with a file whose
 * package's workers do not name `files`, or whose path is not relative, fails the build, naming
 * the page and the playground.
 *
 * Outputs that run on Run or on change are produced; demand outputs, which
 * need the reader's selection, are not. An output that fails, or one of whose
 * steps takes longer than `timeoutMs`, is left out (and its workers started
 * again for the next).
 *
 *   node packages/build/precompute.ts <site-dir> <playgrounds-dir>
 */
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";
import { dedent } from "../core/dedent.ts";
import type { PackageClient, RemoteOptions } from "../conformance/index.ts";
import { type ChainPart, composeChain, dependencyOrder } from "../data/chain.ts";
import { type ItemsHtmlOptions, itemsToHtml } from "../data/items-html.ts";
import type { SiblingFile } from "../data/notes.ts";
import {
  applyItems,
  type ContextFile,
  type Item,
  isFilePath,
  PlaygroundError,
  workerFeatures,
} from "../protocol/index.ts";
import { Packages } from "./packages.ts";

export type Outputs = Record<string, Item[]>;

export interface PrecomputeOptions {
  /** The built playgrounds directory (`packages.playgrounds`): its index.json and packages. */
  playgrounds: string;
  /**
   * How long a package's workers may take to start, and each step of one output as on a page, in
   * ms (default 60 s).
   */
  timeoutMs?: number;
  /**
   * The remote every package's workers run through (`startPackage`'s `remote`), none in this
   * process: a worker with no browser variant runs only so.
   */
  remote?: RemoteOptions;
  /** Where to say what could not be computed (default `console.warn`). */
  warn?: (message: string) => void;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

/** The text an element's HTML holds, as `textContent` gives it (a template's text is not). */
export function textOf(html: string): string {
  return html
    .replace(/<template\b[\s\S]*?<\/template>/gi, "")
    .replace(/<[^>]*>/g, "")
    .replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (whole, name: string) => {
      if (name[0] === "#") {
        const code =
          name[1] === "x" || name[1] === "X"
            ? Number.parseInt(name.slice(2), 16)
            : Number.parseInt(name.slice(1), 10);
        // Outside Unicode, as in an HTML parser: U+FFFD (String.fromCodePoint would throw).
        return code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff)
          ? String.fromCodePoint(code)
          : "�";
      }
      return ENTITIES[name.toLowerCase()] ?? whole;
    });
}

/** Outputs as a template's text: JSON with nothing the HTML parser reads as markup. */
export function outputsTemplate(outputs: Outputs): string {
  const json = JSON.stringify(outputs)
    .replaceAll("<", "\\u003c")
    .replaceAll(">", "\\u003e")
    .replaceAll("&", "\\u0026");
  return `<template data-outputs>${json}</template>`;
}

/**
 * The static copy of each output (D86): `<div slot="output-<id>" class="pg-static-output">`, which
 * the pane's slot shows until the items arrive, so the playground does not grow when it mounts.
 * An output the page already has a copy of keeps it.
 */
function outputCopies(outputs: Outputs, inner: string, options: ItemsHtmlOptions): string {
  let copies = "";
  for (const [output, items] of Object.entries(outputs)) {
    const id = output.replace(/[^a-z0-9-]/g, "");
    if (new RegExp(`\\sslot\\s*=\\s*["']?output-${id}["'\\s>]`, "i").test(inner)) continue;
    copies += `<div slot="output-${id}" class="pg-static-output">${itemsToHtml(items, options)}</div>`;
  }
  return copies;
}

const ELEMENT = /<paidia-playground\b([^>]*)>([\s\S]*?)<\/paidia-playground>/gi;

/** A child template's text, as the element reads it (`data-prelude`, `data-setup`). */
function templateText(inner: string, role: string): string | undefined {
  const found = new RegExp(`<template\\s+data-${role}\\b[^>]*>([\\s\\S]*?)</template>`, "i").exec(
    inner,
  );
  return found ? dedent(textOf(found[1] ?? "")) || undefined : undefined;
}

/** What an element's document is made of, and the files beside its code. */
export interface ElementParts extends ChainPart {
  /** Its `<template data-file="<path>">` children, in order (D96). */
  files?: SiblingFile[];
}

/**
 * What an element's document is made of: its setup and prelude templates, its
 * code and the text after it, and the files beside it. The package's manifest
 * composes the document (`composeChain`, D49, D67, D152), as the element's
 * editor does.
 */
export function partsOf(inner: string): ElementParts {
  const setup = templateText(inner, "setup");
  const prelude = templateText(inner, "prelude");
  const after = templateText(inner, "after");
  const files = fileTemplates(inner);
  return {
    ...(setup ? { setup } : {}),
    ...(prelude ? { prelude } : {}),
    code: dedent(textOf(inner)),
    ...(after ? { after } : {}),
    ...(files.length > 0 ? { files } : {}),
  };
}

/** The `<template data-file="<path>">` children of an element: each a path and its text (D96). */
function fileTemplates(inner: string): SiblingFile[] {
  const found: SiblingFile[] = [];
  for (const m of inner.matchAll(
    /<template\s+data-file\s*=\s*"([^"]*)"[^>]*>([\s\S]*?)<\/template>/gi,
  ))
    found.push({ name: textOf(m[1] ?? ""), text: textOf(m[2] ?? "") });
  return found;
}

/** A playground the build cannot run as the page wrote it: the build fails with it. */
class PrecomputeError extends Error {
  override name = "PrecomputeError";
}
const attr = (attrs: string, name: string) =>
  new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i")
    .exec(attrs)
    ?.slice(1)
    .find((v) => v !== undefined);

/** A cell the playground builds on (`depends-on`, D92): its language as written, and its parts. */
export interface Used {
  language: string;
  parts: ElementParts;
}

/**
 * The page with each `<paidia-playground precompute>` given its outputs, by
 * `compute(language, parts, uses)`: the element's setup, prelude and code,
 * which the language's manifest composes into a document, after the documents
 * of the elements of the page that its `depends-on` names (`uses`, in
 * dependency order, each once; D92). Elements that have outputs already, or
 * for which `compute` gives none, stay as they are. An element whose
 * dependencies cannot be ordered (a cycle, an id no element has) stays as it
 * is, and `problem` hears why. `options` are for the copies (`itemsToHtml`): without its
 * `imageUrl`, an image of pixels is its `alt` there.
 */
export async function precomputePage(
  html: string,
  compute: (
    language: string,
    parts: ElementParts,
    uses: readonly Used[],
  ) => Promise<Outputs | undefined>,
  problem: (message: string) => void = () => {},
  options: ItemsHtmlOptions = {},
): Promise<string> {
  interface Cell {
    id: string | undefined;
    language: string | undefined;
    deps: string[];
    parts: ElementParts;
  }
  const cells = [...html.matchAll(ELEMENT)].map((match): [RegExpMatchArray, Cell] => {
    const [, attrs = "", inner = ""] = match;
    return [
      match,
      {
        id: attr(attrs, "id"),
        language: attr(attrs, "language"),
        deps: (attr(attrs, "depends-on") ?? "").split(/\s+/).filter(Boolean),
        parts: partsOf(inner),
      },
    ];
  });
  const byId = new Map<string, Cell>();
  for (const [, cell] of cells) if (cell.id !== undefined) byId.set(cell.id, cell);
  let out = "";
  let at = 0;
  for (const [match, cell] of cells) {
    const [whole, attrs = "", inner = ""] = match;
    const language = cell.language;
    if (
      !/\sprecompute(\s|=|$)/i.test(attrs) ||
      !language ||
      /<template\s+data-outputs/i.test(inner)
    )
      continue;
    const chain = dependencyOrder<Cell>(cell, (c) => c.deps.map((d) => byId.get(d) ?? d), {
      name: (c) => c.id ?? "this playground",
    });
    if ("failure" in chain) {
      problem(`precompute: ${chain.failure.message}`);
      continue;
    }
    const uses = chain.order.slice(0, -1).map((c) => ({
      language: c.language ?? language,
      parts: c.parts,
    }));
    let outputs: Outputs | undefined;
    try {
      outputs = await compute(language, cell.parts, uses);
    } catch (error) {
      if (error instanceof PrecomputeError)
        throw new PrecomputeError(
          `playground ${cell.id ? `"${cell.id}"` : "(no id)"}: ${error.message}`,
        );
      throw error;
    }
    if (!outputs || Object.keys(outputs).length === 0) continue;
    const start = match.index ?? 0;
    out +=
      html.slice(at, start + whole.length - "</paidia-playground>".length) +
      outputsTemplate(outputs) +
      outputCopies(outputs, inner, options);
    at = start + whole.length - "</paidia-playground>".length;
  }
  return out + html.slice(at);
}

let documents = 0;

/** Every Run and change output of `code` in `pkg`; throws if one timed out (the workers are then spent). */
async function outputsOf(
  pkg: PackageClient,
  code: string,
  timeoutMs: number,
  warn: (m: string) => void,
  firstLine: number,
  context: readonly ContextFile[],
): Promise<Outputs> {
  const { manifest } = pkg;
  const uri = pkg.open(code, {
    uri: `playground:///precompute/${++documents}${manifest.extensions[0] ?? ""}`,
  });
  const outputs: Outputs = {};
  try {
    for (const output of manifest.outputs) {
      const trigger = output.triggers.includes("run")
        ? "run"
        : output.triggers.includes("change")
          ? "change"
          : undefined;
      if (!trigger) continue;
      let items: Item[];
      try {
        ({ items } = await pkg.produce(
          {
            output: output.id,
            textDocument: { uri },
            trigger,
            ...(firstLine > 0 ? { firstLine } : {}),
            ...(context.length > 0 ? { context: [...context] } : {}),
          },
          { timeoutMs },
        ));
      } catch (error) {
        warn(`${manifest.id}: ${output.id}: ${String(error)}`);
        if (error instanceof PlaygroundError && error.code === "timeout") throw error;
        continue;
      }
      const shown = applyItems([], items);
      if (shown.length > 0) outputs[output.id] = shown;
    }
  } finally {
    pkg.notify("textDocument/didClose", { textDocument: { uri } });
  }
  return outputs;
}

/** Computes outputs by language, one package's workers each, kept until `close`. */
export class Precomputer {
  readonly #options: PrecomputeOptions & Required<Pick<PrecomputeOptions, "timeoutMs" | "warn">>;
  readonly #packages: Packages;
  /** Results by language and code: a block twice on a site is run once. */
  readonly #done = new Map<string, Promise<Outputs | undefined>>();

  constructor(options: PrecomputeOptions) {
    this.#options = { timeoutMs: 60_000, warn: (m) => console.warn(m), ...options };
    this.#packages = new Packages(this.#options);
  }

  /**
   * The outputs of a playground's parts in `language`, composed as its
   * manifest says, or undefined if the language is missing or fails.
   */
  compute(
    language: string,
    parts: ElementParts,
    uses: readonly Used[] = [],
  ): Promise<Outputs | undefined> {
    const key = `${language}\0${JSON.stringify([parts, uses])}`;
    let done = this.#done.get(key);
    if (!done) {
      done = this.#compute(language, parts, uses);
      this.#done.set(key, done);
    }
    return done;
  }

  async #compute(
    language: string,
    parts: ElementParts,
    uses: readonly Used[],
  ): Promise<Outputs | undefined> {
    const { timeoutMs, warn } = this.#options;
    const entry = await this.#packages.entry(language);
    if (!entry) {
      warn(`precompute: no package for ${language}`);
      return undefined;
    }
    // A cell builds only on cells of its own package (D92): an alias is the package.
    for (const used of uses) {
      const other = await this.#packages.entry(used.language);
      if (other?.id !== entry.id) {
        warn(`precompute: a ${used.language} cell cannot be used by a ${language} cell`);
        return undefined;
      }
    }
    for (const file of parts.files ?? [])
      if (!isFilePath(file.name))
        throw new PrecomputeError(
          `a file beside the code is named ${JSON.stringify(file.name)}, no relative path`,
        );
    try {
      const pkg = await this.#packages.start(entry);
      const takes = workerFeatures(pkg.initialized).includes("files");
      if (parts.files && !takes)
        throw new PrecomputeError(
          `it has files beside the code, and the workers of ${entry.id} do not name the feature "files"`,
        );
      const { text, firstLine } = composeChain([...uses.map((u) => u.parts), parts], pkg.manifest);
      // As the element sends them (D152): each file, then the text after the code.
      const context: ContextFile[] = takes
        ? [
            ...(parts.files ?? []).map((f) => ({ ...f, role: "file" as const })),
            ...(parts.after
              ? [{ name: "after", text: parts.after.replace(/\n$/, ""), role: "after" as const }]
              : []),
          ]
        : [];
      return await outputsOf(pkg, text, timeoutMs, warn, firstLine, context);
    } catch (error) {
      if (error instanceof PrecomputeError) throw error;
      warn(`precompute: ${entry.id}: ${String(error)}`);
      this.#packages.drop(entry.id);
      return undefined;
    }
  }

  async close(): Promise<void> {
    await this.#packages.close();
  }
}

/** Where the images of a site's copies are, from its root (D168). */
const IMAGES = "paidia-images";

/** Every `.html` file under `site`, `<paidia-playground precompute>` given its outputs. */
export async function precomputeSite(
  site: string,
  options: PrecomputeOptions,
): Promise<{ pages: number; playgrounds: number }> {
  const precomputer = new Precomputer(options);
  const written = new Set<string>();
  let pages = 0;
  let playgrounds = 0;
  try {
    const entries = await readdir(site, { recursive: true, withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith(".html")) continue;
      const file = join(entry.parentPath, entry.name);
      const html = await readFile(file, "utf8");
      if (!/<paidia-playground\b[^>]*\sprecompute/i.test(html)) continue;
      let filled = 0;
      /** The page's images, by file name: relative URLs, as the site's own base is not known here. */
      const images = new Map<string, Uint8Array>();
      const directory = relative(dirname(file), join(site, IMAGES)).split(sep).join("/");
      const imageUrl: ItemsHtmlOptions["imageUrl"] = ({ kind, base64 }) => {
        const bytes = Buffer.from(base64, "base64");
        const hash = createHash("sha256").update(bytes).digest("hex");
        const name = `${hash}.${kind.slice("image/".length)}`;
        images.set(name, bytes);
        return `${directory}/${name}`;
      };
      const next = await precomputePage(
        html,
        async (language, parts, uses) => {
          const outputs = await precomputer.compute(language, parts, uses);
          if (outputs) filled++;
          return outputs;
        },
        options.warn ?? ((m) => console.warn(m)),
        { imageUrl },
      ).catch((error: unknown) => {
        throw error instanceof PrecomputeError
          ? new PrecomputeError(`${file}: ${error.message}`)
          : error;
      });
      if (filled > 0) {
        for (const [name, bytes] of images) {
          if (written.has(name)) continue;
          await mkdir(join(site, IMAGES), { recursive: true });
          await writeFile(join(site, IMAGES, name), bytes);
          written.add(name);
        }
        await writeFile(file, next);
        pages++;
        playgrounds += filled;
      }
    }
  } finally {
    await precomputer.close();
  }
  return { pages, playgrounds };
}

if (import.meta.main) {
  const [site, playgrounds] = process.argv.slice(2);
  if (!site || !playgrounds) {
    console.error("usage: precompute.ts <site-dir> <playgrounds-dir>");
    process.exit(2);
  }
  const { pages, playgrounds: n } = await precomputeSite(site, { playgrounds });
  console.log(`precomputed ${n} playgrounds on ${pages} pages`);
}
