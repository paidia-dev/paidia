// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * What a page's markup gives its outputs (docs/plan.md D264): the JSON of `<template data-args>`, in the form of the
 * element's property `args`. The element and the build read it here.
 */
import { isPlainObject } from "../protocol/schema.ts";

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

/** The object that `text` is, or undefined for any other text. */
export function readArgs(text: string): Readonly<Record<string, unknown>> | undefined {
  try {
    const value: unknown = JSON.parse(text);
    return isPlainObject(value) ? value : undefined;
  } catch {
    return undefined;
  }
}
