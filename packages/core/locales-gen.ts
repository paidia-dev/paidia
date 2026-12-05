/**
 * The files a translator starts from (docs/plan.md D103), generated from the English
 * catalogue and the notes above each key in `packages/protocol/messages.ts`:
 *
 * - `locales/en.json`: the English catalogue as flat JSON, plurals as `_one`/`_other`
 *   (the i18next layout, which Weblate, Crowdin and most tools read). A translation is a copy
 *   of this file named `locales/<tag>.json`.
 * - `locales/en.notes.json`: for each key its note, its longest allowed text, its placeholders
 *   and the Weblate flags that follow from them.
 * - `locales/en.po`: the same as monolingual gettext, with the notes as `#.` comments, the
 *   flags as `#,` lines and the plural families as `msgid_plural` entries.
 *
 *   node packages/core/locales-gen.ts          check the files
 *   node packages/core/locales-gen.ts --write  rewrite them
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  type Catalogue,
  english,
  messageKeys,
  placeholdersOf,
  pluralKeys,
} from "../protocol/messages.ts";

const root = join(import.meta.dirname, "..", "..");
const SOURCE = join(root, "packages/protocol/messages.ts");

/** What the notes file says of one key. */
export interface KeyNote {
  /** The note for translators: where the text appears and who reads it. */
  note: string;
  /** The longest a translation may be, in characters. */
  max: number;
  /** The `{names}` the text must keep (a plural's `{count}` may be said in words). */
  placeholders: string[];
  /** The same as Weblate flags. */
  flags: string;
}

/** The note above each key of `Messages`, and the `@max N` in it, if any. */
export function parseNotes(
  source = readFileSync(SOURCE, "utf8"),
): Record<string, { note: string; max?: number }> {
  const found: Record<string, { note: string; max?: number }> = {};
  for (const [, comment, key] of source.matchAll(/\/\*\* (.+?) \*\/\n\s+(\w+): string;/g)) {
    const flat = (comment as string).replace(/\s+/g, " ");
    const max = /\s@max (\d+)$/.exec(flat);
    found[key as string] = {
      note: max ? flat.slice(0, max.index) : flat,
      ...(max ? { max: Number(max[1]) } : {}),
    };
  }
  return found;
}

/** The longest a key may be when its note sets no limit: twice the English text, at least 40. */
const defaultMax = (text: string) => Math.max(40, Math.ceil((Array.from(text).length * 2) / 5) * 5);

/** The language's own text for its name and tag, which every catalogue starts with. */
const META = {
  $lang: "en",
  "@name": "English",
  "@dir": "ltr",
} as const;

const META_NOTES: Record<string, KeyNote> = {
  $lang: {
    note: "The language's BCP 47 tag, as in the file name: de, pt-BR, zh-Hans.",
    max: 35,
    placeholders: [],
    flags: "max-length:35",
  },
  "@name": {
    note: "The language's name in itself, as its speakers write it: Deutsch, Português (Brasil).",
    max: 40,
    placeholders: [],
    flags: "max-length:40",
  },
  "@dir": {
    note: "The way the language is written: ltr (left to right) or rtl (right to left).",
    max: 3,
    placeholders: [],
    flags: "max-length:3",
  },
};

/** The English catalogue as a translator's template: metadata, then every key in order. */
export function englishCatalogue(): Catalogue {
  return { ...META, ...english } as Catalogue;
}

/** Each key's note, limit, placeholders and flags, metadata first. */
export function keyNotes(notes = parseNotes()): Record<string, KeyNote> {
  const out: Record<string, KeyNote> = { ...META_NOTES };
  const families = new Set<string>(pluralKeys);
  for (const key of messageKeys) {
    const text = english[key];
    const entry = notes[key];
    const max = entry?.max ?? defaultMax(text);
    const cut = key.lastIndexOf("_");
    const plural = cut > 0 && families.has(key.slice(0, cut));
    const placeholders = placeholdersOf(text).filter((p) => !(plural && p === "count"));
    const flags = [
      `max-length:${max}`,
      ...(placeholders.length > 0
        ? [`placeholders:${placeholders.map((p) => `"{${p}}"`).join(":")}`]
        : []),
    ].join(", ");
    out[key] = { note: entry?.note ?? "", max, placeholders, flags };
  }
  return out;
}

