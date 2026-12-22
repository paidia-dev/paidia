// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Whether the reader asked the browser to use less data (Save-Data): nothing is downloaded ahead of
 * them then (docs/plan.md D175). `packages/sandbox/autorun/page.ts` asks the same by itself, since a
 * switch imports only the protocol (D132).
 */
export const saveData = (): boolean =>
  (globalThis.navigator as { connection?: { saveData?: boolean } } | undefined)?.connection
    ?.saveData === true;
