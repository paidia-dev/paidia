// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * What a page's markup gives its outputs (docs/plan.md D264): the JSON of `<template data-args>`, in the form of the
 * element's property `args`. The element and the build read it here.
 */
import type { Manifest } from "../protocol/manifest.ts";
import { wrongSettings } from "../protocol/outputs.ts";
import { isPlainObject } from "../protocol/schema.ts";
import { printable } from "./printable.ts";

/** What a page is told whose `text` `readArgs` does not take: the form, and what the parser says of the text. */
export function argsFault(text: string): string {
  const form = 'takes JSON by the outputs\' ids, as {"run": {"seed": 7}}';
  try {
    JSON.parse(text);
    return form;
  } catch (error) {
    return `${form}: ${(error as SyntaxError).message}`;
  }
}

/** The first thing in a page's `args` that the package does not take: an output that it lacks, or a wrong value. */
export function wrongArgs(
  { id, outputs }: Pick<Manifest, "id" | "outputs">,
  args: Readonly<Record<string, unknown>>,
): string | undefined {
  for (const [output, given] of Object.entries(args)) {
    const decl = outputs.find((one) => one.id === output);
    const wrong = decl
      ? wrongSettings(decl, given)
      : `the package ${id} has no output ${printable(JSON.stringify(output))}`;
    if (wrong !== undefined) return wrong;
  }
  return undefined;
}

/** The object that `text` is, or undefined for any other text. */
export function readArgs(text: string): Readonly<Record<string, unknown>> | undefined {
  try {
    const value: unknown = JSON.parse(text);
    return isPlainObject(value) ? value : undefined;
  } catch {
    return undefined;
  }
}
