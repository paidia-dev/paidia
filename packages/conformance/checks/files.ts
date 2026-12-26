/**
 * The files beside the code in the conformance kit: an example as a host sends it, and the checks.
 * A package whose runs read them, and whose server marks no code as wrong for using one, says so
 * (`readsFiles`, D237) and shows it with an example. If the server reads them, the option
 * `documentContext` proves it; one that proves it says it.
 *
 * Two are of `playground/documentContext` (docs/plan.md D179, docs/protocol.md §4.2), by which a
 * worker is told, with the document, the files beside the reader's code and where that code is:
 *
 * - a run of a document told with a file and with hidden text after the code answers as it does
 *   without them: a result whose items its output declares. One output, once;
 * - the server reports no error for code that uses a file beside it, after hidden lines, and one
 *   while the file is not there. The package gives the code.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { contextFor } from "../../data/chain.ts";
import { composeDocument } from "../../data/prefix.ts";
import {
  type DocumentContext,
  filePath,
  type Item,
  itemsToText,
  type Manifest,
  type OutputDecl,
  pathClash,
  type ProduceResult,
  type Trigger,
} from "../../protocol/index.ts";
import type { Alone } from "./together.ts";
import { array, type Infer, object, optional, refine, string } from "../../protocol/schema.ts";

/** An example as a host sends it. */
export type ExampleSent = Awaited<ReturnType<typeof exampleSent>>;

export async function exampleSent(
  dir: string,
  manifest: Manifest,
  example: Manifest["examples"][number],
  /** Code in place of the example's own. */
  given?: string,
) {
  const read = (path: string) => readFile(join(dir, path), "utf8");
  const part = async (path: string | undefined) => (path === undefined ? undefined : read(path));
  const [code, setup, prelude, tests, files] = await Promise.all([
    given ?? read(example.path),
    part(example.setup),
    part(example.prelude),
    part(example.tests),
    Promise.all(
      (example.files ?? []).map(async (f) => ({ name: f.path, text: await read(f.source) })),
    ),
  ]);
  const doc = composeDocument({ setup, prelude, code }, manifest);
  return {
    /** The document it composes: hidden parts first. */
    doc,
    /** What goes with each run: its tests. */
    given: tests === undefined ? {} : { tests },
    /** What goes with the document's text. */
    beside: contextFor(doc, files),
  };
}

export interface FilesCheck {
  readonly manifest: Manifest;
  /** The kit's sample document, and what goes with it. */
  readonly doc: { readonly text: string };
  readonly beside: DocumentContext;
  /**
   * Produces `output` as a host would ask, on `text` told with `beside`, and notes `check` as passed
   * or failed.
   */
  readonly answer: (
    check: string,
    output: OutputDecl,
    trigger: Trigger,
    text: string,
    beside: DocumentContext,
  ) => Promise<void>;
}

/** Checks that a package that reads files has an example with one, whose run the kit then judges. */
export function checkReadsFiles(
  { readsFiles, examples }: Manifest,
  note: (ok: boolean, message?: string) => void,
): void {
  if (readsFiles && !examples.some((e) => (e.files ?? []).length > 0))
    note(
      false,
      "the manifest says `readsFiles`, and no example has `files`: add one that uses a file",
    );
}

/** Checks a run with files: the output that runs on Run (or the first), once. */
export async function checkFiles(check: FilesCheck): Promise<void> {
  const { manifest, doc, beside, answer } = check;
  const output = manifest.outputs.find((o) => o.triggers.includes("run")) ?? manifest.outputs[0];
  if (!output) return;
  const file = { name: `conformance/lib${manifest.extensions[0] ?? ""}`, text: "\n" };
  // The hidden text after the code is an empty line: a program in any language.
  await answer(
    `${output.id} with files`,
    output,
    output.triggers[0] as Trigger,
    `${doc.text}\n\n`,
    { ...beside, afterLength: 2, files: [...beside.files, file] },
  );
}

/** How a run gets a text otherwise than as a document that was opened with it. */
export interface TextWay {
  /** The check's name after the output's: "on a text sent with the run". */
  readonly name: string;
  /** What a worker that gives something else is to do. */
  readonly advice: string;
}

/**
 * A text of its own (docs/protocol.md §5.2): the open document is empty, so an output that reads that one
 * gives another answer than for the example.
 */
export const OWN_TEXT: TextWay = {
  name: "on a text sent with the run",
  advice: "it runs textDocument.text where a run has one, not the open document",
};

