/**
 * What a package's examples have beside their code (docs/plan.md D236, D263). One with files, arguments, hidden parts or
 * tests runs otherwise than its author wrote it when only its code is put in the place of the reader's:
 * `feature("examples").open()` brings all of it.
 */
import type { Manifest } from "../protocol/index.ts";
import type { Model } from "./facade.ts";
import { notCome } from "./not-come.ts";

/** Whether the code and the input are all of it. */
export const isPlain = ({
  files,
  argv,
  setup,
  prelude,
  tests,
}: Manifest["examples"][number]): boolean =>
  !files?.length &&
  !argv?.length &&
  setup === undefined &&
  prelude === undefined &&
  tests === undefined;

/**
 * Fetches the parts of the example that a program names, which a link or the store holds or that starts under a key of
 * its own: it is asked for before that program is open, so that both are there at once. Where the feature that brings
 * them does not load, the code stands alone and keeps the name, and the feature is asked for again.
 */
export async function exampleParts(model: Model, name: string | undefined): Promise<void> {
  if (name === undefined) return;
  try {
    await (await model.feature("examples")).take(name);
  } catch (error) {
    const what = `the rest of the example ${JSON.stringify(name)}`;
    notCome(model, () => exampleParts(model, name), what, error);
  }
}
