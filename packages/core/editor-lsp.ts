/**
 * The `full` editor rung (docs/plan.md D114): the extensions that make an editor a client of
 * the model's language-server session (D85). A chunk of its own, loaded when a playground
 * with the `full` rung has a server; `editor="basic"` never downloads it.
 */
export { capableDeps, runCommand, sessionExtensions } from "./editor/index.ts";
