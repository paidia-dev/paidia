// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Cells that build on earlier cells (docs/plan.md D92). A cell lists the cells
 * it `depends-on`; its document is theirs, then its own:
 *
 *   document = [dependency documents, in dependency order, each once] + own document
 *
 * Each dependency's document is composed as its own (its setup, prelude, code
 * and hidden text after the code; the dependencies it has itself come before
 * it in the order) and closed by the manifest's terminator like a hidden part,
 * so a dependency's last phrase and the next text are never one phrase. A
 * cell's `after` follows its own code (`suffixOf`), never a later cell's. `dependencyOrder` orders the
 * cells and `composeChain` joins their documents. Both are pure, so the
 * editor, the build-time step, the conformance kit and the exercises harness
 * agree.
 */
import type { DocumentContext } from "../protocol/outputs.ts";
import {
  type ComposedText,
  composeDocument,
  type DocumentParts,
  type DocumentRules,
  prefixLayout,
} from "./prefix.ts";

/** One cell of a chain: its document's parts and the hidden text after its code (D152). */
export interface ChainPart extends DocumentParts {
  after?: string | undefined;
  /** An earlier cell of the same session, read and never run (D201): hidden, after the used cells. */
  reading?: boolean | undefined;
}

/** A chain's document: `composeDocument`'s, with where the dependencies' part ends. */
export interface ChainDocument extends ComposedText {
  /** The offset where the dependencies' documents end (0 without any). */
  usesEnd: number;
  /** The lines before the cell's own setup: the dependencies' documents and the cells read (D201), terminators included. */
  usesLines: number;
  /** The offset where the cell's code ends and its `after` text starts (the text's length without one). */
  codeEnd: number;
}

/**
 * What follows a cell's code in the document (D152): a line break, the manifest's terminator on a
 * line of its own if it has one, then the hidden `after` text and a line break; empty without one.
 * A trailing line break of `after` is not significant.
 */
export function suffixOf(after: string | undefined, terminator?: string): string {
  const text = after?.replace(/\n$/, "");
  return text ? `\n${terminator ? `${terminator}\n` : ""}${text}\n` : "";
}

/** A cell's own document: `composeDocument`'s, then its `after` text. */
function ownDocument(part: ChainPart, manifest?: DocumentRules): string {
  return (
    composeDocument(part, manifest).text + suffixOf(part.after, manifest?.document?.terminator)
  );
}

/**
 * The dependencies' documents of a chain (all of `parts` but the last), each as
 * it is composed on its own and without its last line break; the ones with no
 * text left out. This is what the editor folds (`Prefix.uses`).
 */
export function usedDocuments(parts: readonly ChainPart[], manifest?: DocumentRules): string[] {
  return documentsOf(parts, false, manifest);
}

/** The documents of the cells read (D201): the earlier cells of the session, as `usedDocuments` has them. */
export function readDocuments(parts: readonly ChainPart[], manifest?: DocumentRules): string[] {
  return documentsOf(parts, true, manifest);
}

function documentsOf(
  parts: readonly ChainPart[],
  reading: boolean,
  manifest?: DocumentRules,
): string[] {
  return parts
    .slice(0, -1)
    .filter((p) => (p.reading === true) === reading)
    .map((p) => ownDocument(p, manifest).replace(/\n$/, ""))
    .filter((text) => text !== "");
}

/**
 * The document of `parts`: the last is the cell itself, the ones before it
 * are its dependencies, already in order. A dependency with no text is left
 * out. With one part it is `composeDocument`'s.
 */
export function composeChain(parts: readonly ChainPart[], manifest?: DocumentRules): ChainDocument {
  const own = parts[parts.length - 1] ?? { code: "" };
  const terminator = manifest?.document?.terminator;
  const uses = usedDocuments(parts, manifest);
  const reads = readDocuments(parts, manifest);
  const layout = prefixLayout({ uses, reads, ...(terminator ? { terminator } : {}) });
  const doc = composeDocument(own, manifest);
  const codeEnd = layout.end + doc.text.length;
  return {
    text: layout.text + doc.text + suffixOf(own.after, terminator),
    firstLine: layout.usesLines + layout.readsLines + doc.firstLine,
    codeStart: layout.end + doc.codeStart,
    codeEnd,
    usesEnd: layout.usesEnd,
    usesLines: layout.usesLines + layout.readsLines,
  };
}

/** What goes with a composed document's text (D179): `files`, and where the reader's code is. */
export const contextFor = (
  { text, firstLine, codeStart, codeEnd = text.length }: ComposedText & { codeEnd?: number },
  files: DocumentContext["files"] = [],
): DocumentContext => ({
  firstLine,
  codeStart,
  afterLength: text.length - codeEnd,
  files: files.map(({ name, text }) => ({ name, text })),
});

/** Why a cell's dependencies cannot be ordered. */
export interface DependencyFailure {
  code: "dependency-cycle" | "dependency-language" | "dependency-missing";
  message: string;
  /** The names involved, in order. */
  names: string[];
}

/**
 * The cells `root` builds on and `root` itself, dependencies first, each once
 * (a depth-first walk in the order the dependencies are listed). `dependsOn`
 * gives a cell's dependencies: a cell, or the name of one that does not
 * exist (`dependency-missing`). A cycle fails with `dependency-cycle`; a
 * dependency whose `languageOf` differs from the root's (both known), with
 * `dependency-language`. `name` says how a cell is called in a message, and `quote` how a name that no cell has is written.
 */
export function dependencyOrder<T>(
  root: T,
  dependsOn: (cell: T) => readonly (T | string)[],
  options: {
    languageOf?: (cell: T) => string | undefined;
    name?: (cell: T) => string;
    quote?: (name: string) => string;
  } = {},
): { order: T[] } | { failure: DependencyFailure } {
  const { name = String, quote = (missing: string) => `"${missing}"` } = options;
  const order: T[] = [];
  const done = new Set<T>();
  const path: T[] = [];
  const language = options.languageOf?.(root);
  let failure: DependencyFailure | undefined;
  const fail = (code: DependencyFailure["code"], message: string, names: string[]) => {
    failure ??= { code, message, names };
  };
  const visit = (cell: T): void => {
    if (failure || done.has(cell)) return;
    const at = path.indexOf(cell);
    if (at >= 0) {
      const names = [...path.slice(at), cell].map(name);
      fail("dependency-cycle", `cells depend on each other: ${names.join(" -> ")}`, names);
      return;
    }
    path.push(cell);
    for (const dep of dependsOn(cell)) {
      if (typeof dep === "string") {
        fail(
          "dependency-missing",
          `${name(cell)} depends on ${quote(dep)}, which is not a cell here`,
          [name(cell), dep],
        );
        break;
      }
      const other = options.languageOf?.(dep);
      if (language !== undefined && other !== undefined && other !== language) {
        fail(
          "dependency-language",
          `${name(dep)} is written in ${other} and ${name(root)} in ${language}: a cell builds only on cells of its own language`,
          [name(dep), name(root)],
        );
        break;
      }
      visit(dep);
    }
    path.pop();
    if (!failure) {
      done.add(cell);
      order.push(cell);
    }
  };
  visit(root);
  return failure ? { failure } : { order };
}
