// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Cells that build on earlier cells (docs/plan.md D92). A cell lists the cells
 * it `depends-on`; its document is theirs, then its own:
 *
 *   document = [dependency documents, in dependency order, each once] + own document
 *
 * Each dependency's document is composed as its own (its setup, prelude and
 * code; the dependencies it has itself come before it in the order) and closed
 * by the manifest's terminator like a hidden part, so a dependency's last
 * phrase and the next text are never one phrase. `dependencyOrder` orders the
 * cells and `composeChain` joins their documents. Both are pure, so the
 * editor, the build-time step, the conformance kit and the exercises harness
 * agree.
 */
import {
  type ComposedDocument,
  composeDocument,
  type DocumentParts,
  type DocumentRules,
  prefixLayout,
} from "./prefix.ts";

/** A chain's document: `composeDocument`'s, with where the dependencies' part ends. */
export interface ChainDocument extends ComposedDocument {
  /** The offset where the dependencies' documents end and the cell's own start (0 without any). */
  usesEnd: number;
  /** The lines the dependencies' documents take, terminators included. */
  usesLines: number;
}

/**
 * The dependencies' documents of a chain (all of `parts` but the last), each as
 * it is composed on its own and without its last line break; the ones with no
 * text left out. This is what the editor folds (`Prefix.uses`).
 */
export function usedDocuments(parts: readonly DocumentParts[], manifest?: DocumentRules): string[] {
  return parts
    .slice(0, -1)
    .map((p) => composeDocument(p, manifest).text.replace(/\n$/, ""))
    .filter((text) => text !== "");
}

/**
 * The document of `parts`: the last is the cell itself, the ones before it
 * are its dependencies, already in order. A dependency with no text is left
 * out. With one part it is `composeDocument`'s.
 */
export function composeChain(
  parts: readonly DocumentParts[],
  manifest?: DocumentRules,
): ChainDocument {
  const own = parts[parts.length - 1] ?? { code: "" };
  const terminator = manifest?.document?.terminator;
  const uses = usedDocuments(parts, manifest);
  const layout = prefixLayout({ uses, ...(terminator ? { terminator } : {}) });
  const doc = composeDocument(own, manifest);
  return {
    text: layout.text + doc.text,
    firstLine: layout.usesLines + doc.firstLine,
    codeStart: layout.end + doc.codeStart,
    usesEnd: layout.end,
    usesLines: layout.usesLines,
  };
}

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
 * `dependency-language`. `name` says how a cell is called in a message.
 */
export function dependencyOrder<T>(
  root: T,
  dependsOn: (cell: T) => readonly (T | string)[],
  options: { languageOf?: (cell: T) => string | undefined; name?: (cell: T) => string } = {},
): { order: T[] } | { failure: DependencyFailure } {
  const name = options.name ?? String;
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
        fail("dependency-missing", `${name(cell)} depends on "${dep}", which is not a cell here`, [
          name(cell),
          dep,
        ]);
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
