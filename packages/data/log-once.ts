// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * An error on the console, once however many hear of it (docs/plan.md D226): the kernel that saw a frame
 * fail, and each playground whose engine it was. The reader gets a sentence of the catalogue instead.
 */
const logged = new WeakSet<Error>();

export function logOnce(error: Error): void {
  if (logged.has(error)) return;
  logged.add(error);
  console.error(error.message);
}
