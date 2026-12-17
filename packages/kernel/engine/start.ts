/**
 * The engine's code, one chunk (docs/plan.md D141): the engine and its modules, the peer, the
 * router, and the frame's launch. `./load.ts` loads it at the first admitted start; nothing eager
 * imports it.
 */
export { Engine } from "../engine.ts";
export { openFrame, openInlineFrame } from "../sandbox.ts";
