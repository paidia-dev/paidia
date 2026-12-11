/**
 * Outputs computed at build time (docs/plan.md D41): for each
 * `<paidia-playground precompute>` in a built site's HTML, runs its code once
 * under Node.js, with the package's own workers (the conformance kit's
 * host), and writes the outputs into the element as
 * `<template data-outputs>{ "<output>": [items…] }</template>` and a static copy
 * of each in a slotted `<div class="pg-static-output">`, as `renderStatic` writes it (D86), so
 * the box does not grow when the element mounts. The element shows them as seeded outputs at once, before any engine downloads; a
 * reader's Run replaces them. Nothing runs in the reader's browser by itself
 * (D5).
 *
 * An element's `depends-on` names elements of the same page (by `id`) whose
 * documents come before its own, as in the editor (`composeChain`, D92).
 *
 * Outputs that run on Run or on change are produced; demand outputs, which
 * need the reader's selection, are not. An output that fails or takes longer
 * than `timeoutMs` is left out (and its workers started again for the next).
 *
 *   node packages/build/precompute.ts <site-dir> <playgrounds-dir>
 */
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startNodeWorker, type NodeWorker } from "../conformance/node-host.ts";
import { materialize } from "./blobs.ts";
import { dedent } from "../core/dedent.ts";
import { Client, Router } from "../conformance/index.ts";
import { composeChain, dependencyOrder } from "../data/chain.ts";
import { itemsToHtml } from "../data/items-html.ts";
import type { DocumentParts } from "../data/prefix.ts";
import {
  applyItems,
  checkItem,
  formatIssues,
  type Item,
  KINDS,
  type Manifest,
  METHODS,
  manifestSchema,
  type ProduceResult,
  validate,
} from "../protocol/index.ts";

export type Outputs = Record<string, Item[]>;

