// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Negotiation (docs/plan.md D78, D84): each side of a connection lists the
 * optional additions it understands as `features`, inside
 * `experimental.playground` of `initialize`. A side sends nothing whose
 * feature the other did not name, so an old host (no list) and an old package
 * (no list) keep working as version 1 was. A name no one knows is ignored.
 */
import { array, refine, type Schema, string } from "./schema.ts";

/** A feature's name: letters and digits, camel case (`viewRange`). */
export const featureName = string({ pattern: /^[A-Za-z][A-Za-z0-9]{0,31}$/ });

/** A list of feature names with none twice. */
export const featureList = (maxItems: number): Schema<string[]> =>
  refine(array(featureName, { maxItems }), (names) =>
    new Set(names).size === names.length ? undefined : "a feature is named twice",
  );

/**
 * The names the host may list (docs/protocol.md §4.1): `checking` (the host takes the ranges a
 * worker is still checking, `playground/checking`, D95), `canvas` (a program may draw on a canvas
 * the page shows, `playground/canvas`, D203: named only where the site turned that on and the code
 * is the page's) and `input` (the worker may ask the reader for a line, `playground/input`). A name
 * is in this list once the host serves its method; the names `docs/protocol.md` reserves are not.
 */
export const HOST_FEATURES = ["canvas", "checking", "input"] as const;
export type HostFeature = (typeof HOST_FEATURES)[number];

/**
 * The names a worker may list that the host acts on (docs/protocol.md §4.1): `documentContext`
 * (the files beside the reader's code and where that code is, with the document's text,
 * `playground/documentContext`, D179), `files` (a run is sent the files beside the reader's code and
 * the text after it as context, D152), `inspect` (a tag's detail, `playground/inspect`), `interrupt`
 * (it reads an interrupt word, which it gets in an isolated frame if its variant declares the
 * feature, D165), `steps` (`playground/step`) and `viewRange` (the lines in view,
 * `playground/viewRange`; D95). A name is in this list once the host sends what it asks for.
 */
export const WORKER_FEATURES = [
  "documentContext",
  "files",
  "inspect",
  "interrupt",
  "steps",
  "viewRange",
] as const;
export type WorkerFeature = (typeof WORKER_FEATURES)[number];

/** The most features a list may name. */
export const MAX_FEATURES: number = 64;

/** An IETF language tag as LSP's `initialize.locale` and a manifest's `l10n` keys write it. */
export const LOCALE_PATTERN = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{1,8}){0,4}$/;
export const localeTag = string({ pattern: LOCALE_PATTERN, maxLength: 35 });
export const isLocaleTag = (value: unknown): value is string =>
  typeof value === "string" && value.length <= 35 && LOCALE_PATTERN.test(value);

/** What a run may carry up front (docs/protocol.md §5.2): `stdin` in bytes, `argv` in strings and bytes each. */
export const RUN_INPUT_LIMITS = Object.freeze({
  stdinBytes: 1_048_576,
  argvItems: 64,
  argvItemBytes: 4096,
} as const);
