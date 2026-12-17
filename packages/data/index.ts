// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * `@paidia/core/data`, and `@paidia/data` for a program that needs no more of the framework
 * (docs/plan.md D132, D135): pure data over the protocol, with no DOM and no engine:
 * the fence notation, the snapshot of an output, items as Markdown and as HTML, the document
 * composed of hidden parts and of earlier cells, the message catalogue, and the elements'
 * attributes with what page content may set of them (D139). Imports only
 * `packages/protocol`.
 *
 * Code of this repository imports the module it needs, not this file. `encoding.ts` and
 * `svg.ts` are the framework's own and are not published here.
 */
export * from "./attributes.ts";
export * from "./chain.ts";
export * from "./diff-fence.ts";
export * from "./fence.ts";
export * from "./items-html.ts";
export * from "./markdown.ts";
export * from "./messages.ts";
export * from "./prefix.ts";
export * from "./snapshot.ts";
