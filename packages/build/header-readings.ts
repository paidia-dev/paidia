/**
 * In what order a host runs the rules of a `_headers` file, and what a later one does to an earlier
 * one's header (docs/plan.md D190). `headersAt` of `packages/headers` runs a list of rules one after
 * the other, each detaching and then setting, and joins a value set twice. Each host's reading is
 * the file's blocks as such a list:
 *
 *   - **Cloudflare Pages** runs the blocks as they stand in the file. Of two with one pattern the
 *     last counts, in the first's place.
 *   - **Cloudflare Workers static assets** runs the patterns in the order of their UTF-8 bytes,
 *     wherever they stand. Blocks with one pattern are one rule, which detaches before it sets.
 *   - **Netlify** has no detach: a line without a colon, as `! Name`, is dropped. A later block's
 *     value takes the place of an earlier one's.
 *
 * A site is checked for `cloudflare`, not for one of its products, so its file must be right in
 * both readings.
 */
import { isDeepStrictEqual } from "node:util";
import { type Host, headersAt, NO_DETACH, type Rule } from "../headers/index.ts";

/** A rule as its host runs it. */
export interface ReadRule extends Rule {
  /** The paths it is for, where its host's patterns are none of those that `patternMatches` reads. */
  paths?: RegExp;
}

/** One product's reading of a header file. */
export interface Reading {
  /** The product, where the host has more than one. */
  product?: string;
  rules: readonly ReadRule[];
}

/** What a reading gives at a path; `product` only where the host's products differ there. */
export interface ReadAt {
  headers: Readonly<Record<string, string>>;
  product?: string;
}

const pages = (blocks: readonly Rule[]): Rule[] => [
  ...new Map(blocks.map((block) => [block.pattern, block])).values(),
];

function workers(blocks: readonly Rule[]): Rule[] {
  const patterns = [...new Set(blocks.map(({ pattern }) => pattern))].sort((a, b) =>
    Buffer.compare(Buffer.from(a), Buffer.from(b)),
  );
  return patterns.flatMap((pattern) => {
    const same = blocks.filter((block) => block.pattern === pattern);
    return [
      { pattern, detach: same.flatMap(({ detach }) => detach), set: {} },
      ...same.map((block) => ({ ...block, detach: [] })),
    ];
  });
}

/** The rules of a host of `NO_DETACH`. */
const replacing = (rules: readonly ReadRule[]): ReadRule[] =>
  rules.map((rule) => ({ ...rule, detach: Object.keys(rule.set) }));

/** The rules that may match `path`, each as `headersAt` reads one. */
const rulesAt = (path: string, rules: readonly ReadRule[]): Rule[] =>
  rules.flatMap(({ paths, ...rule }) => {
    if (paths === undefined) return [rule];
    return paths.test(path) ? [{ ...rule, pattern: "*" }] : [];
  });

/** The readings of a file's blocks that a site on `host` must be right in. */
export function readingsOf(host: Host, blocks: readonly ReadRule[]): Reading[] {
  if (host in NO_DETACH) return [{ rules: replacing(blocks) }];
  if (host !== "cloudflare") return [{ rules: blocks }];
  return [
    { product: "Cloudflare Workers", rules: workers(blocks) },
    { product: "Cloudflare Pages", rules: pages(blocks) },
  ];
}

/** What is sent at `path`: once where every reading gives the same, else once for each product. */
export function readAt(path: string, readings: readonly Reading[]): ReadAt[] {
  const all = readings.map(({ rules, ...reading }) => ({
    ...reading,
    headers: headersAt(path, rulesAt(path, rules)),
  }));
  const [first] = all;
  return first !== undefined &&
    all.every(({ headers }) => isDeepStrictEqual(headers, first.headers))
    ? [{ headers: first.headers }]
    : all;
}
