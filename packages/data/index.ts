// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * `paidia/data` (docs/plan.md D132): pure data over the protocol, with no DOM and no engine:
 * the fence notation, the snapshot of an output, items as Markdown and as HTML, the document
 * composed of hidden parts and of earlier cells, and the message catalogue. Imports only
 * `packages/protocol`.
 *
 * Code of this repository imports the module it needs, not this file. `encoding.ts` and
 * `svg.ts` are the framework's own and are not published here.
 */
export * from "./chain.ts";
export * from "./diff-fence.ts";
export * from "./fence.ts";
export * from "./items-html.ts";
export * from "./markdown.ts";
export * from "./messages.ts";
export * from "./prefix.ts";
export * from "./snapshot.ts";
