import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import {
  type Catalogue,
  catalogueWarnings,
  checkCatalogue,
  english,
  messageKeys,
} from "../data/messages.ts";
import { englishCatalogue, keyNotes, localeFiles, maxLengths, parseNotes } from "./locales-gen.ts";
import { german, pseudoLatin, pseudoRtl } from "./testing-locales.ts";

const root = join(import.meta.dirname, "..", "..");
const dir = join(root, "locales");

describe("the translator's files (locales/)", () => {
  test("are what locales-gen.ts generates", () => {
    for (const [path, text] of Object.entries(localeFiles()))
      expect(readFileSync(join(root, path), "utf8"), path).toBe(text);
  });

  test("en.json is the English catalogue with its metadata, and sound", () => {
    const en = JSON.parse(readFileSync(join(dir, "en.json"), "utf8")) as Catalogue;
    expect(en).toEqual(englishCatalogue());
    expect(Object.keys(en).slice(0, 3)).toEqual(["$lang", "@name", "@dir"]);
    expect(checkCatalogue(en, { maxLength: maxLengths() })).toEqual([]);
    expect(catalogueWarnings(en)).toEqual([]);
  });

  test("every key has a note, a limit that holds English and its placeholders", () => {
    const notes = keyNotes();
    for (const key of messageKeys) {
      const n = notes[key];
      expect(n?.note, key).toBeTruthy();
      expect(Array.from(english[key]).length, key).toBeLessThanOrEqual(n?.max ?? 0);
      expect(n?.flags, key).toContain(`max-length:${n?.max}`);
    }
    expect(notes["downloadSize"]?.placeholders).toEqual(["size"]);
    expect(notes["downloadWords"]?.placeholders).toEqual(["action", "name", "size"]);
    // A plural's {count} may be said in words.
    expect(notes["graphLabel_other"]?.placeholders).toEqual([]);
    expect(notes["downloadWords"]?.flags).toContain('placeholders:"{action}":"{name}":"{size}"');
  });

  test("the notes are read from messages.ts: @max is a limit and not part of the note", () => {
    const notes = parseNotes();
    expect(notes["run"]).toEqual({ note: "Button that runs the program.", max: 14 });
    expect(notes["stopped"]?.max).toBeUndefined();
  });

  test("the PO file has the notes, the flags and the plural families", () => {
    const po = localeFiles()["locales/en.po"] as string;
    expect(po).toContain('"Plural-Forms: nplurals=2; plural=(n != 1);\\n"');
    expect(po).toContain(
      '#. Button that runs the program.\n#, max-length:14\nmsgid "run"\nmsgstr "Run"',
    );
    expect(po).toContain(
      'msgid "graphLabel"\nmsgid_plural "graphLabel"\nmsgstr[0] "A graph of {count} node"',
    );
    expect(po).toContain("python-brace-format");
    expect(po).not.toContain("graphLabel_one");
  });

  test("a catalogue in the directory is sound, complete and named, and its file name is its language", () => {
    for (const file of readdirSync(dir).filter(
      (f) => f.endsWith(".json") && !f.includes(".notes."),
    )) {
      const catalogue = JSON.parse(readFileSync(join(dir, file), "utf8")) as Catalogue;
      expect(checkCatalogue(catalogue, { maxLength: maxLengths() }), file).toEqual([]);
      // A shipped catalogue has every key and its own name; a text equal to English's is its
      // checker's call (D103).
      const gaps = catalogueWarnings(catalogue).filter((w) => w.endsWith(": missing"));
      expect(gaps, file).toEqual([]);
      expect(catalogue.$lang, file).toBe(file.slice(0, -5));
      // The button shows `undo` and is named `undoReset`: what is read is in the name (WCAG 2.5.3, D171).
      const { undo, undoReset } = catalogue as unknown as Record<"undo" | "undoReset", string>;
      expect(undoReset.toLowerCase(), file).toContain(undo.toLowerCase());
    }
  });

  test("the pseudo-locales are generated, never kept as files", () => {
    const files = readdirSync(dir);
    expect(files).not.toContain("en-XA.json");
    expect(files).not.toContain("ar-XB.json");
  });
});

describe("the test catalogues", () => {
  test("pass the checks, with the limits of the notes", () => {
    const maxLength = maxLengths();
    expect(checkCatalogue(german, { maxLength })).toEqual([]);
    expect(checkCatalogue(pseudoLatin(), { maxLength })).toEqual([]);
    expect(checkCatalogue(pseudoRtl(), { maxLength })).toEqual([]);
    expect(catalogueWarnings(pseudoLatin())).toEqual([]);
    expect(catalogueWarnings(pseudoRtl())).toEqual([]);
  });

  test("en-XA is accented, about 40 % longer, bracketed, and keeps its placeholders", () => {
    const c = pseudoLatin() as unknown as Record<string, string>;
    expect(c["$lang"]).toBe("en-XA");
    expect(c["run"]).toMatch(/^\[.*\]$/);
    expect(c["run"]).not.toBe("Run");
    expect(c["downloadWords"]).toContain("{name}");
    expect(c["downloadWords"]).toContain("{size}");
    let english_ = 0;
    let pseudo = 0;
    for (const key of messageKeys) {
      english_ += english[key].length;
      pseudo += (c[key] as string).length;
    }
    expect(pseudo / english_).toBeGreaterThan(1.35);
    expect(pseudo / english_).toBeLessThan(1.6);
    // No plain English letter outside a placeholder survives in a text with letters.
    expect((c["stop"] as string).replace(/[[\]~]/g, "")).toMatch(/^[^A-Za-z]+$/);
  });

  test("ar-XB is right to left, with a name of its own", () => {
    const c = pseudoRtl();
    expect(c["@dir"]).toBe("rtl");
    expect(c["@name"]).toMatch(/^\p{Script=Arabic}+ \p{Script=Arabic}+$/u);
  });
});
