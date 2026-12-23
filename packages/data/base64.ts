// SPDX-License-Identifier: MIT OR Apache-2.0
/** The bytes of a file in base64, as the image kinds and the file kind carry one. */
export function bytesOf(base64: string): Uint8Array<ArrayBuffer> {
  const text = atob(base64);
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  return bytes;
}
