import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, expectTypeOf, test, vi } from "vitest";
import {
  type Catalogue,
  catalogueWarnings,
  checkCatalogue,
  english,
  messageKeys,
} from "../data/messages.ts";
import { configure } from "../kernel/config.ts";
import {
  clearLocales,
  createTranslator,
  directionOf,
  ensureLocale,
  localeChain,
  formatMessage,
  isMessageKey,
  onLocales,
  type RegisteredKey,
  registerLocale,
  registerMessages,
  registeredLocales,
  resolveLanguage,
  sameLanguage,
} from "./i18n.ts";
import { german, pseudoRtl } from "./testing-locales.ts";

afterEach(clearLocales);

/** A node as the resolution sees one: attributes and a parent (an element) or a host (a shadow root). */
function node(lang: string | undefined, parent?: object, host?: object) {
  return {
    getAttribute: (name: string) => (name === "lang" ? (lang ?? null) : null),
    ...(parent ? { parentNode: parent } : {}),
    ...(host ? { host } : {}),
  } as unknown as Node;
}

describe("the test catalogues", () => {
  test("are sound, and the pseudo one is complete", () => {
    expect(checkCatalogue(german)).toEqual([]);
    expect(checkCatalogue(pseudoRtl())).toEqual([]);
    expect(catalogueWarnings(pseudoRtl())).toEqual([]);
  });

  test("the pseudo catalogue has the six Arabic categories for every family", () => {
    const c = pseudoRtl() as unknown as Record<string, string>;
    for (const category of ["zero", "one", "two", "few", "many", "other"])
      expect(c[`graphLabel_${category}`]).toBeTruthy();
  });
});

describe("formatMessage", () => {
  test("fills placeholders, formats numbers for the language, keeps unknown names", () => {
    expect(formatMessage("{a}: {n}, {x}", { a: "hi", n: 1234.5 }, "en")).toBe("hi: 1,234.5, {x}");
    expect(formatMessage("{n}", { n: 1234.5 }, "de")).toBe("1.234,5");
    // Isolated: Arabic is written right to left.
    expect(formatMessage("{n}", { n: 3 }, "ar-u-nu-arab")).toBe("\u2068٣\u2069");
  });

  test("does not read a value as a template, nor as markup", () => {
    expect(formatMessage("{a}", { a: "{b} <b>" }, "en")).toBe("{b} <b>");
  });

  test("isolates a value whose direction may differ from the text's (D103)", () => {
    const [fsi, pdi] = ["\u2068", "\u2069"];
    // Right to left, every value: a Latin name does not trade places with the number after it,
    // and each item of a list is isolated, so that the list's own words set its direction.
    registerLocale({
      $lang: "ar",
      "@dir": "rtl",
      downloadingPercent: "جارٍ تنزيل {name}… {percent}",
    });
    const t = createTranslator("ar");
    expect(t("downloadingPercent", { name: "OCaml", percent: "42%" })).toBe(
      `جارٍ تنزيل ${fsi}OCaml${pdi}… ${fsi}42%${pdi}`,
    );
    expect(t.list(["input", "argv"])).toContain(`${fsi}input${pdi}`);
    expect(t.list(["input", "argv"])).toContain(`${fsi}argv${pdi}`);
    // Left to right, a value with a right-to-left letter or a directional control only.
    expect(formatMessage("Starting {name}…", { name: "العربية" }, "en")).toBe(
      `Starting ${fsi}العربية${pdi}…`,
    );
    for (const control of ["\u202e", "\u200f"])
      expect(formatMessage("Starting {name}…", { name: `abc${control}` }, "en")).toBe(
        `Starting ${fsi}abc${control}${pdi}…`,
      );
    expect(formatMessage("{a} {n}", { a: "Echo", n: 3 }, "en")).toBe("Echo 3");
    expect(createTranslator("en").list(["input", "argv"])).toBe("input and argv");
  });
});

