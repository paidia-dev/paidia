// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Whether the reader is to be spared data: the browser was asked to use less (Save-Data), or says
 * that the connection is as slow as 2G. Nothing is downloaded ahead of them then (docs/plan.md
 * D175). Only Chromium's browsers tell. `packages/sandbox/autorun/page.ts` asks for Save-Data by
 * itself, since a switch imports only the protocol (D132).
 */
export function saveData(): boolean {
  const { connection } = (globalThis.navigator ?? {}) as {
    connection?: { saveData?: boolean; effectiveType?: string };
  };
  return (
    connection?.saveData === true || ["slow-2g", "2g"].includes(connection?.effectiveType ?? "")
  );
}