export interface PrecomputeOptions {
  /** The built playgrounds directory (`packages.playgrounds`): its index.json and packages. */
  playgrounds: string;
  /** How long one output may take (default 60 s). */
  timeoutMs?: number;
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
function outputCopies(outputs: Outputs, inner: string): string {
  let copies = "";
  for (const [output, items] of Object.entries(outputs)) {
    const id = output.replace(/[^a-z0-9-]/g, "");
    if (new RegExp(`\\sslot\\s*=\\s*["']?output-${id}["'\\s>]`, "i").test(inner)) continue;
    copies += `<div slot="output-${id}" class="pg-static-output">${itemsToHtml(items)}</div>`;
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

/**
 * What an element's document is made of: its setup and prelude templates, and
 * its code. The package's manifest composes them (`composeDocument`, D49,
 * D67), as the element's editor does.
 */
export function partsOf(inner: string): DocumentParts {
  const setup = templateText(inner, "setup");
  const prelude = templateText(inner, "prelude");
  return {
    ...(setup ? { setup } : {}),
    ...(prelude ? { prelude } : {}),
    code: dedent(textOf(inner)),
  };
}
const attr = (attrs: string, name: string) =>
  new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i")
    .exec(attrs)
    ?.slice(1)
    .find((v) => v !== undefined);

/** A cell the playground builds on (`depends-on`, D92): its language as written, and its parts. */
export interface Used {
  language: string;
  parts: DocumentParts;
}

/**
 * The page with each `<paidia-playground precompute>` given its outputs, by
 * `compute(language, parts, uses)`: the element's setup, prelude and code,
 * which the language's manifest composes into a document, after the documents
 * of the elements of the page that its `depends-on` names (`uses`, in
 * dependency order, each once; D92). Elements that have outputs already, or
 * for which `compute` gives none, stay as they are. An element whose
 * dependencies cannot be ordered (a cycle, an id no element has) stays as it
 * is, and `problem` hears why.
 */
export async function precomputePage(
  html: string,
  compute: (
    language: string,
    parts: DocumentParts,
    uses: readonly Used[],
  ) => Promise<Outputs | undefined>,
  problem: (message: string) => void = () => {},
): Promise<string> {
  interface Cell {
    id: string | undefined;
    language: string | undefined;
    deps: string[];
    parts: DocumentParts;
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
    const outputs = await compute(language, cell.parts, uses);
    if (!outputs || Object.keys(outputs).length === 0) continue;
    const start = match.index ?? 0;
    out +=
      html.slice(at, start + whole.length - "</paidia-playground>".length) +
      outputsTemplate(outputs) +
      outputCopies(outputs, inner);
    at = start + whole.length - "</paidia-playground>".length;
  }
  return out + html.slice(at);
}

interface Entry {
  id: string;
  aliases: string[];
  path: string;
}

/** One package's workers under Node, kept for every block of that language. */
class Session {
  #next = 0;
  readonly manifest: Manifest;
  readonly client: Client;
  readonly workers: NodeWorker[];
  readonly streamed: Map<string | number, Item[]>;

  private constructor(
    manifest: Manifest,
    client: Client,
    workers: NodeWorker[],
    streamed: Map<string | number, Item[]>,
  ) {
    this.manifest = manifest;
    this.client = client;
    this.workers = workers;
    this.streamed = streamed;
  }

  static async start(dir: string, timeoutMs: number): Promise<Session> {
    const result = validate(
      manifestSchema,
      JSON.parse(await readFile(join(dir, "manifest.json"), "utf8")),
    );
    if (!result.ok) throw new Error(formatIssues(result.issues));
    const manifest = result.value;
    const workers: NodeWorker[] = [];
    const routed = [];
    try {
      for (const worker of manifest.workers) {
        let started: NodeWorker | undefined;
        let failure: unknown;
        // The first variant that starts here, as a browser takes the first its probes allow.
        for (const variant of worker.variants) {
          const node = startNodeWorker(dir, variant);
          try {
            await node.ready;
            started = node;
            break;
          } catch (error) {
            failure = error;
            await node.terminate();
          }
        }
        if (!started)
          throw new Error(`worker ${worker.id}: no variant starts (${String(failure)})`);
        workers.push(started);
        routed.push({ id: worker.id, serves: worker.serves, channel: started.channel });
      }
    } catch (error) {
      await Promise.all(workers.map((w) => w.terminate()));
      throw error;
    }
    const client = new Client(new Router(routed));
    const streamed = new Map<string | number, Item[]>();
    client.onNotification(METHODS.items, (p) => {
      const params = p as { request?: string | number; items?: unknown[] };
      if (params.request === undefined) return;
      const list = streamed.get(params.request) ?? [];
      for (const raw of params.items ?? []) {
        const item = checkItem(raw);
        if (typeof item !== "string") list.push(item);
      }
      streamed.set(params.request, list);
    });
    const session = new Session(manifest, client, workers, streamed);
    try {
      await client.request(
        "initialize",
        {
          processId: null,
          rootUri: null,
          capabilities: {
            experimental: { playground: { version: 1, kinds: Object.keys(KINDS) } },
          },
        },
        { timeoutMs },
      ).result;
    } catch (error) {
      await session.close();
      throw error;
    }
    client.notify("initialized", {});
    return session;
  }

  /** Every Run and change output of `code`; throws if one timed out (the session is then spent). */
  async outputs(
    code: string,
    timeoutMs: number,
    warn: (m: string) => void,
    firstLine = 0,
  ): Promise<Outputs> {
    const uri = `playground:///precompute/${++this.#next}${this.manifest.extensions[0] ?? ""}`;
    this.client.notify("textDocument/didOpen", {
      textDocument: {
        uri,
        languageId: this.manifest.languageId ?? this.manifest.id,
        version: 1,
        text: code,
      },
    });
    const outputs: Outputs = {};
    try {
      for (const output of this.manifest.outputs) {
        const trigger = output.triggers.includes("run")
          ? "run"
          : output.triggers.includes("change")
            ? "change"
            : undefined;
        if (!trigger) continue;
        const pending = this.client.request<ProduceResult>(
          METHODS.produce,
          {
            output: output.id,
            textDocument: { uri },
            trigger,
            ...(firstLine > 0 ? { firstLine } : {}),
          },
          { timeoutMs },
        );
        let result: ProduceResult;
        try {
          result = await pending.result;
        } catch (error) {
          this.streamed.delete(pending.id);
          warn(`${this.manifest.id}: ${output.id}: ${String(error)}`);
          if (/took longer/.test(String(error))) throw error;
          continue;
        }
        const items = [...(this.streamed.get(pending.id) ?? [])];
        this.streamed.delete(pending.id);
        for (const raw of result.items ?? []) {
          const item = checkItem(raw);
          if (typeof item !== "string") items.push(item);
        }
        const shown = applyItems([], items);
        if (shown.length > 0) outputs[output.id] = shown;
      }
    } finally {
      this.client.notify("textDocument/didClose", { textDocument: { uri } });
    }
    return outputs;
  }

  async close(): Promise<void> {
    this.client.close();
    await Promise.all(this.workers.map((w) => w.terminate()));
  }
}

/** Computes outputs by language, one session per package, sessions kept until `close`. */
export class Precomputer {
  readonly #options: Required<PrecomputeOptions>;
  #index: Promise<Entry[]> | undefined;
  readonly #sessions = new Map<string, Promise<Session>>();
  /** Packages unpacked from `blobs/` for the workers (D68), removed by `close`. */
  readonly #unpacked: string[] = [];
  /** Results by language and code: a block twice on a site is run once. */
  readonly #done = new Map<string, Promise<Outputs | undefined>>();

  constructor(options: PrecomputeOptions) {
    this.#options = { timeoutMs: 60_000, warn: (m) => console.warn(m), ...options };
  }

  /** The package's directory with its worker files in place: the package's own, or unpacked from `blobs/`. */
  async #directory(entry: Entry): Promise<string> {
    const { playgrounds } = this.#options;
    const index = JSON.parse(await readFile(join(playgrounds, "index.json"), "utf8")) as {
      blobs?: string;
    };
    if (index.blobs === undefined) return join(playgrounds, entry.path);
    const target = await mkdtemp(join(tmpdir(), "paidia-package-"));
    this.#unpacked.push(target);
    await materialize(playgrounds, entry.path, target);
    return target;
  }

  async #entry(language: string): Promise<Entry | undefined> {
    this.#index ??= readFile(join(this.#options.playgrounds, "index.json"), "utf8").then(
      (text) => (JSON.parse(text) as { packages: Entry[] }).packages,
    );
    return (await this.#index).find((p) => p.id === language || p.aliases.includes(language));
  }

  /**
   * The outputs of a playground's parts in `language`, composed as its
   * manifest says, or undefined if the language is missing or fails.
   */
  compute(
    language: string,
    parts: DocumentParts,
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
    parts: DocumentParts,
    uses: readonly Used[],
  ): Promise<Outputs | undefined> {
    const { timeoutMs, warn } = this.#options;
    const entry = await this.#entry(language);
    if (!entry) {
      warn(`precompute: no package for ${language}`);
      return undefined;
    }
    // A cell builds only on cells of its own package (D92): an alias is the package.
    for (const used of uses) {
      const other = await this.#entry(used.language);
      if (other?.id !== entry.id) {
        warn(`precompute: a ${used.language} cell cannot be used by a ${language} cell`);
        return undefined;
      }
    }
    let session = this.#sessions.get(entry.id);
    if (!session) {
      session = this.#directory(entry).then((dir) => Session.start(dir, timeoutMs));
      this.#sessions.set(entry.id, session);
    }
    try {
      const ready = await session;
      const { text, firstLine } = composeChain(
        [...uses.map((u) => u.parts), parts],
        ready.manifest,
      );
      return await ready.outputs(text, timeoutMs, warn, firstLine);
    } catch (error) {
      warn(`precompute: ${entry.id}: ${String(error)}`);
      // A session that failed or timed out is not used again.
      this.#sessions.delete(entry.id);
      void session.then((s) => s.close()).catch(() => {});
      return undefined;
    }
  }

  async close(): Promise<void> {
    const sessions = [...this.#sessions.values()];
    this.#sessions.clear();
    await Promise.all(sessions.map((s) => s.then((x) => x.close()).catch(() => {})));
    for (const dir of this.#unpacked.splice(0)) await rm(dir, { recursive: true, force: true });
  }
}

/** Every `.html` file under `site`, `<paidia-playground precompute>` given its outputs. */
export async function precomputeSite(
  site: string,
  options: PrecomputeOptions,
): Promise<{ pages: number; playgrounds: number }> {
  const precomputer = new Precomputer(options);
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
      const next = await precomputePage(
        html,
        async (language, parts, uses) => {
          const outputs = await precomputer.compute(language, parts, uses);
          if (outputs) filled++;
          return outputs;
        },
        options.warn ?? ((m) => console.warn(m)),
      );
      if (filled > 0) {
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