describe("the translator", () => {
  test("is English by default, for every key", () => {
    const t = createTranslator("en");
    for (const key of messageKeys.filter((k) => !/_(one|other)$/.test(k)))
      expect(t(key as never, { name: "N", size: "S", n: 1, s: 2, m: 3 })).toBeTruthy();
    expect(t("run")).toBe("Run");
    expect(t("downloadSize", { size: "2.8 MB" })).toBe("(2.8 MB)");
  });

  test("takes a key written out: one put together from strings does not compile", () => {
    const t = createTranslator("en");
    const end = "un" as string;
    // @ts-expect-error A rename or a search would miss it.
    expect(t(`r${end}`)).toBe("Run");
  });

  test("chooses plurals by Intl.PluralRules", () => {
    const t = createTranslator("en");
    expect(t("graphLabel", { count: 1 })).toBe("A graph of 1 node");
    expect(t("graphLabel", { count: 2 })).toBe("A graph of 2 nodes");
    expect(t("graphLabel", { count: 0 })).toBe("A graph of 0 nodes");
  });

  test("uses a registered catalogue, and English for a key it lacks", () => {
    registerLocale(german);
    const t = createTranslator("de");
    expect(t("run")).toBe("Ausführen");
    expect(t("refresh")).toBe("Refresh");
    expect(t("preludeToggle", { count: 1 })).toBe("Vorspann (1 Zeile)");
    expect(t("preludeToggle", { count: 3 })).toBe("Vorspann (3 Zeilen)");
    expect(t("sizeKB", { n: 1234 })).toBe("1.234 KB");
  });

  test("falls back from pt-BR to pt to English, key by key", () => {
    registerLocale({ $lang: "pt", run: "Executar", stop: "Parar" });
    registerLocale({ $lang: "pt-BR", stop: "Interromper" });
    const t = createTranslator("pt-BR");
    expect(t("stop")).toBe("Interromper");
    expect(t("run")).toBe("Executar");
    expect(t("reset")).toBe("Reset");
    expect(t.locale).toBe("pt-BR");
    expect(t.lang).toBe("pt-BR");
  });

  test("matches a language tag in any case", () => {
    registerLocale({ $lang: "pt-br", run: "Executar" });
    expect(createTranslator("PT-BR")("run")).toBe("Executar");
  });

  test("an element's overrides win, and are partial", () => {
    registerLocale(german);
    const t = createTranslator("de", { run: "Los", reset: "Neu" });
    expect(t("run")).toBe("Los");
    expect(t("reset")).toBe("Neu");
    expect(t("stop")).toBe("Stopp");
  });

  test("a language that is no tag is English", () => {
    expect(createTranslator("not a tag!!")("run")).toBe("Run");
    expect(createTranslator("not a tag!!").locale).toBe("en");
  });

  test("an unknown language shows English, in English's number formats", () => {
    const t = createTranslator("fr");
    expect(t("run")).toBe("Run");
    expect(t.lang).toBe("en");
    expect(t.locale).toBe("en");
    expect(t.number(1234.5)).toBe("1,234.5");
    expect(t.dir).toBe("ltr");
  });

  test("formats with the asked tag when a catalogue speaks the language", () => {
    registerLocale({ $lang: "de", run: "Los" });
    const t = createTranslator("de-CH");
    expect(t.lang).toBe("de");
    expect(t.locale).toBe("de-CH");
    expect(t.number(1234.5)).toBe(new Intl.NumberFormat("de-CH").format(1234.5));
    expect(createTranslator("en-GB").locale).toBe("en-GB");
  });

  test("the texts' direction is the catalogue's @dir, else the language's", () => {
    registerLocale({ $lang: "xx", "@dir": "rtl", run: "x" });
    expect(createTranslator("xx").dir).toBe("rtl");
    registerLocale({ $lang: "he", run: "x" });
    expect(createTranslator("he").dir).toBe("rtl");
    registerLocale({ $lang: "de", "@dir": "ltr", run: "x" });
    expect(createTranslator("de").dir).toBe("ltr");
  });

  test("lists with Intl.ListFormat", () => {
    expect(createTranslator("en").list(["a", "b", "c"])).toBe("a, b, and c");
  });

  test("sizes", () => {
    const t = createTranslator("en");
    expect(t.bytes(512)).toBe("512 B");
    expect(t.bytes(840_000)).toBe("840 kB");
    expect(t.bytes(2_800_000)).toBe("2.8 MB");
    expect(t.bytes(12_400_000)).toBe("12 MB");
    registerLocale(german);
    expect(createTranslator("de").bytes(2_800_000)).toBe("2,8 MB");
  });

  test("percent through Intl.NumberFormat", () => {
    expect(createTranslator("en").number(0.42, { style: "percent" })).toBe("42%");
  });
});