/** The longest text of each key: what `checkCatalogue` takes as `maxLength`. */
export function maxLengths(notes = keyNotes()): Record<string, number> {
  return Object.fromEntries(Object.entries(notes).map(([key, n]) => [key, n.max]));
}

/** A string as a PO literal. */
const po = (text: string) =>
  `"${text.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n")}"`;

/** An SPDX tag, spelled apart so that this generator is not itself read as carrying one. */
const spdx = (name: string) => `${["SPDX"].join("")}-${name}`;

/** The English catalogue as monolingual gettext. */
export function englishPo(notes = keyNotes()): string {
  const out = [
    `# ${spdx("FileCopyrightText")}: 2026 The Paidia contributors`,
    `# ${spdx("License-Identifier")}: MIT OR Apache-2.0`,
    "#",
    "# Message catalogue, English: generated by packages/core/locales-gen.ts. Edit locales/<tag>.json.",
    'msgid ""',
    'msgstr ""',
    '"Project-Id-Version: paidia\\n"',
    '"Language: en\\n"',
    '"MIME-Version: 1.0\\n"',
    '"Content-Type: text/plain; charset=UTF-8\\n"',
    '"Content-Transfer-Encoding: 8bit\\n"',
    '"Plural-Forms: nplurals=2; plural=(n != 1);\\n"',
    "",
  ];
  const entry = (note: KeyNote, braces: boolean, body: string[]) => {
    out.push(`#. ${note.note}`, `#, ${note.flags}${braces ? ", python-brace-format" : ""}`);
    out.push(...body, "");
  };
  const catalogue = englishCatalogue() as unknown as Record<string, string>;
  for (const key of ["$lang", "@name", "@dir"])
    out.push(
      `#. ${notes[key]?.note}`,
      `#, ${notes[key]?.flags}`,
      `msgid ${po(key)}`,
      `msgstr ${po(catalogue[key] as string)}`,
      "",
    );
  const families = new Set<string>(pluralKeys);
  for (const key of messageKeys) {
    const cut = key.lastIndexOf("_");
    const base = key.slice(0, cut);
    if (cut > 0 && families.has(base)) {
      if (!key.endsWith("_one")) continue;
      const other = english[`${base}_other` as keyof typeof english];
      entry(notes[`${base}_other`] as KeyNote, other.includes("{"), [
        `msgid ${po(base)}`,
        `msgid_plural ${po(base)}`,
        `msgstr[0] ${po(english[key])}`,
        `msgstr[1] ${po(other)}`,
      ]);
    } else
      entry(notes[key] as KeyNote, english[key].includes("{"), [
        `msgid ${po(key)}`,
        `msgstr ${po(english[key])}`,
      ]);
  }
  return out.join("\n");
}

/** A short list of words on one line, as the formatter writes it, so the file is already formatted. */
function inlineLists(json: string): string {
  return json.replace(
    /\[\n\s+("[^"\n]*"(?:,\n\s+"[^"\n]*")*)\n\s+\]/g,
    (_, items: string) => `[${items.replace(/,\n\s+/g, ", ")}]`,
  );
}

/** The generated files: a path from the root, and what it holds. */
export function localeFiles(): Record<string, string> {
  const notes = keyNotes();
  return {
    "locales/en.json": `${JSON.stringify(englishCatalogue(), null, 2)}\n`,
    "locales/en.notes.json": `${inlineLists(JSON.stringify(notes, null, 2))}\n`,
    "locales/en.po": englishPo(notes),
  };
}

if (import.meta.main) {
  const { mkdirSync, writeFileSync } = await import("node:fs");
  let stale = false;
  for (const [path, text] of Object.entries(localeFiles())) {
    const file = join(root, path);
    if (process.argv.includes("--write")) {
      mkdirSync(join(root, "locales"), { recursive: true });
      writeFileSync(file, text);
    } else if (readFileSync(file, "utf8") !== text) {
      console.error(`${path} is not what locales-gen.ts generates: run it with --write`);
      stale = true;
    }
  }
  if (stale) process.exitCode = 1;
}
