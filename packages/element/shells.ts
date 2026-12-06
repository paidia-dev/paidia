/**
 * The four elements as shells, defined by `define.ts` and exported by
 * `index.ts` without being defined (docs/plan.md D69). Each loads its
 * implementation chunk when its `load` attribute says (`shell.ts`, D110).
 */
import { makeShell } from "./shell.ts";
import { paidiaControl, paidiaItems, paidiaOutput, paidiaPlayground } from "./specs.ts";

export const PaidiaPlayground = makeShell(paidiaPlayground);
export const PaidiaOutput = makeShell(paidiaOutput);
export const PaidiaItems = makeShell(paidiaItems);
export const PaidiaControl = makeShell(paidiaControl);
