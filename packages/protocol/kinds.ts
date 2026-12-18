// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The names of item kinds a package or a site makes up (docs/protocol.md §5.3, §5.4): what
 * `customKind` and `ownKind` of `outputs.ts` are made of. A module of its own that imports nothing,
 * so that what checks a name, as `defineItemView` does, loads none of the kinds' schemas.
 */

/** The framework's namespace: a kind under it is the framework's to draw. */
export const FRAMEWORK_KIND_PREFIX = "application/vnd.playground.";

/** A vendor's kind, `application/vnd.<vendor>.<name>+json`, of at most `MAX_VENDOR_KIND_LENGTH` characters. */
export const VENDOR_KIND = /^application\/vnd\.[a-z][a-z0-9-]*\.[a-z][a-z0-9.-]*\+json$/;

/** The longest name of a vendor's kind, in UTF-16 code units. */
export const MAX_VENDOR_KIND_LENGTH: number = 128;
