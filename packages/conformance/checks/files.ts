/**
 * The conformance kit's check of the worker feature `files` (docs/plan.md D96, docs/protocol.md
 * §5.2): a worker that names it is sent, with a run, a file beside the reader's code (the role
 * `file`, its name a relative path) and the hidden text after the code (the role `after`), as a host
 * sends them. The worker answers as it does without them: a result whose items its output declares.
 * One output, once.
 */
import type { ContextFile, Manifest, OutputDecl, Trigger } from "../../protocol/index.ts";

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
