/**
 * The conformance kit's check of an output that answers a page's tests (`tests` in its declaration,
 * docs/plan.md D193, docs/protocol.md §5.1): Check runs it, and a page marks an exercise as passed by
 * its verdicts, so a program that does not solve it must not pass.
 *
 * On each example with `tests`, every output with `tests`:
 *
 * - on the example: it ends with status `ok`, and each verdict is good, at least one;
 * - with the same tests on no code at all, after the same hidden parts: it does not pass;
 * - on the example without its tests: it gives no verdict.
 *
 * A package with such an output and no example with `tests` passes, and the kit says that this proves
 * nothing.
 */
import type { Manifest, OutputDecl } from "../../protocol/index.ts";
import { type Answer, judgeSolution } from "../exercises.ts";
import { verdictsOf } from "../verdicts.ts";

export interface TestsCheck {
  readonly manifest: Manifest;
  /**
   * Produces `output` on an example as a host would for Check: with `code` in place of its own, and
   * without its tests where `tests` is false.
   */
  readonly answer: (
    example: Manifest["examples"][number],
    output: OutputDecl,
    how: { readonly code?: string; readonly tests: boolean },
  ) => Promise<Answer>;
  readonly note: (check: string, ok: boolean, message?: string) => void;
}

export async function checkTests({ manifest, answer, note }: TestsCheck): Promise<void> {
  const examples = manifest.examples.filter((e) => e.tests !== undefined);
  for (const output of manifest.outputs.filter((o) => o.tests)) {
    if (examples.length === 0)
      note(
        `${output.id} on an example's tests`,
        true,
        "not proved: no example has tests; give one of `examples` a file `tests` that its program passes",
      );
    for (const example of examples) {
      const on = `${output.id} on the tests of ${example.name}`;
      const each: [string, () => Promise<string | undefined>][] = [
        [on, async () => judgeSolution(await answer(example, output, { tests: true }))],
        [
          `${on}, with no code`,
          async () =>
            judgeSolution(await answer(example, output, { code: "", tests: true })) === undefined
              ? "passed: a reader who wrote nothing has not solved it"
              : undefined,
        ],
        [
          `${output.id} on ${example.name} without its tests`,
          async () => {
            const { items } = await answer(example, output, { tests: false });
            const n = verdictsOf(items).length;
            return n === 0 ? undefined : `gave ${n} verdicts where the page wrote no tests`;
          },
        ],
      ];
      for (const [check, run] of each) {
        try {
          const why = await run();
          note(check, why === undefined, why);
        } catch (error) {
          note(check, false, String(error));
        }
      }
    }
  }
}
