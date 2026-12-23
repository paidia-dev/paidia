// SPDX-License-Identifier: MIT OR Apache-2.0
/** A file a program hands the reader (docs/plan.md D194), as the item that carries it. */
import type { Item } from "../protocol/public.ts";

/** As many bytes as one call takes for its arguments in every engine. */
const PIECE = 0x8000;

/** A text is written in UTF-8. */
export function fileItem(name: string, content: string | ArrayBuffer | Uint8Array): Item {
  const bytes =
    typeof content === "string"
      ? new TextEncoder().encode(content)
      : content instanceof Uint8Array
        ? content
        : new Uint8Array(content);
  let binary = "";
  for (let at = 0; at < bytes.length; at += PIECE)
    binary += String.fromCharCode(...bytes.subarray(at, at + PIECE));
  return { kind: "application/vnd.playground.file+json", data: { name, base64: btoa(binary) } };
}
