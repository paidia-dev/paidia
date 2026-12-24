// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The names of documents in LSP's messages. A language server that is driven from a worker, or stands
 * behind a remote's bridge, wants names of its own (files, modules) where the page says
 * `playground:///…`: every message is rewritten on its way, and nothing else of it.
 */

/** The members of LSP's messages that hold a document's URI, or that of a place in one. */
const URI_MEMBERS: ReadonlySet<string> = /* @__PURE__ */ new Set([
  "uri",
  "rootUri",
  "targetUri",
  "scopeUri",
  "oldUri",
  "newUri",
]);

/**
 * A copy of an LSP message, or of a part of one, with each URI passed through `rename`: the members `uri`,
 * `rootUri`, `targetUri`, `scopeUri`, `oldUri` and `newUri`, and the keys of a workspace edit's `changes`.
 * Never a text that happens to contain a URI.
 */
export function renameUris<T>(message: T, rename: (uri: string) => string): T {
  const within = (value: unknown, name?: string): unknown => {
    if (typeof value === "string")
      return name !== undefined && URI_MEMBERS.has(name) ? rename(value) : value;
    if (Array.isArray(value)) return value.map((entry) => within(entry));
    if (typeof value !== "object" || value === null) return value;
    const keyed = name === "changes";
    return Object.fromEntries(
      Object.entries(value).map(([key, inner]) =>
        keyed ? [rename(key), within(inner)] : [key, within(inner, key)],
      ),
    );
  };
  return within(message) as T;
}
