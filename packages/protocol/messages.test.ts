// SPDX-License-Identifier: MIT OR Apache-2.0
import { describe, expect, test } from "vitest";
import {
  type Catalogue,
  catalogueWarnings,
  categoriesOf,
  checkCatalogue,
  english,
  messageKeys,
  placeholdersOf,
  pluralKeys,
} from "./messages.ts";

describe("the English catalogue", () => {
  test("has about eighty keys or fewer, each a non-empty text", () => {
    expect(messageKeys.length).toBeGreaterThan(40);
    expect(messageKeys.length).toBeLessThanOrEqual(90);
    for (const key of messageKeys) expect(english[key].length).toBeGreaterThan(0);
  });

  test("holds no markup", () => {
    for (const key of messageKeys) expect(english[key]).not.toMatch(/[<>]/);
  });

  test("has an _one and an _other for every plural family", () => {
    expect(pluralKeys.length).toBeGreaterThan(0);
    for (const family of pluralKeys) {
      expect(english).toHaveProperty(`${family}_one`);
      expect(english).toHaveProperty(`${family}_other`);
      expect(placeholdersOf(english[`${family}_other` as "graphLabel_other"])).toContain("count");
    }
  });

  test("is a sound, complete catalogue itself", () => {
    const whole = { $lang: "en", "@name": "English", "@dir": "ltr", ...english } as Catalogue;
    expect(checkCatalogue(whole)).toEqual([]);
    expect(catalogueWarnings(whole)).toEqual([]);
  });
});

describe("placeholdersOf", () => {
  test("lists each name once, sorted", () => {
    expect(placeholdersOf("{b} and {a} and {b}")).toEqual(["a", "b"]);
    expect(placeholdersOf("no names, { not one }, {1x}")).toEqual([]);
  });
});

describe("checkCatalogue", () => {
  const ok: Catalogue = { $lang: "de", run: "Ausführen", runSized: "Ausführen ({size}, {name})" };

  test("accepts a partial catalogue whose placeholders match", () => {
    expect(checkCatalogue(ok)).toEqual([]);
  });

  test("a missing key is a warning, not a problem", () => {
    expect(checkCatalogue(ok)).toEqual([]);
    const warnings = catalogueWarnings(ok);
    expect(warnings).toContain("stop: missing");
    expect(warnings).toContain("graphLabel: missing");
    expect(warnings).toContain("@name: missing");
  });

  test("warns of a text that is English's own in another language", () => {
    expect(catalogueWarnings({ $lang: "de", run: "Run", stop: "Stopp" })).toContain(
      "run: same as English",
    );
    expect(catalogueWarnings({ $lang: "de", stop: "Stopp" })).not.toContain(
      "stop: same as English",
    );
    expect(catalogueWarnings({ $lang: "en-GB", run: "Run" })).not.toContain("run: same as English");
  });

  test("refuses an unknown key, a non-string and a missing language", () => {
    const bad = { run: 1, nope: "x" } as unknown as Catalogue;
    expect(checkCatalogue(bad)).toEqual([
      "$lang is missing",
      "run: not a string",
      "nope: no such key",
    ]);
  });

  test("refuses placeholders that differ from English's", () => {
    expect(checkCatalogue({ $lang: "de", runSized: "Ausführen ({name})" })[0]).toMatch(
      /runSized: placeholders \{name\} differ/,
    );
    expect(checkCatalogue({ $lang: "de", running: "Läuft {x}" })).toHaveLength(1);
  });

  test("refuses markup", () => {
    expect(checkCatalogue({ $lang: "de", run: "<b>Los</b>" })).toEqual([
      "run: has markup; a message is text",
    ]);
    expect(checkCatalogue({ $lang: "de", run: "Los &amp; weg" })).toHaveLength(1);
    expect(checkCatalogue({ $lang: "de", run: "a < b" })).toEqual([]);
  });

  test("refuses a text longer than the notes allow", () => {
    const maxLength = { run: 5, graphLabel_other: 10 };
    expect(checkCatalogue({ $lang: "de", run: "Ausführen" }, { maxLength })).toEqual([
      "run: 9 characters, over the limit of 5",
    ]);
    expect(checkCatalogue({ $lang: "de", run: "Los" }, { maxLength })).toEqual([]);
    // A plural key takes its family's limit; a character is a code point.
    expect(
      checkCatalogue(
        { $lang: "de", graphLabel_one: "Ein Graph mit {count}", graphLabel_other: "Graph" },
        { maxLength },
      ),
    ).toEqual(["graphLabel_one: 21 characters, over the limit of 10"]);
    expect(checkCatalogue({ $lang: "ja", run: "実行😀" }, { maxLength })).toEqual([]);
  });

  test("takes the extra plural categories, and {count} is free in a plural", () => {
    expect(
      checkCatalogue({
        $lang: "ar",
        graphLabel_zero: "لا عقد",
        graphLabel_one: "عقدة",
        graphLabel_two: "عقدتان",
        graphLabel_few: "{count} عقد",
        graphLabel_many: "{count} عقدة",
        graphLabel_other: "{count} عقدة",
      } as Catalogue),
    ).toEqual([]);
  });

  test("asks a plural family for every category its language uses", () => {
    expect(checkCatalogue({ $lang: "de", graphLabel_one: "Ein Knoten" })).toEqual([
      "graphLabel_other: the language needs this plural category",
    ]);
    expect(checkCatalogue({ $lang: "ar", graphLabel_other: "x", graphLabel_one: "y" })).toEqual([
      "graphLabel_zero: the language needs this plural category",
      "graphLabel_two: the language needs this plural category",
      "graphLabel_few: the language needs this plural category",
      "graphLabel_many: the language needs this plural category",
    ]);
    // Japanese has one category.
    expect(checkCatalogue({ $lang: "ja", graphLabel_other: "{count}" })).toEqual([]);
    expect(categoriesOf("ja")).toEqual(["other"]);
  });

  test("refuses a category the language family does not have", () => {
    expect(checkCatalogue({ $lang: "de", run_few: "x" } as unknown as Catalogue)).toEqual([
      "run_few: no such key",
    ]);
  });

  test("checks the metadata", () => {
    expect(checkCatalogue({ $lang: "de", "@name": "Deutsch", "@dir": "ltr" })).toEqual([]);
    expect(checkCatalogue({ $lang: "de", "@dir": "up" } as unknown as Catalogue)).toEqual([
      '@dir: must be "ltr" or "rtl"',
    ]);
    expect(checkCatalogue({ $lang: "de", "@name": "" })).toEqual(["@name: must be a text"]);
    expect(checkCatalogue({ $lang: "not a tag!" })).toEqual([
      '$lang: "not a tag!" is not a language tag',
    ]);
  });
});