/** A text put together by a change as a range (`./changes.ts`). */
export const RANGED: TextWay = {
  name: "after a change with a range",
  advice:
    "its worker asks for incremental sync (`textDocumentSync`), so the `text` of a change with a `range` replaces that range alone",
};

export interface TextWayCheck {
  readonly way: TextWay;
  /** What the kit's runs of every example gave. */
  readonly alone: readonly Alone[];
  /** Asks again for what `one` gave: with its text given in this `way`, or as its document. None: it cannot be given so. */
  readonly answer: (
    one: Alone,
    way: boolean,
  ) => Promise<{ status: ProduceResult["status"]; items: readonly Item[] } | undefined>;
  readonly note: (check: string, ok: boolean, message?: string) => void;
}

/**
 * Checks that each output gives the same for a text whichever way it got it, on the first example that
 * prints something. One that gives another answer each time is not judged. Whether any was given a text in that way.
 */
export async function checkTextWay({ way, alone, answer, note }: TextWayCheck): Promise<boolean> {
  const seen = new Set<string>();
  const said = ({ status, items }: { status: string; items: readonly Item[] }) =>
    `${status}: ${itemsToText([...items])}`;
  for (const one of alone) {
    const { output, trigger } = one.params;
    if (trigger !== "run" || seen.has(output) || itemsToText([...one.items]) === "") continue;
    const check = `${output} ${way.name}`;
    try {
      const given = await answer(one, true);
      if (!given) continue;
      seen.add(output);
      const got = said(given);
      const again = got === said(one) ? undefined : await answer(one, false);
      if (!again) note(check, true);
      else if (said(again) !== said(one))
        note(check, true, `not judged: ${one.of} gives something else each time`);
      else
        note(
          check,
          false,
          `gave ${JSON.stringify(got)}, and ${JSON.stringify(said(one))} for the same text as a document: ${way.advice}`,
        );
    } catch (error) {
      seen.add(output);
      note(check, false, String(error));
    }
  }
  return seen.size > 0;
}

/** Code that uses `files`, after its hidden parts: what a package gives the check below. */
export const contextProbe = object(
  {
    text: string(),
    // Named as a host sends them (`METHOD.documentContext`).
    files: refine(array(object({ name: filePath, text: string() }, { strict: true })), (files) =>
      pathClash(files.map(({ name }) => name)),
    ),
    setup: optional(string()),
    prelude: optional(string()),
  },
  { strict: true },
);
export type ContextProbe = Infer<typeof contextProbe>;

/** An error of the server in a document: its line, from 0, and its words. */
export interface ServerError {
  line: number;
  message: string;
}

/**
 * Checks what the server makes of the files, on one document that is told three times with the
 * same text, as a host does when a file changes: with another file, whose text is `broken`, in place
 * of those of `probe` the server reports an error, with them none, and with no file one again. None
 * is in a hidden line. `errorsOf` tells the document and gives the errors.
 */
export async function checkContext(
  manifest: Manifest,
  probe: ContextProbe | undefined,
  broken: string,
  errorsOf: (text: string, beside: DocumentContext) => Promise<ServerError[]>,
  note: (ok: boolean, message?: string) => void,
): Promise<void> {
  if (!probe)
    return manifest.readsFiles
      ? note(
          true,
          "not proved: the manifest says `readsFiles`; if the language server reads the files, give the option `documentContext`, code that uses one",
        )
      : note(true, "skipped: the language works on one file (no `readsFiles` in the manifest)");
  if (!manifest.readsFiles)
    return note(
      false,
      "the option `documentContext` says that the language reads files, and the manifest does not: say `readsFiles: true`",
    );
  const { text: code, files, setup, prelude } = probe;
  const doc = composeDocument({ setup, prelude, code }, manifest);
  const other = { name: `conformance/other${manifest.extensions[0] ?? ""}`, text: broken };
  const told: [string, ContextProbe["files"]][] = [
    ["before the files are there", [other]],
    ["with the files", files],
    ["after the files went", []],
  ];
  for (const [when, given] of told) {
    let why: string | undefined;
    try {
      const errors = await errorsOf(doc.text, contextFor(doc, given));
      const said = errors.map((e) => `line ${e.line + 1}: ${e.message}`).join("; ");
      if (given === files) why = said || undefined;
      else if (errors.length === 0) why = "no error for code that uses them";
      else if (errors.some((e) => e.line < doc.firstLine)) why = `one in a hidden line: ${said}`;
    } catch (error) {
      why = String(error);
    }
    if (why !== undefined) return note(false, `${when}: ${why}`);
  }
  note(true);
}
