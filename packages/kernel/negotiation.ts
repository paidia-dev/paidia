/**
 * What the host tells a worker at `initialize` (docs/plan.md D84, docs/protocol.md
 * §4.1): the features it understands. The session adds the language the page shows its
 * interface in (LSP's `locale`). No DOM and no editor.
 */

/**
 * The features this host names: the protocol additions it can take. None yet:
 * the host sends and takes only what version 1 had, plus what outputs and the
 * manifest declare (`takes`, `options`, `follow`, `project`, `l10n`).
 */
export const HOST_FEATURES_NAMED: readonly string[] = [];
