/**
 * What a page's head says of its policy, as a browser reads it (docs/plan.md D68, D75, D214): `verify`
 * judges a page by it and `policyFirst` moves elements by it. A policy is a `<meta>` that is a child of
 * the document's head: words that look like one, in an attribute, a comment, a script or a `<template>`,
 * are none.
 */
import { childOf, type ElementNode, isElement } from "./html.ts";

/**
 * The policy of a `<meta>` that enforces one in a head: `http-equiv` is `content-security-policy` (not
 * `…-report-only`, which enforces nothing) and `content` is not empty.
 */
export function policyOf({ tag, attributes }: ElementNode): string | undefined {
  if (tag !== "meta") return undefined;
  if (attributes.get("http-equiv")?.text.toLowerCase() !== "content-security-policy")
    return undefined;
  return attributes.get("content")?.text || undefined;
}

/** Whether it is a `<meta>` that only names the page's encoding: `charset`, or the `content-type` of old. */
function namesEncoding({ tag, attributes }: ElementNode): boolean {
  if (tag !== "meta") return false;
  const equiv = attributes.get("http-equiv")?.text;
  return equiv === undefined ? attributes.has("charset") : equiv.toLowerCase() === "content-type";
}

/** The elements of a document's head that its policy depends on. */
export interface Head {
  /** The `<meta>` policies that a browser enforces, in order. */
  policies: ElementNode[];
  /** The first `<meta>` that names the encoding. */
  encoding: ElementNode | undefined;
  /** The first element beside those that name the encoding: what a policy must be to govern the page. */
  first: ElementNode | undefined;
}

/** The head of a page that `parse` read. */
export function headOf(page: ElementNode): Head {
  const html = childOf(page, "html");
  const elements = (html && childOf(html, "head"))?.children.filter(isElement) ?? [];
  return {
    policies: elements.filter((element) => policyOf(element) !== undefined),
    encoding: elements.find(namesEncoding),
    first: elements.find((element) => !namesEncoding(element)),
  };
}
