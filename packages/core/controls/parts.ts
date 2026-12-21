/**
 * Reads the name a control stands for (docs/plan.md D174): the chunk behind `names.ts`. A module of
 * this package, not `protocol/parts.ts` itself: a published package imports the protocol layer as one
 * module, and a page would keep all of it for an `import()` of that.
 */
import { type Arranged, arrange, namesIn, type Shown } from "../../protocol/parts.ts";

/** What of the package's outputs the names show. */
export const read = (declared: Arranged, names: string): readonly Shown[] =>
  arrange(declared, namesIn(names)).shown;
