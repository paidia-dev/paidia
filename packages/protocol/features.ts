// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Negotiation (docs/plan.md D78, D84): each side of a connection lists the
 * optional additions it understands as `features`, inside
 * `experimental.playground` of `initialize`. A side sends nothing whose
 * feature the other did not name, so an old host (no list) and an old package
 * (no list) keep working as version 1 was. A name no one knows is ignored.
 */
import { array, refine, type Schema, string } from "./schema.ts";

/** A feature's name: letters and digits, camel case (`fileProgress`). */
export const featureName = string({ pattern: /^[A-Za-z][A-Za-z0-9]{0,31}$/ });

/** A list of feature names with none twice. */
export const featureList = (maxItems: number): Schema<string[]> =>
  refine(array(featureName, { maxItems }), (names) =>
    new Set(names).size === names.length ? undefined : "a feature is named twice",
  );

/**
 * The names the host may list (docs/protocol.md §4.1): `input` (the worker may
 * ask the reader for a line, `playground/input`) and `fileProgress` (the host
 * takes `playground/fileProgress`).
 */
export const HOST_FEATURES = ["input", "fileProgress"] as const;
export type HostFeature = (typeof HOST_FEATURES)[number];

/**
 * The names the worker may list: `steps` (`playground/step`), `viewRange`
 * (`playground/viewRange`), `inspect` (`playground/inspect`), `files`
 * (sibling files in a run) and `snapshots` (memory snapshots).
 */
export const WORKER_FEATURES = ["steps", "viewRange", "inspect", "files", "snapshots"] as const;
export type WorkerFeature = (typeof WORKER_FEATURES)[number];

/** The most features a list may name. */
export const MAX_FEATURES = 64;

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
