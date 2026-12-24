// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The keys of a value that its schema does not know (docs/plan.md D190). A host ignores them, so that a
 * newer package runs on an older host; an author's misspelt key would say nothing at all.
 * In a package's source one is an error (`readSource`, `source.ts`), and `paidia check` warns of one
 * in a built manifest. No page uses this.
 */
import { is, isPlainObject, type Issue, type Schema } from "./schema.ts";

type Shape = Readonly<Record<string, Schema<unknown>>>;

/** How many letters to add, drop, change or swap with the next one to get from `a` to `b`. */
function distance(a: string, b: string): number {
  let before: number[] = [];
  let last = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1];
      const swapped = i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1];
      row[j] = Math.min(
        (last[j] as number) + 1,
        (row[j - 1] as number) + 1,
        (last[j - 1] as number) + (same ? 0 : 1),
        swapped ? (before[j - 2] as number) + 1 : Number.POSITIVE_INFINITY,
      );
    }
    before = last;
    last = row;
  }
  return last[b.length] as number;
}

/** The known key that `key` was likely meant to be: at most a third of its letters away, in any case. */
function likely(key: string, known: readonly string[]): string | undefined {
  const near = known
    .map((name) => ({ name, far: distance(key.toLowerCase(), name.toLowerCase()) }))
    .sort((a, b) => a.far - b.far)[0];
  return near && near.far <= Math.max(1, Math.floor(key.length / 3)) ? near.name : undefined;
}

/** `value` looked through for keys that no object of `schema` names; what does not fit is passed over. */
export function unknownKeys(schema: Schema<unknown>, value: unknown, path = ""): Issue[] {
  const [inner] = schema.args;
  switch (schema.kind) {
    case "object": {
      if (!isPlainObject(value)) return [];
      const shape = inner as Shape;
      return Object.entries(value).flatMap(([key, held]) => {
        const at = path ? `${path}.${key}` : key;
        const own = Object.hasOwn(shape, key) ? shape[key] : undefined;
        if (own) return held === undefined ? [] : unknownKeys(own, held, at);
        // The place JSON names its own schema in, for editors.
        if (at === "$schema") return [];
        const meant = likely(
          key,
          Object.keys(shape).filter((name) => !Object.hasOwn(value, name)),
        );
        const question = meant === undefined ? "" : `: is it ${JSON.stringify(meant)}?`;
        return [{ path: at, message: `no such key${question}` }];
      });
    }
    case "array":
      if (!Array.isArray(value)) return [];
      return value.flatMap((item, i) =>
        unknownKeys(inner as Schema<unknown>, item, `${path}[${i}]`),
      );
    case "record":
      if (!isPlainObject(value)) return [];
      return Object.entries(value).flatMap(([key, item]) =>
        unknownKeys(inner as Schema<unknown>, item, path ? `${path}.${key}` : key),
      );
    case "union": {
      const fits = (inner as readonly Schema<unknown>[]).find((schema) => is(schema, value));
      return fits ? unknownKeys(fits, value, path) : [];
    }
    default:
      return [];
  }
}
