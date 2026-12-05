// SPDX-License-Identifier: MIT OR Apache-2.0
/** Text with the three characters markup reads escaped: for a string that becomes HTML. */
export function escapeHtml(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}
