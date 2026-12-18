/**
 * The outputs a playground's Run produces (docs/plan.md D56, D157): those with the trigger `run`;
 * where none has it, those with `demand`, so a package whose outputs all answer on demand (a
 * prover's goals) produces them on the reader's press, on foreign text too. A package with
 * neither only checks: its Run activates.
 */
export function runOutputs<O extends { readonly triggers: readonly string[] }>(
  outputs: readonly O[],
): O[] {
  const runs = outputs.filter((o) => o.triggers.includes("run"));
  return runs.length > 0 ? runs : outputs.filter((o) => o.triggers.includes("demand"));
}
