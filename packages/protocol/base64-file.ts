// SPDX-License-Identifier: MIT OR Apache-2.0
/** A file as the items that carry one hold it: an image (docs/plan.md D168), a file to save (D194). */
import { make, type Schema, string } from "./schema.ts";

/**
 * A file in base64, of at most `maxLength` characters. With `signature`, a pattern, it begins as a
 * file of the kind `name` does.
 */
export const base64File = (maxLength: number, name = "", signature = ""): Schema<string> => {
  const pattern = new RegExp(`^${signature}[A-Za-z0-9+/]*={0,2}$`);
  const begins = new RegExp(`^${signature}`);
  const text = string({ maxLength });
  // Prints as a string of this pattern (`schema-json.ts`); a mistake is said in words.
  return make(
    "string",
    (value, path, issues) => {
      if (!text.check(value, path, issues)) return false;
      const data = value as string;
      if (pattern.test(data) && data.length % 4 === 0) return true;
      const message = begins.test(data)
        ? "not base64: the standard alphabet with its padding, and no line break"
        : `does not begin as a ${name} file in base64 does`;
      issues.push({ path, message });
      return false;
    },
    { pattern, maxLength },
  );
};
