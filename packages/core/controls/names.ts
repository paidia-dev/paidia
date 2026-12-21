/**
 * The names a control may stand for (docs/plan.md D174). An output's id needs nothing; a part's
 * (`run.figures`), a group's or several names are read by a chunk of its own (`parts.ts`), which the
 * first control with such a name loads.
 */
import type { Arranged, Shown } from "../../protocol/parts.ts";

const PARTS = { load: () => import("./parts.ts").then((m) => m.read) };
let read: Awaited<ReturnType<typeof PARTS.load>> | undefined;

/** What each playground's names stood for, and in which package: a part reads what is new since. */
const known = new WeakMap<object, Map<string, { of: Arranged; shown: readonly Shown[] }>>();

/**
 * What `name` stands for in the package of `pg`: undefined for an output's id and while the package
 * is not known, nothing until the names can be read. `later` is called once they can.
 */
export function shownBy(
  pg: object,
  declared: Arranged | undefined,
  name: string | undefined,
  later: () => void,
): readonly Shown[] | undefined {
  if (name === undefined || !declared || declared.outputs.some((o) => o.id === name))
    return undefined;
  if (!read)
    void PARTS.load().then(
      (loaded) => {
        read = loaded;
        later();
      },
      () => {},
    );
  if (!read) return [];
  const names = known.get(pg) ?? new Map();
  known.set(pg, names);
  let last = names.get(name);
  if (last?.of !== declared) {
    last = { of: declared, shown: read(declared, name) };
    names.set(name, last);
  }
  return last.shown;
}
