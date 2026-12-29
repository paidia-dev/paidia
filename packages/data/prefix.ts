// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * A playground's document (docs/plan.md D49, D67): the text the language
 * package sees is the hidden setup, the prelude, then the reader's code, so
 * that its editor features know what the hidden parts define. Both are
 * folded, and shown on request (D242). Neither is the
 * reader's: the editor keeps them read-only, and the code a page reads,
 * stores or shares excludes them.
 *
 *   document = setup + "\n" + [terminator + "\n"] + prelude + "\n" + [terminator + "\n"] + code
 *
 * Each part only if given. The terminator is the manifest's
 * `document.terminator` (OCaml's `;;`): a line of its own that closes a
 * hidden part, so that a hidden definition and the reader's first
 * expression are never one phrase. `composeDocument` is the one place this
 * is written: the editor, the build-time step, the conformance kit and the
 * exercises harness all call it, so their line numbers agree.
 */

export interface Prefix {
  /**
   * The documents of the cells this one builds on (D92, `composeChain`), in order, each
   * closed by the terminator: before the setup, folded like the prelude.
   */
  uses?: readonly string[];
  /**
   * The documents of the earlier cells of the same session (D201), in order, each closed by the
   * terminator: after `uses`, before the setup, never shown. The language server reads them; no
   * run sends them.
   */
  reads?: readonly string[];
  /** Before the prelude, folded with it; the line that unfolds them says that hidden code runs first. */
  setup?: string;
  /** Before the code, folded; the reader may unfold it. */
  prelude?: string;
  /** The manifest's `document.terminator`: closes each hidden part, on a line of its own. */
  terminator?: string;
}

export interface PrefixLayout {
  /** The prefix's text: each part, its terminator line if any, and a line break after each. */
  text: string;
  /** Where the used cells' documents end and the hidden part starts (0 without any). */
  usesEnd: number;
  /** Where the cells read, which nothing shows, end and the setup starts (`usesEnd` without one). */
  readsEnd: number;
  /** Where the hidden part, the cells read and the setup, ends and the prelude starts (`usesEnd` without one). */
  setupEnd: number;
  /** Where the code starts (the prefix's length). */
  end: number;
  /** Lines the used cells' documents take, their terminators included. */
  usesLines: number;
  /** Lines the cells read take, their terminators included. */
  readsLines: number;
  /** Lines the setup takes, its terminator included. */
  setupLines: number;
  /** Lines the prelude takes, its terminator included. */
  preludeLines: number;
}

const lines = (text: string) => text.split("\n").length;

/** One hidden part as lines: the part, then the terminator on a line of its own. */
function part(text: string | undefined, terminator: string | undefined): string {
  if (!text) return "";
  return `${text}\n${terminator ? `${terminator}\n` : ""}`;
}

/** The prefix's text and where its parts end. An empty part is left out. */
export function prefixLayout(prefix: Prefix = {}): PrefixLayout {
  const uses = (prefix.uses ?? []).map((u) => part(u, prefix.terminator)).join("");
  const reads = (prefix.reads ?? []).map((u) => part(u, prefix.terminator)).join("");
  const setup = part(prefix.setup, prefix.terminator);
  const prelude = part(prefix.prelude, prefix.terminator);
  const hidden = uses.length + reads.length + setup.length;
  return {
    text: uses + reads + setup + prelude,
    usesEnd: uses.length,
    readsEnd: uses.length + reads.length,
    setupEnd: hidden,
    end: hidden + prelude.length,
    usesLines: uses === "" ? 0 : lines(uses) - 1,
    readsLines: reads === "" ? 0 : lines(reads) - 1,
    setupLines: setup === "" ? 0 : lines(setup) - 1,
    preludeLines: prelude === "" ? 0 : lines(prelude) - 1,
  };
}

/** The document a package sees for `code` after `prefix`. */
export function withPrefix(prefix: Prefix | undefined, code: string): string {
  return prefixLayout(prefix).text + code;
}

/** What a playground's document is made of. */
export interface DocumentParts {
  setup?: string | undefined;
  prelude?: string | undefined;
  code: string;
}

/** The manifest's say in the document: only `document.terminator` matters. */
export interface DocumentRules {
  document?: { terminator?: string | undefined } | undefined;
}

export interface ComposedText {
  /** What the package sees: `didOpen`'s text. */
  text: string;
  /** The document's line (from 0) where the reader's code starts: `produce`'s `firstLine`. */
  firstLine: number;
  /** The offset where the reader's code starts. */
  codeStart: number;
}

/**
 * The document for a playground's parts, honouring the manifest's
 * `document.terminator`. A hidden part's last line break is not significant:
 * one is written after each part.
 */
export function composeDocument(parts: DocumentParts, manifest?: DocumentRules): ComposedText {
  const terminator = manifest?.document?.terminator;
  const layout = prefixLayout({
    ...(parts.setup ? { setup: parts.setup.replace(/\n$/, "") } : {}),
    ...(parts.prelude ? { prelude: parts.prelude.replace(/\n$/, "") } : {}),
    ...(terminator ? { terminator } : {}),
  });
  return {
    text: layout.text + parts.code,
    firstLine: layout.setupLines + layout.preludeLines,
    codeStart: layout.end,
  };
}

/** A file beside the code that another playground makes, as a document's hash counts it. */
export interface MadeFile {
  readonly name: string;
  readonly text: string;
  readonly made?: "new" | "old" | undefined;
}

/** Of the files beside the code those that another playground makes. */
export const madeOf = <T extends Partial<MadeFile>>(files: readonly T[] = []): T[] =>
  files.filter((file) => file.made !== undefined);

/**
 * A short hash of a document's text, to tell whether an output was made from
 * the document now in the playground (hidden parts included). Not
 * cryptographic: 53 bits (cyrb53), the same in every runtime, synchronous. It decides nothing about
 * trust: anyone can make a text with a given hash.
 *
 * `files`: those beside the code that another playground makes (D262), which change as the reader works; with
 * none the hash is the text's. `old`: what the file was made of has changed since.
 */
export function documentHash(text: string, files: readonly MadeFile[] = []): string {
  const all =
    files.length === 0
      ? text
      : JSON.stringify([text, ...files.map((f) => [f.name, f.text, f.made === "old"])]);
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < all.length; i++) {
    const c = all.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, "0");
}
