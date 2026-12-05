/**
 * The kernel's browser entry (docs/plan.md D111): the only file of `packages/kernel` that
 * code outside it imports (a lint rule holds it).
 */
export { htmlOf, toNodes } from "./html.ts";
