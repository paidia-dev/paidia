/**
 * The files beside the code in the conformance kit: an example as a host sends it, and two checks.
 *
 * Both are of the feature `documentContext` (docs/plan.md D179, docs/protocol.md §4.2), by which a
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
import type {
  ContextFile,
  DocumentContext,
  Manifest,
  OutputDecl,
  Trigger,
} from "../../protocol/index.ts";
import { array, type Infer, object, optional, string } from "../../protocol/schema.ts";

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
  const context: ContextFile[] = [
    ...(tests === undefined
      ? []
      : [{ name: `tests${manifest.extensions[0] ?? ""}`, text: tests, role: "tests" as const }]),
  ];
  return {
    /** The document it composes: hidden parts first. */
    doc,
    /** What goes with each run: its tests. */
    hidden: {
      ...(doc.firstLine ? { firstLine: doc.firstLine } : {}),
      ...(context.length > 0 ? { context } : {}),
    },
    /** What goes with the document's text. */
    beside: contextFor(doc, files),
  };
}

export interface FilesCheck {
  readonly manifest: Manifest;
  /** The features the worker named at `initialize`. */
  readonly named: readonly string[];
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

/** Checks a run with files if a worker takes them: the output that runs on Run (or the first), once. */
export async function checkFiles(check: FilesCheck): Promise<void> {
  const { manifest, named, doc, beside, answer } = check;
  if (!named.includes("documentContext")) return;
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

/** Code that uses `files`, after its hidden parts: what a package gives the check below. */
export const contextProbe = object(
  {
    text: string(),
    files: array(object({ name: string(), text: string() }, { strict: true })),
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
 * Checks `documentContext` if the worker names it, on one document that is told three times with the
 * same text, as a host does when a file changes: with another file, whose text is `broken`, in place
 * of those of `probe` the server reports an error, with them none, and with no file one again. None
 * is in a hidden line. `errorsOf` tells the document and gives the errors.
 */
export async function checkContext(
  manifest: Manifest,
  named: readonly string[],
  probe: ContextProbe | undefined,
  broken: string,
  errorsOf: (text: string, beside: DocumentContext) => Promise<ServerError[]>,
  note: (ok: boolean, message?: string) => void,
): Promise<void> {
  if (!named.includes("documentContext")) {
    if (probe) note(false, "no worker names the feature documentContext");
    return;
  }
  if (!probe)
    return note(true, "skipped: the package gives no code that uses a file (`documentContext`)");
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
