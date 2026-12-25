// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The name a page shows and saves a program's file under (docs/plan.md D194). The program wrote it, so
 * it is nobody's word: what is left is one name in no directory, whose letters read in the order they
 * stand, and which no system takes for a device or a setting of its own. The view, the static copy
 * and the Download control all name a file through here; the conformance kit tells an author whose
 * name comes out as another.
 */

/** The longest name, in characters: a file system takes 255 bytes, and a letter may be three. */
const MAX_NAME = 80;

/**
 * Control and format characters (every mark of direction is one), the line and paragraph separators
 * and halves of a surrogate pair; the joiners stay, which Persian and Hindi words and emoji hold.
 */
const UNSEEN = /(?![\u200c\u200d])[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cs}]/gu;

/** The names Windows keeps for devices, whatever follows a dot, and the files that set up a folder. */
const RESERVED =
  /^(?:(?:con|prn|aux|nul|clock\$|conin\$|conout\$|(?:com|lpt)[0-9\u00b9\u00b2\u00b3]) *(?:\.|$)|(?:desktop\.ini|thumbs\.db)$)/i;

/** `name` as a file's name: its last part, cleaned; "file" where nothing is left. */
export function fileName(name: string): string {
  const last = name
    .normalize("NFC")
    .replace(UNSEEN, "")
    .split(/[/\\]/)
    .findLast((part) => /[^\s.]/.test(part));
  const plain = (last ?? "file")
    .replace(/[<>:"|?*]/g, "_")
    .replace(/\s+/g, " ")
    // Hidden on one system with a dot before it; cut by another where a dot or a space ends it.
    .replace(/^[ .]+|(?<![ .])[ .]+$/g, "");
  const letters = [...(RESERVED.test(plain) ? `_${plain}` : plain)];
  if (letters.length <= MAX_NAME) return letters.join("");
  // What it is stays: the ending, with which a system opens it.
  const ending = /\.[^. ]{1,16}$/.exec(plain)?.[0] ?? "";
  return `${letters
    .slice(0, MAX_NAME - ending.length)
    .join("")
    .trimEnd()}${ending}`;
}
