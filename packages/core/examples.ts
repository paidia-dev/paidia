/**
 * Which of a package's examples a page offers (docs/plan.md D236): those that are whole with their code
 * and their input. One with files, arguments, hidden parts or tests runs otherwise than its author
 * wrote it when only its code is put in the place of the reader's.
 */
import type { Manifest } from "../protocol/index.ts";

export const offeredExamples = ({ examples }: Pick<Manifest, "examples">): Manifest["examples"] =>
  examples.filter(
    ({ files, argv, setup, prelude, tests }) =>
      !files?.length &&
      !argv?.length &&
      setup === undefined &&
      prelude === undefined &&
      tests === undefined,
  );
