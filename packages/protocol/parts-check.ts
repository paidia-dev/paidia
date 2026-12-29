// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * What a package's parts and groups must hold together (docs/plan.md D174), which `manifestSchema`
 * asks of a package's author. A host does not ask: it draws what it reads (`readManifest`).
 */
import type { Manifest } from "./manifest.ts";
import {
  hasFields,
  isPageWord,
  type KnownKind,
  type OutputDecl,
  type PartView,
} from "./outputs.ts";

const ANSI = "text/x-ansi";

/** The kinds that each view of a part draws. */
export const VIEW_DRAWS: Record<PartView, readonly KnownKind[]> = { wave: ["audio/wav"] };

/** What an output's kinds are cut by: `text/x-ansi` by its two streams, any other kind whole. */
const cuts = (kinds: readonly string[], stream?: string): string[] =>
  kinds.flatMap((k) =>
    k !== ANSI
      ? [k]
      : stream === undefined
        ? [`${k} (stdout)`, `${k} (stderr)`]
        : [`${k} (${stream})`],
  );

/** Why the parts are not the output cut up, each item in one part. One with a view is a second look at items, and no cut. */
function partsProblem(o: OutputDecl): string | undefined {
  if (o.parts === undefined) return undefined;
  const ids = new Set<string>();
  const taken = new Map<string, string>();
  for (const part of o.parts) {
    const name = `${o.id}.${part.id}`;
    if (ids.has(part.id)) return `two parts of output ${o.id} share the id ${part.id}`;
    ids.add(part.id);
    const stray = part.kinds.find((k) => !o.kinds.includes(k));
    if (stray !== undefined)
      return `part ${name} takes ${stray}, which output ${o.id} does not list: no item fills it`;
    if (part.stream !== undefined && !part.kinds.includes(ANSI))
      return `part ${name} names a stream, but takes no ${ANSI}`;
    if (part.view !== undefined) {
      const other = part.kinds.find((k) => !VIEW_DRAWS[part.view as PartView].some((d) => d === k));
      if (other !== undefined)
        return `part ${name} has the view ${part.view}, which does not draw ${other}`;
      continue;
    }
    for (const cut of cuts(part.kinds, part.stream)) {
      const other = taken.get(cut);
      if (other !== undefined) return `parts ${other} and ${name} both take ${cut}`;
      taken.set(cut, name);
    }
  }
  if (taken.size === 0) return undefined;
  const left = cuts(o.kinds).find((cut) => !taken.has(cut));
  return left === undefined
    ? undefined
    : `no part of output ${o.id} takes ${left}: a page that shows its parts would not show it`;
}

/**
 * Why a package's outputs, parts and groups do not hold together: an id that is a page's
 * word; a part no item can fill, items in no part or in two; a group with a name that is taken, of
 * fewer than two outputs, of one the package does not declare, or of two with input fields, which a
 * page draws for one output of a tab.
 */
export function arrangementProblem(m: Manifest): string | undefined {
  const ids = [...m.outputs, ...m.outputs.flatMap((o) => o.parts ?? []), ...(m.groups ?? [])];
  const word = ids.find(({ id }) => isPageWord(id));
  if (word)
    return `${word.id} is a word of the page's own (\`tabs\`, \`live\`): give "${word.title}" another id`;
  for (const o of m.outputs) {
    const problem = partsProblem(o);
    if (problem !== undefined) return problem;
  }
  const taken = new Set([
    ...m.outputs.flatMap((o) => [o.id, ...(o.replaces ?? [])]),
    ...(m.retired ?? []),
  ]);
  for (const { id, shows } of m.groups ?? []) {
    if (taken.has(id))
      return `group ${id} has the name of an output, of one that is gone (replaces, retired) or of another group`;
    taken.add(id);
    if (shows.length < 2) return `group ${id} shows fewer than two outputs`;
    const outputs = shows.map((name) => m.outputs.find((o) => o.id === name));
    const at = outputs.indexOf(undefined);
    if (at >= 0) return `group ${id} shows ${shows[at]}, which is no output of the package`;
    const [first, second] = outputs.filter((o) => o && hasFields(o));
    if (second)
      return `group ${id} shows two outputs with input fields, ${first?.id} and ${second.id}: a page draws the fields of one`;
  }
  return undefined;
}
