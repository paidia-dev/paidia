/**
 * What is open in a playground (docs/plan.md D263): the program of its own, or another in its place, such as an example of
 * the package. The model keeps this one record of it with the code and changes both together, before anything hears of
 * it; the store, a link, the form, the next model of an element and the `examples` feature all read it here.
 */

/** Empty for the playground's own program. */
export interface Opened {
  /** The program is kept under the playground's key, `:` and this: an example that `open()` opened. */
  readonly id?: string | undefined;
  /** It is kept under this key, which the site opened (`openKey`). */
  readonly key?: string | undefined;
  /** The package's example whose files, hidden parts, tests and input belong to the code, by the name in the manifest. */
  readonly example?: string | undefined;
}

/** Whether both are the same program. */
export const isSame = (a: Opened, b: Opened): boolean =>
  a.id === b.id && a.key === b.key && a.example === b.example;

/** Whether it is the playground's own program. */
export const isOwn = (opened: Opened): boolean => isSame(opened, {});

/** The program before or after a step of the editor's history: the example, and what the reader's fields had. */
export interface Beside {
  readonly example?: string | undefined;
  readonly fields?: unknown;
}

/** A step of that history that changed it, in the direction in which it was gone. */
export interface OpenedStep {
  readonly before: Beside;
  readonly after: Beside;
}

const records = new WeakMap<object, { now(): Opened; set(opened: Opened): void }>();

/** Records how `model` says and takes what is open. */
export function trackOpened(
  model: object,
  its: { now(): Opened; set(opened: Opened): void },
): void {
  records.set(model, its);
}

/** What is open in `model`. */
export const openedOf = (model: object): Opened => records.get(model)?.now() ?? {};

/** Says what the code of `model` is, which the element had before in another model. */
export const reopen = (model: object, opened: Opened): void => records.get(model)?.set(opened);