describe("right to left", () => {
  test("the direction of a language", () => {
    expect(directionOf("ar")).toBe("rtl");
    expect(directionOf("ar-XB")).toBe("rtl");
    expect(directionOf("he")).toBe("rtl");
    expect(directionOf("en")).toBe("ltr");
    expect(directionOf("de")).toBe("ltr");
    registerLocale(pseudoRtl());
    expect(createTranslator("ar-XB").dir).toBe("rtl");
  });

  test("the pseudo catalogue picks Arabic plural categories", () => {
    registerLocale(pseudoRtl());
    const t = createTranslator("ar-XB");
    const ends = (count: number) => t("graphLabel", { count }).slice(-1);
    expect(ends(0)).toBe("٠");
    expect(ends(1)).toBe("١");
    expect(ends(2)).toBe("٢");
    expect(ends(3)).toBe("٣");
    expect(ends(11)).toBe("٤");
    expect(ends(100)).toBe("٥");
    expect(t("run")).not.toBe("Run");
    expect(t("run")).toMatch(/^\p{Script=Arabic}+$/u);
  });
});

describe("a language the runtime lacks (D103)", () => {
  /** `Intl` on a system whose default locale is Arabic: a tag the runtime lacks resolves to `ar-EG`. */
  function arabicSystem() {
    const fallback = (Real: { supportedLocalesOf(l: string | string[]): string[] }) =>
      class extends (Real as unknown as new (l?: string | string[], o?: object) => object) {
        constructor(locales?: string | string[], options?: object) {
          super(Real.supportedLocalesOf(locales ?? []).length > 0 ? locales : "ar-EG", options);
        }
      };
    vi.stubGlobal(
      "Intl",
      Object.create(Intl, {
        PluralRules: { value: fallback(Intl.PluralRules) },
        NumberFormat: { value: fallback(Intl.NumberFormat) },
        ListFormat: { value: fallback(Intl.ListFormat) },
        DurationFormat: {
          value: class {
            format = () => "Arabic units";
          },
        },
      }),
    );
  }

  test("formats as English, never as the system's default locale", () => {
    const latin = {
      $lang: "la",
      graphLabel_one: "Graphus nodi unius",
      graphLabel_other: "Graphus {count} nodorum",
      run: "Exsequere",
    };
    arabicSystem();
    try {
      expect(new Intl.PluralRules("la").resolvedOptions().pluralCategories).toHaveLength(6);
      expect(checkCatalogue(latin)).toEqual([]);
      registerLocale(latin);
      const t = createTranslator("la");
      expect([t.lang, t.locale]).toEqual(["la", "en"]);
      expect(t("graphLabel", { count: 1 })).toBe("Graphus nodi unius");
      expect(t("graphLabel", { count: 0 })).toBe("Graphus 0 nodorum");
      expect(t("graphLabel", { count: 1234 })).toBe("Graphus 1,234 nodorum");
      // No English word joins Latin ones.
      expect(t.list(["a", "b", "c"])).toBe("a, b, c");
      expect(t.duration(65_000)).toBe("1 min 5 s");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("durations", () => {
  test("English uses its own texts, whatever the browser has", () => {
    const t = createTranslator("en");
    expect(t.duration(12_400)).toBe("12 s");
    expect(t.duration(65_000)).toBe("1 min 5 s");
    expect(t.duration(-5)).toBe("0 s");
  });

  test("a catalogue without duration texts uses Intl.DurationFormat when there is one", () => {
    const format = vi.fn(
      (parts: { minutes?: number; seconds: number }) => `${parts.minutes ?? 0}m${parts.seconds}s`,
    );
    vi.stubGlobal(
      "Intl",
      Object.create(Intl, {
        DurationFormat: {
          value: class {
            format = format;
          },
        },
      }),
    );
    try {
      registerLocale({ $lang: "fr", run: "Lancer" });
      const t = createTranslator("fr");
      expect(t.duration(65_000)).toBe("1m5s");
      expect(t.duration(12_000)).toBe("0m12s");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  test("without Intl.DurationFormat, it falls back to seconds in the catalogue's or English's words", () => {
    vi.stubGlobal("Intl", Object.create(Intl, { DurationFormat: { value: undefined } }));
    try {
      registerLocale({ $lang: "fr", run: "Lancer" });
      expect(createTranslator("fr").duration(65_000)).toBe(
        english.durationMinutes.replace("{m}", "1").replace("{s}", "5"),
      );
      registerLocale(german);
      expect(createTranslator("de").duration(5000)).toBe("5 Sek.");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("localeChain", () => {
  const rows: [string, string[]][] = [
    ["pt-BR", ["pt-Latn-BR", "pt-Latn", "pt-BR", "pt"]],
    ["pt", ["pt-Latn", "pt"]],
    ["pt_br", ["pt-Latn-BR", "pt-Latn", "pt-BR", "pt"]],
    ["zh-TW", ["zh-Hant-TW", "zh-Hant", "zh-TW", "zh"]],
    ["zh-CN", ["zh-Hans-CN", "zh-Hans", "zh-CN", "zh"]],
    ["zh", ["zh-Hans", "zh"]],
    ["zh-Hant", ["zh-Hant", "zh"]],
    ["zh-HK", ["zh-Hant-HK", "zh-Hant", "zh-HK", "zh"]],
    ["zh-MO", ["zh-Hant-MO", "zh-Hant", "zh-MO", "zh"]],
    ["sr-Latn", ["sr-Latn", "sr"]],
    ["sr-Latn-RS", ["sr-Latn-RS", "sr-Latn", "sr-RS", "sr"]],
    ["es-MX", ["es-Latn-MX", "es-Latn", "es-MX", "es-419", "es"]],
    ["es-ES", ["es-Latn-ES", "es-Latn", "es-ES", "es"]],
    ["pt-AO", ["pt-Latn-AO", "pt-Latn", "pt-AO", "pt-PT", "pt"]],
    ["pt-MZ", ["pt-Latn-MZ", "pt-Latn", "pt-MZ", "pt-PT", "pt"]],
    ["no", ["nb-Latn", "nb"]],
    ["no-NO", ["nb-Latn-NO", "nb-Latn", "nb-NO", "nb"]],
    ["iw", ["he-Hebr", "he"]],
    ["en-GB", ["en-Latn-GB", "en-Latn", "en-GB", "en"]],
    ["ar-XB", ["ar-Arab-XB", "ar-Arab", "ar-XB", "ar"]],
  ];
  test.each(rows)("%s", (tag, chain) => {
    expect(localeChain(tag)).toEqual(chain);
  });

  test("is empty for what is no tag", () => {
    expect(localeChain("not a tag!!")).toEqual([]);
    expect(localeChain("")).toEqual([]);
  });

  test("finds a catalogue by script and by parent", () => {
    registerLocale({ $lang: "zh-Hant", run: "執行" });
    registerLocale({ $lang: "es-419", run: "Ejecutar" });
    registerLocale({ $lang: "pt-PT", run: "Executar" });
    registerLocale({ $lang: "nb", run: "Kjør" });
    expect(createTranslator("zh-TW")("run")).toBe("執行");
    expect(createTranslator("zh-HK")("run")).toBe("執行");
    expect(createTranslator("zh-CN")("run")).toBe("Run");
    expect(createTranslator("es-MX")("run")).toBe("Ejecutar");
    expect(createTranslator("es-AR")("run")).toBe("Ejecutar");
    expect(createTranslator("es-ES")("run")).toBe("Run");
    expect(createTranslator("pt-AO")("run")).toBe("Executar");
    expect(createTranslator("pt-BR")("run")).toBe("Run");
    expect(createTranslator("no")("run")).toBe("Kjør");
    // Registered by the name that CLDR changes, too.
    registerLocale({ $lang: "no", stop: "Stans" });
    expect(createTranslator("no-NO")("stop")).toBe("Stans");
  });

  test("a language with a catalogue of its own region wins over the parent", () => {
    registerLocale({ $lang: "es-419", run: "Ejecutar" });
    registerLocale({ $lang: "es-MX", run: "Correr" });
    registerLocale({ $lang: "es", run: "Ejecutar (es)" });
    expect(createTranslator("es-MX")("run")).toBe("Correr");
    expect(createTranslator("es")("run")).toBe("Ejecutar (es)");
  });

  test("one language, whatever the region", () => {
    expect(sameLanguage("pt-BR", "pt")).toBe(true);
    expect(sameLanguage("zh-TW", "zh-Hant")).toBe(true);
    expect(sameLanguage("zh-TW", "zh-CN")).toBe(false);
    expect(sameLanguage("no", "nb")).toBe(true);
    expect(sameLanguage("de", "en")).toBe(false);
  });
});

describe("which language", () => {
  test("the node's own lang, then the nearest ancestor's", () => {
    const html = node("en");
    const section = node("de", html);
    const mine = node(undefined, section);
    expect(resolveLanguage(mine)).toBe("de");
    expect(resolveLanguage(node("fr", section))).toBe("fr");
    expect(resolveLanguage(node("  ", section))).toBe("de");
  });

  test("across a shadow root, through its host", () => {
    const host = node("ar", node("en"));
    const root = node(undefined, undefined, host);
    expect(resolveLanguage(node(undefined, root))).toBe("ar");
  });

  test("English when nothing says, and never the browser's language", () => {
    vi.stubGlobal("navigator", { language: "de-DE", languages: ["de-DE"] });
    try {
      expect(resolveLanguage(node(undefined))).toBe("en");
      expect(resolveLanguage(null)).toBe("en");
      expect(resolveLanguage()).toBe("en");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  test("<html lang> is the last ancestor", () => {
    vi.stubGlobal("document", { documentElement: node("ja") });
    try {
      expect(resolveLanguage(node(undefined))).toBe("ja");
      expect(resolveLanguage(null)).toBe("ja");
      expect(resolveLanguage(node("de"))).toBe("de");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("registering", () => {
  test("lists languages, tells listeners, and refuses a catalogue with no language", () => {
    const heard = vi.fn();
    const off = onLocales(heard);
    registerLocale(german);
    expect(registeredLocales()).toEqual(["de"]);
    expect(heard).toHaveBeenCalledTimes(1);
    off();
    registerLocale({ $lang: "fr" });
    expect(heard).toHaveBeenCalledTimes(1);
    expect(() => registerLocale({} as never)).toThrow(/\$lang/);
  });

  test("configure({ messages }) registers catalogues by tag", () => {
    configure({ messages: { de: { run: "Los" }, "pt-BR": { run: "Executar" } } });
    expect(registeredLocales().sort()).toEqual(["de", "pt-BR"]);
    expect(createTranslator("de")("run")).toBe("Los");
  });

  test("is shared by copies of the library", async () => {
    registerLocale({ $lang: "de", run: "Los" });
    vi.resetModules();
    const copy = await import("./i18n.ts");
    expect(copy.registerLocale).not.toBe(registerLocale);
    copy.registerLocale(german);
    for (const make of [createTranslator, copy.createTranslator])
      expect([make("de")("run"), make("de")("reset")]).toEqual(["Los", "Zurücksetzen"]);
  });
});

/** A catalogue the framework ships. */
const shipped = (tag: string): Catalogue =>
  JSON.parse(readFileSync(join(import.meta.dirname, "../../locales", `${tag}.json`), "utf8"));
/** A built directory with these catalogues, and the tags it was asked for. */
const directory = (...tags: string[]) => ({
  messages: vi.fn(async (tag: string) => (tags.includes(tag) ? shipped(tag) : undefined)),
});

describe("a site's words over a catalogue", () => {
  const words = {
    "configure({ messages })": () => configure({ messages: { de: { run: "Los" } } }),
    registerLocale: () => registerLocale({ $lang: "de", run: "Los" }),
  };
  const catalogue = {
    "the built directory": () => ensureLocale("de", directory("de")),
    "the page's bundle": () => registerLocale(shipped("de")),
    "configure({ messages })": () => configure({ messages: { de: shipped("de") } }),
  };
  for (const [ours, say] of Object.entries(words))
    for (const [theirs, load] of Object.entries(catalogue))
      for (const first of ["words", "catalogue"])
        test(`${ours} over the catalogue of ${theirs}, the ${first} first`, async () => {
          for (const step of first === "words" ? [say, load] : [load, say]) await step();
          const t = createTranslator("de");
          expect([t("run"), t("stop"), t("reset")]).toEqual(["Los", "Stoppen", "Zurücksetzen"]);
          expect(createTranslator("de", { run: "Go" })("run")).toBe("Go");
        });

  test("the later of two words for a key wins, and the others stay", () => {
    registerLocale({ $lang: "de", run: "Los", stop: "Halt" });
    configure({ messages: { de: { run: "Start" } } });
    const t = createTranslator("de");
    expect([t("run"), t("stop")]).toEqual(["Start", "Halt"]);
  });

  test("words for a language reach its regions, the closest tag first, but no other script", async () => {
    const source = directory("pt-BR", "pt-PT", "zh-Hans", "zh-Hant");
    registerLocale({ $lang: "pt", run: "Rodar", stop: "Chega" });
    registerLocale({ $lang: "pt-BR", stop: "Basta" });
    registerLocale({ $lang: "zh", run: "跑" });
    for (const tag of ["pt-BR", "pt-PT", "zh-CN", "zh-TW"]) await ensureLocale(tag, source);
    const said = (tag: string) => {
      const t = createTranslator(tag);
      return [t("run"), t("stop"), t("reset"), t.lang];
    };
    expect(said("pt-BR")).toEqual(["Rodar", "Basta", "Redefinir", "pt-BR"]);
    expect(said("pt-PT")).toEqual(["Rodar", "Chega", shipped("pt-PT").reset, "pt-PT"]);
    expect(said("zh-CN")).toEqual(["跑", "停止", "重置", "zh-Hans"]);
    expect(said("zh-TW")).toEqual(["執行", "停止", "重設", "zh-Hant"]);
  });

  test("one form of a plural family changes alone", async () => {
    registerLocale({ $lang: "de", graphLabel_one: "Ein einzelner Knoten" });
    await ensureLocale("de", directory("de"));
    const t = createTranslator("de");
    expect(t("graphLabel", { count: 1 })).toBe("Ein einzelner Knoten");
    expect(t("graphLabel", { count: 2 })).toBe("Ein Graph mit 2 Knoten");
  });

  test("a key no playground says is named in the console, once", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const typo = { $lang: "ar", "@name": "x", graphLabel_few: "x", runn: "x" } as Catalogue;
    registerLocale(typo);
    registerLocale(typo);
    expect(warn.mock.calls).toEqual([
      ['paidia: messages: "runn" is no message\'s key, so it is ignored'],
    ]);
    warn.mockRestore();
  });
});

describe("a site's own words", () => {
  const quiz = {
    correct: "Correct, {name}",
    score_one: "{count} point",
    score_other: "{count} points",
  };
  const inGerman = {
    tag: "de",
    texts: {
      correct: "Richtig, {name}",
      score_one: "{count} Punkt",
      score_other: "{count} Punkte",
    },
  };

  test("are said under their namespace, in the language's registered texts, else in English", () => {
    const heard = vi.fn();
    const off = onLocales(heard);
    const words = registerMessages("quiz", quiz, inGerman);
    expect(heard).toHaveBeenCalledTimes(1);
    off();
    const said = (tag: string) => {
      const t = createTranslator(tag);
      return [
        t(words.key("correct"), { name: "{name} <b>" }),
        t(words.key("score"), { count: 1 }),
        t(words.key("score"), { count: 1234.5 }),
      ];
    };
    expect(said("en")).toEqual(["Correct, {name} <b>", "1 point", "1,234.5 points"]);
    // No catalogue of the framework speaks German here: the words do, with German's numbers.
    expect(said("de-AT")).toEqual([
      "Richtig, {name} <b>",
      "1 Punkt",
      `${new Intl.NumberFormat("de-AT").format(1234.5)} Punkte`,
    ]);
    expect(createTranslator("de")("run")).toBe("Run");
    expect(said("fr")).toEqual(said("en"));
  });

  test("are keys isMessageKey knows once registered; a key's shape alone is not one", () => {
    expect(isMessageKey("quiz.correct")).toBe(false);
    registerMessages("quiz", quiz, inGerman);
    for (const key of ["quiz.correct", "quiz.score", "quiz.score_one", "copy", "graphLabel"])
      expect(isMessageKey(key), key).toBe(true);
    for (const key of ["quiz.wrong", "acme.unknown", "quiz", "Copied!", "", "toString", 1, null])
      expect(isMessageKey(key), String(key)).toBe(false);
  });

  test("another language is another call with the same English", () => {
    const words = registerMessages("quiz", quiz, inGerman);
    // Polish has four plural categories, and lacks one text.
    registerMessages(
      "quiz",
      { ...quiz },
      {
        tag: "pl",
        texts: {
          score_one: "punkt",
          score_few: "punkty",
          score_many: "punktów",
          score_other: "pkt",
        },
      },
    );
    const t = createTranslator("pl");
    expect([1, 2, 5, 1.5].map((count) => t(words.key("score"), { count }))).toEqual([
      "punkt",
      "punkty",
      "punktów",
      "pkt",
    ]);
    expect(t(words.key("correct"), { name: "A" })).toBe("Correct, A");
  });

  test("the same call again changes nothing; other words under a taken name are refused", () => {
    const words = registerMessages("quiz", quiz, inGerman);
    const heard = vi.fn();
    const off = onLocales(heard);
    expect(registerMessages("quiz", { ...quiz })).toBe(words);
    expect(registerMessages("quiz", quiz, { ...inGerman, tag: "DE" })).toBe(words);
    const english = { ...quiz, score_other: "{count} marks" };
    expect(() => registerMessages("quiz", english)).toThrow(
      /the name is taken: it is registered with other English texts/,
    );
    const texts = { ...inGerman.texts, correct: "Stimmt, {name}" };
    expect(() => registerMessages("quiz", quiz, { tag: "de", texts })).toThrow(
      /"de" is registered already, with other texts/,
    );
    expect(heard).not.toHaveBeenCalled();
    off();
    expect(createTranslator("de")(words.key("correct"), { name: "A" })).toBe("Richtig, A");
  });

  test("a built-in text is never theirs, and theirs is never a built-in one", () => {
    registerMessages("quiz", { run: "Go" });
    // Also under a built-in key's name: a later release may add a key that a site uses as a name.
    const words = registerMessages("run", { stop: "Halt" });
    const t = createTranslator("en");
    expect([t("run"), t("stop"), t(words.key("stop"))]).toEqual(["Run", "Stop", "Halt"]);
    // Not from TypeScript: a key is the one `key()` gave.
    expect(t("quiz.run" as RegisteredKey)).toBe("Go");
    expect(t("quiz.stop" as RegisteredKey)).toBe("quiz.stop");
    expect(t("test.run" as RegisteredKey)).toBe("test.run");
    // What keeps the two apart.
    expect(messageKeys.filter((key) => key.includes("."))).toEqual([]);
  });

  const refused: [what: string, args: unknown[], message: RegExp][] = [
    ["no name", ["", {}], /a namespace is/],
    ["a name with a dot", ["acme.quiz", {}], /a namespace is/],
    ["a name that is no string", [undefined, {}], /a namespace is/],
    ["the framework's name", ["paidia", {}], /a namespace is/],
    ["a key with a dot", ["quiz", { "a.b": "c" }], /"a\.b" is no key/],
    ["a key that is metadata", ["quiz", { "@dir": "ltr" }], /"@dir" is no key/],
    ["no texts", ["quiz"], /english is missing: an object of texts by key$/],
    ["a list of texts", ["quiz", ["a"]], /english: expected an object, got an array$/],
    ["a text that is no string", ["quiz", { a: 1 }], /english: a: expected a string/],
    ["markup", ["quiz", { a: "<b>a</b>" }], /english: a: has markup/],
    [
      "half a plural, also where none was meant",
      ["quiz", { no_one: "Nobody" }],
      /"no_one" counts as a plural form, by its ending, so "no_other" is needed too/,
    ],
    ["no language", ["quiz", { a: "b" }, { texts: {} }], /locale\.tag is missing/],
    ["no texts in it", ["quiz", { a: "b" }, { tag: "de" }], /locale\.texts is missing/],
    [
      "a language that is none",
      ["quiz", { a: "b" }, { tag: "?", texts: {} }],
      /locale\.tag: "\?" is not a language tag/,
    ],
    [
      "English as another language",
      ["quiz", { a: "b" }, { tag: "en", texts: {} }],
      /English is the second argument/,
    ],
    ["an unknown key", ["quiz", { a: "b" }, { tag: "de", texts: { c: "d" } }], /c: no such key/],
    [
      "other placeholders",
      ["quiz", { a: "{n}" }, { tag: "de", texts: { a: "{m}" } }],
      /locale\.texts: a: placeholders \{m\} differ/,
    ],
    [
      "a plural without a category its language uses",
      ["quiz", quiz, { tag: "pl", texts: { score_one: "punkt", score_other: "pkt" } }],
      /score_few: the language needs/,
    ],
  ];
  test.each(refused)("refuses %s, and registers nothing", (_, args, message) => {
    const register = registerMessages as (...args: unknown[]) => unknown;
    expect(() => register(...args)).toThrow(TypeError);
    expect(() => register(...args)).toThrow(message);
    expect(createTranslator("en")("quiz.a" as RegisteredKey)).toBe("quiz.a");
  });

  test("a key is one that was registered, by its type and at run time", () => {
    const words = registerMessages("quiz", quiz);
    expectTypeOf(words.key<"correct" | "score">)
      .parameter(0)
      .toEqualTypeOf<"correct" | "score">();
    expectTypeOf(words.key("correct")).toExtend<"quiz.correct">();
    // @ts-expect-error No such text.
    expect(() => words.key("wrong")).toThrow(
      new TypeError('key("wrong"): "quiz" has no such text'),
    );
    // @ts-expect-error A plural is said by its family.
    words.key("score_one");
    const t = createTranslator("en");
    const end = "correct" as string;
    // @ts-expect-error A key put together from strings.
    t(`quiz.${end}`);
  });
});

describe("ensureLocale", () => {
  test("loads the closest catalogue, once, and registers it", async () => {
    const asked: string[] = [];
    const source = {
      messages: async (tag: string) => {
        asked.push(tag);
        return tag === "pt" ? { $lang: "pt", run: "Executar" } : undefined;
      },
    };
    await ensureLocale("pt-BR", source);
    expect(asked).toEqual(["pt-Latn-BR", "pt-Latn", "pt-BR", "pt"]);
    expect(createTranslator("pt-BR")("run")).toBe("Executar");
    await ensureLocale("pt-BR", source);
    expect(asked).toHaveLength(4);
  });

  test("fetches nothing where the page's own texts are whole, and what they lack where not", async () => {
    const source = directory("de", "ja", "zh-Hant");
    const { stop: _, ...part } = shipped("de");
    registerLocale(shipped("ja")); // a language with one plural form
    registerLocale(part as Catalogue);
    registerLocale(shipped("zh-Hans"));
    const heard = vi.fn();
    const off = onLocales(heard);
    await ensureLocale("ja", source);
    expect(source.messages).not.toHaveBeenCalled();
    // Two playgrounds ask, and the page draws once.
    await Promise.all([ensureLocale("de", source), ensureLocale("de", source)]);
    expect(heard).toHaveBeenCalledTimes(1);
    expect(createTranslator("de")("stop")).toBe("Stoppen");
    // Simplified words are no reason to leave Traditional out.
    await ensureLocale("zh-TW", source);
    expect(createTranslator("zh-TW")("run")).toBe("執行");
    off();
  });

  test("does not fetch plain English, and leaves English on a failure", async () => {
    const messages = vi.fn(async () => {
      throw new Error("down");
    });
    await ensureLocale("en", { messages });
    await ensureLocale("EN", { messages });
    expect(messages).not.toHaveBeenCalled();
    // A regional English may have a catalogue of its own; `en` itself is never asked for.
    await ensureLocale("en-GB", { messages });
    expect(messages.mock.calls.map((c) => (c as unknown[])[0])).toEqual([
      "en-Latn-GB",
      "en-Latn",
      "en-GB",
    ]);
    messages.mockClear();
    await ensureLocale("fr", { messages });
    expect(messages).toHaveBeenCalledTimes(2);
    expect(createTranslator("fr")("run")).toBe("Run");
  });
});
