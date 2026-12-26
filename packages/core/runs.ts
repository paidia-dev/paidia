/**
 * The outputs a playground's Run produces (docs/plan.md D56, D157): those with the trigger `run`;
 * where none has it, those with `demand`, so a package whose outputs all answer on demand (a
 * document's pages) produces them on the reader's press, on foreign text too. One that needs a place
 * in the code (a prover's goals, a macro expanded) is no answer to Run: it has a button of its own
 * at its pane. A package with neither only checks: its Run activates. The outputs that answer a page's
 * tests are Check's (D193).
 */
export function runOutputs<
  O extends {
    readonly triggers: readonly string[];
    readonly needs?: string | undefined;
    readonly tests?: true | undefined;
  },
>(outputs: readonly O[]): O[] {
  const others = outputs.filter((o) => !o.tests);
  const runs = others.filter((o) => o.triggers.includes("run"));
  return runs.length > 0 ? runs : others.filter((o) => o.triggers.includes("demand") && !o.needs);
}

const knows = new WeakMap<object, () => boolean>();

/** Records how a model answers `isKnown()`. */
export function trackKnown(model: object, now: () => boolean): void {
  knows.set(model, now);
}

/**
 * Whether the reader knows the text that a playground has now (docs/plan.md D185): it is not foreign, or their last press
 * of Run was on it, however that ended. It admits nothing.
 */
export const isKnown = (model: object): boolean => knows.get(model)?.() === true;

/** The call behind a question for the reader. */
export interface AskedBy {
  /** The reader's event, or `"site"` for the site's own call. */
  readonly by: unknown;
  /** Does again what was held back, as the reader's press `by`; undefined: the playground's own Run. */
  readonly again?: ((by: Event) => Promise<unknown>) | undefined;
  /** It was to check the code (Step, `activate()`), and runs nothing: the question says so. */
  readonly check?: boolean;
}

/**
 * What a playground may ask its reader about (docs/plan.md D174): their last press, which the
 * site's remote may have held back (D93), or the run whose program wants a line (D97). The view
 * draws the question where that press was made, and its Send repeats it. Nothing is admitted by
 * this: the kernel judges the event of each call itself (D115).
 */
export const askedBy = new WeakMap<object, AskedBy>();
