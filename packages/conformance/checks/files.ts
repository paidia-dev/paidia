/**
 * The files beside the code in the conformance kit: an example as a host sends it, and two checks.
 *
 * - The worker feature `files` (docs/plan.md D96, docs/protocol.md §5.2): a worker that names it is
 *   sent, with a run, a file beside the reader's code (the role `file`, its name a relative path) and
 *   the hidden text after the code (the role `after`), as a host sends them. The worker answers as it
 *   does without them: a result whose items its output declares. One output, once.
 * - The feature `documentContext` (D179, §4.2): the server of a package that names it reports no
 *   error for code that uses a file beside it, after hidden lines, and one while the file is not
 *   there. The package gives the code.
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
  named: readonly string[],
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
    ...(named.includes("files") ? files.map((f) => ({ ...f, role: "file" as const })) : []),
  ];
  return {
    /** The document it composes: hidden parts first. */
    doc,
    /** What goes with each run: its tests, and its files to a worker that names `files`. */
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
  /**
   * Produces `output` on the kit's sample document as a host would ask, `context` added to what it
   * sends, and notes `check` as passed or failed.
   */
  readonly answer: (
    check: string,
    output: OutputDecl,
    trigger: Trigger,
    context: readonly ContextFile[],
  ) => Promise<void>;
}

/** Checks `files` if the worker names it: the output that runs on Run (or the first), once. */
export async function checkFiles({ manifest, named, answer }: FilesCheck): Promise<void> {
  if (!named.includes("files")) return;
  const output = manifest.outputs.find((o) => o.triggers.includes("run")) ?? manifest.outputs[0];
  if (!output) return;
  await answer(`${output.id} with files`, output, output.triggers[0] as Trigger, [
    { name: `conformance/lib${manifest.extensions[0] ?? ""}`, text: "\n", role: "file" },
    { name: "after", text: "\n", role: "after" },
  ]);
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
