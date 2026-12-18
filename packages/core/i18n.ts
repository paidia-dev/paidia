/**
 * Translation (docs/plan.md D81, D103): which language a playground speaks, the
 * catalogues a page registered, and `Translator`, the function that turns a key
 * into text. A catalogue is a flat record (`packages/data/messages.ts`):
 * `{name}` placeholders, plurals as `key_one`/`key_other` chosen by
 * `Intl.PluralRules`, numbers through `Intl.NumberFormat`. There is no parser.
 *
 * The language is the page's, never the browser's: the element's own `lang`,
 * else the nearest ancestor's (across shadow roots), else `<html lang>`, else
 * `en`. `navigator.language` is not read, so a server renders what the browser
 * will. A catalogue is found by CLDR's rules (`localeChain`): `zh-TW` is `zh-Hant-TW`,
 * `zh-Hant`, `zh-TW`, `zh`; then English, key by key. Catalogues are page-wide and
 * shared by copies of the library.
 *
 * A site's own feature says its words through the same translator (D136): `registerMessages`
 * takes them under a namespace, and a key of them has a dot, which no built-in key has.
 */
import { english, intlLocale, type Texts, textOf } from "../data/messages-base.ts";
import {
  type Catalogue,
  checkCatalogue,
  type KeyOf,
  type MessageKey,
  type MessageOverrides,
  type Messages,
  type Translation,
} from "../data/messages.ts";
import { settings } from "../kernel/index.ts";
import { is, record, string, validate } from "../protocol/schema.ts";

export type { Catalogue, MessageKey, MessageOverrides, Messages };

/** Values for a message's `{name}`s; numbers are formatted for the language. */
export type Params = Readonly<Record<string, string | number>>;

declare const registered: unique symbol;

/**
 * A key of a site's own words, `"<namespace>.<key>"`. Only `registerMessages` hands one out: a
 * string put together elsewhere has the shape but not the type.
 */
export type RegisteredKey<N extends string = string, K extends string = string> = `${N}.${K}` & {
  readonly [registered]: true;
};

/** Turns a key into text in one language. */
export interface Translator {
  (key: MessageKey | RegisteredKey, params?: Params): string;
  /**
   * The tag every `Intl` formatter takes: the language asked for, or the text's when no catalogue
   * has it; English where the runtime lacks that language (Latin).
   */
  readonly locale: string;
  /** The language the texts are in: the closest catalogue's `$lang`, else `en`. */
  readonly lang: string;
  /** The way the texts' language is written (the catalogue's `@dir`, else CLDR's). */
  readonly dir: "ltr" | "rtl";
  /** A number for the reader (`Intl.NumberFormat`). */
  number(value: number, options?: Intl.NumberFormatOptions): string;
  /** A list for the reader: "a, b and c" (`Intl.ListFormat`). */
  list(items: readonly string[]): string;
  /** A size in bytes: "840 kB", "2.8 MB". */
  bytes(count: number): string;
  /** A duration in milliseconds: "12 s", "1 min 5 s". */
  duration(ms: number): string;
}

/** The texts of one language, under its tag. */
type Spoken = Texts & { readonly $lang: string };

/** A namespace's words: English, and the languages registered beside it. */
interface Words {
  readonly english: Spoken;
  readonly locales: Map<string, Spoken>;
  /** What its owner holds. */
  readonly keys: RegisteredMessages<string, string>;
}

interface State {
  catalogues: Map<string, Catalogue>;
  words: Map<string, Words>;
  listeners: Set<() => void>;
}

const KEY = Symbol.for("paidia.messages");

/** The catalogues of `configure({ messages })` already registered. */
const seen = new WeakSet<object>();

function state(): State {
  const g = globalThis as unknown as Record<symbol, State | undefined>;
  g[KEY] ??= { catalogues: new Map(), words: new Map(), listeners: new Set() };
  const s = g[KEY];
  for (const catalogue of settings().messages) {
    if (seen.has(catalogue)) continue;
    seen.add(catalogue);
    register(s, catalogue as Catalogue);
  }
  return s;
}

function register(s: State, catalogue: Catalogue): void {
  if (typeof catalogue?.$lang !== "string" || catalogue.$lang === "")
    throw new TypeError("a catalogue needs a $lang, such as 'de'");
  s.catalogues.set(keyOf(catalogue.$lang), catalogue);
  tell(s);
}

function tell(s: State): void {
  for (const listener of [...s.listeners]) listener();
}

/** The key a tag is registered under: lower case, `_` as `-`. */
const keyOf = (tag: string) => tag.toLowerCase().replaceAll("_", "-");

/**
 * Adds a catalogue for its language, page-wide: every playground in that
 * language shows it. A second registration for the same language replaces the
 * first. Playgrounds on the page re-render.
 */
export function registerLocale(catalogue: Catalogue): void {
  register(state(), catalogue);
}

/** The words of a site's feature in another language: its tag and the texts, by the same keys. */
export interface RegisteredLocale<K extends string> {
  readonly tag: string;
  readonly texts: Readonly<Translation<K>>;
}

/** A site's registered words, as `t()` takes them: `t(words.key("correct"))`. */
export interface RegisteredMessages<N extends string, K extends string> {
  /** The key to say; a plural family by its name without the suffix. A name nobody registered throws. */
  key<const Key extends KeyOf<K>>(key: Key): RegisteredKey<N, Key>;
}

/**
 * Registers the words of a site's own feature, control or view, page-wide, under a namespace:
 *
 *     const words = registerMessages("quiz", { correct: "Correct" }, { tag: "de", texts: { correct: "Richtig" } });
 *     t(words.key("correct"));
 *
 * The texts follow a catalogue's rules (`checkCatalogue`): `{name}` placeholders, plurals as
 * `key_one` and `key_other`, no markup. Where the language is none of those registered, or lacks a
 * text, the words are English. Each further language is another call with the same English.
 * Playgrounds on the page re-render.
 *
 * The same call again changes nothing, as when a development server runs a module again. Other
 * words for a language that is there, English included, throw a `TypeError`: a namespace has one
 * owner. So do texts that break a rule.
 */
export function registerMessages<
  const N extends string,
  const M extends Readonly<Record<string, string>>,
>(
  namespace: N,
  english: M,
  locale?: RegisteredLocale<keyof M & string>,
): RegisteredMessages<N, keyof M & string> {
  const fail = (problem: string): never => {
    throw new TypeError(`registerMessages(${JSON.stringify(namespace)}): ${problem}`);
  };
  const textsOf = (what: string, value: unknown): Texts => {
    if (value === undefined) return fail(`${what} is missing: an object of texts by key`);
    const given = validate(record(string()), value);
    if (given.ok) return given.value;
    const issues = given.issues.map(({ path, message }) =>
      path ? `${path}: ${message}` : message,
    );
    return fail(`${what}: ${issues.join("; ")}`);
  };
  const checked = (what: string, texts: Texts, $lang: string, source: Texts): Spoken => {
    const spoken = Object.freeze({ ...texts, $lang });
    const problems = checkCatalogue(spoken, { source });
    return problems.length > 0 ? fail(`${what}: ${problems.join("; ")}`) : spoken;
  };
  if (!is(string({ pattern: /^[a-z][a-z0-9-]*$/ }), namespace) || namespace === "paidia")
    fail('a namespace is lower-case letters, digits and hyphens, and not "paidia"');
  const given = textsOf("english", english);
  for (const key of Object.keys(given)) {
    if (!/^[A-Za-z][\w-]*$/.test(key))
      fail(`english: "${key}" is no key: letters, digits, "_" and "-", no dot`);
    const pair = key.replace(/_(one|other)$/, (_, form) => (form === "one" ? "_other" : "_one"));
    if (!Object.hasOwn(given, pair))
      fail(`english: "${key}" counts as a plural form, by its ending, so "${pair}" is needed too`);
  }
  const own = checked("english", given, "en", given);

  const s = state();
  const there = s.words.get(namespace);
  if (there && !sameTexts(there.english, own))
    fail("the name is taken: it is registered with other English texts");
  const words = there ?? { english: own, locales: new Map(), keys: keysOf(namespace, own) };
  let added = !there;
  if (locale) {
    const { tag } = locale;
    if (tag === undefined) fail('locale.tag is missing: the language, such as "de"');
    if (!isTag(tag)) fail(`locale.tag: ${JSON.stringify(tag)} is not a language tag`);
    if (keyOf(tag) === "en") fail("locale.tag: English is the second argument, not a locale");
    const texts = checked("locale.texts", textsOf("locale.texts", locale.texts), tag, own);
    const before = words.locales.get(keyOf(tag));
    if (before && !sameTexts(before, texts))
      fail(`locale.texts: "${tag}" is registered already, with other texts`);
    if (!before) {
      words.locales.set(keyOf(tag), texts);
      added = true;
    }
  }
  if (added) {
    s.words.set(namespace, words);
    tell(s);
  }
  return words.keys as RegisteredMessages<N, keyof M & string>;
}

/** Whether `texts` has the text `key`, or the plural family of that name. */
const hasText = (texts: Texts, key: string): boolean =>
  textOf(texts, key) !== undefined || textOf(texts, `${key}_other`) !== undefined;

/**
 * Whether `key` is a key the translator has words for: a key of the English catalogue or one of
 * its plural families, or `namespace.key` of words a site registered (`registerMessages`). What
 * a key handed in at run time is checked by, before a view says it (a press's `said`, D143).
 */
export function isMessageKey(key: unknown): key is MessageKey | RegisteredKey {
  if (typeof key !== "string") return false;
  const dot = key.indexOf(".");
  if (dot < 0) return hasText(english, key);
  const words = state().words.get(key.slice(0, dot));
  return words !== undefined && hasText(words.english, key.slice(dot + 1));
}

/** The keys of a namespace, as `registerMessages` hands them out. */
function keysOf(namespace: string, english: Texts): RegisteredMessages<string, string> {
  return Object.freeze({
    key<const Key extends string>(key: Key) {
      if (!hasText(english, key))
        throw new TypeError(`key(${JSON.stringify(key)}): "${namespace}" has no such text`);
      return `${namespace}.${key}` as RegisteredKey<string, Key>;
    },
  });
}

function isTag(tag: unknown): boolean {
  try {
    return typeof tag === "string" && new Intl.Locale(tag).language !== "";
  } catch {
    return false;
  }
}

/** Whether two records have the same texts, whatever tag names their language. */
const sameTexts = (a: Spoken, b: Spoken): boolean =>
  Object.keys(a).length === Object.keys(b).length &&
  Object.entries(a).every(([key, text]) => key === "$lang" || textOf(b, key) === text);

/** The languages with a registered catalogue (English is built in and not listed). */
export function registeredLocales(): string[] {
  return [...state().catalogues.values()].map((c) => c.$lang);
}

/** Calls `listener` when a catalogue is registered; returns the way to stop. */
export function onLocales(listener: () => void): () => void {
  const s = state();
  s.listeners.add(listener);
  return () => s.listeners.delete(listener);
}

/** Language subtags that CLDR names otherwise. */
const LANGUAGE_ALIASES: Record<string, string> = { no: "nb", iw: "he" };

/** Regions whose Portuguese is `pt-PT`'s (CLDR's parent locales). */
const PORTUGAL = new Set(["AO", "CH", "CV", "FR", "GQ", "GW", "LU", "MO", "MZ", "ST", "TL"]);

/** CLDR's parent of a language-region, where it is not the language: `es-MX` is `es-419`. */
function parentOf(language: string, region: string | undefined): string | undefined {
  if (language === "es" && region && region !== "ES") return "es-419";
  if (language === "pt" && region && PORTUGAL.has(region)) return "pt-PT";
  if (language === "zh" && (region === "HK" || region === "MO")) return "zh-Hant";
  return undefined;
}

/** A tag's language (renamed as CLDR does), script (found by `maximize()` where the tag has none) and region. */
function partsOf(tag: string): { language: string; script?: string; region?: string } | undefined {
  let locale: Intl.Locale;
  try {
    locale = new Intl.Locale(tag.replaceAll("_", "-"));
  } catch {
    return undefined;
  }
  const language = LANGUAGE_ALIASES[locale.language] ?? locale.language;
  const { region } = locale;
  const script =
    locale.script ??
    new Intl.Locale([language, region].filter(Boolean).join("-")).maximize().script;
  return {
    language,
    ...(script ? { script } : {}),
    ...(region ? { region } : {}),
  };
}

/**
 * The tags a catalogue for `tag` may be registered under, closest first: with
 * `Intl.Locale.maximize()` finding the script (`zh-TW` is `zh-Hant-TW`), language-script-region,
 * language-script, language-region, CLDR's parent (`es-MX`: `es-419`), the language. A language
 * CLDR renames is renamed first (`no` is `nb`). Empty for a tag that is none.
 */
export function localeChain(tag: string): string[] {
  const parts = partsOf(tag);
  if (!parts) return [];
  const { language, script, region } = parts;
  const chain = [
    script && region ? `${language}-${script}-${region}` : undefined,
    script ? `${language}-${script}` : undefined,
    region ? `${language}-${region}` : undefined,
    parentOf(language, region),
    language,
  ].filter((t): t is string => t !== undefined);
  return [...new Set(chain)];
}

/** The language and script of a tag (`zh-Hant`, `pt-Latn`): what makes two tags one language. */
function scriptLanguage(tag: string): string {
  const parts = partsOf(tag);
  return (parts ? [parts.language, parts.script].filter(Boolean).join("-") : tag).toLowerCase();
}

/** Whether two tags are one language and script, whatever their regions: `pt-BR` and `pt`. */
export function sameLanguage(a: string, b: string): boolean {
  return scriptLanguage(a) === scriptLanguage(b);
}

/** What the language resolution needs of a node: both elements and shadow roots have these. */
interface NodeLike {
  parentNode?: NodeLike | null;
  host?: NodeLike;
  getAttribute?: (name: string) => string | null;
}

/** The node, its parents, and across a shadow root its host's, up to the document element. */
function lineage(node: NodeLike | null | undefined): NodeLike[] {
  const list: NodeLike[] = [];
  for (let n = node ?? null; n; n = n.parentNode ?? n.host ?? null)
    if (typeof n.getAttribute === "function") list.push(n);
  const root = typeof document === "undefined" ? undefined : document.documentElement;
  if (root && !list.includes(root as NodeLike)) list.push(root as NodeLike);
  return list;
}

/**
 * The language of a node: its own `lang`, else the nearest ancestor's across
 * shadow roots, else `<html lang>`, else `en`.
 */
export function resolveLanguage(node?: Node | null): string {
  for (const n of lineage(node as NodeLike | null | undefined)) {
    const lang = n.getAttribute?.("lang")?.trim();
    if (lang) return lang;
  }
  return "en";
}

/**
 * Calls `onChange` with the new language when the node's `lang`, an
 * ancestor's or `<html lang>` changes; returns the way to stop. A page that
 * switches its language re-renders its playgrounds.
 */
export function watchLanguage(node: Node, onChange: (language: string) => void): () => void {
  if (typeof MutationObserver === "undefined") return () => {};
  let last = resolveLanguage(node);
  const observer = new MutationObserver(() => {
    const next = resolveLanguage(node);
    if (next === last) return;
    last = next;
    onChange(next);
  });
  for (const n of lineage(node as NodeLike))
    observer.observe(n as Node, { attributes: true, attributeFilter: ["lang"] });
  return () => observer.disconnect();
}

/** What is registered for a language and its fallbacks, closest first. */
function chainOf<T>(registered: ReadonlyMap<string, T>, tag: string): T[] {
  return localeChain(tag).flatMap((t) => registered.get(keyOf(t)) ?? []);
}

/** The tag as `Intl` takes it; English when it is not a tag. */
function intlTag(tag: string): string {
  try {
    return Intl.getCanonicalLocales(tag.replaceAll("_", "-"))[0] ?? "en";
  } catch {
    return "en";
  }
}

const RTL = new Set(["ar", "he", "fa", "ur", "ps", "sd", "ug", "yi", "dv", "ckb", "ks", "prs"]);

/** The direction a language is written in. */
export function directionOf(tag: string): "ltr" | "rtl" {
  const locale = intlTag(tag);
  try {
    const l = new Intl.Locale(locale) as Intl.Locale & {
      getTextInfo?: () => { direction: string };
      textInfo?: { direction: string };
    };
    const info = l.getTextInfo?.() ?? l.textInfo;
    if (info) return info.direction === "rtl" ? "rtl" : "ltr";
    return RTL.has(l.language) ? "rtl" : "ltr";
  } catch {
    return "ltr";
  }
}

/**
 * What may reorder left-to-right text around it: a directional control (marks, embeddings,
 * overrides, isolates), or a letter of a script written right to left (the blocks of Unicode's
 * bidi classes R and AL, without the Arabic block's digits and number signs, classes AN and EN).
 */
const REORDERS =
  /\p{Bidi_Control}|(?![\u0600-\u0605\u0660-\u066c\u06f0-\u06f9])[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc\u{10800}-\u{10fff}\u{1e800}-\u{1efff}]/u;

/**
 * A value set between U+2068 FIRST STRONG ISOLATE and U+2069 POP DIRECTIONAL ISOLATE where its
 * direction may differ from the text's `dir`, so that it does not reorder its neighbours (a
 * Latin name before a number in Arabic): in right-to-left text every value; in left-to-right
 * text, one with a right-to-left letter or a directional control (D103).
 */
function isolate(value: string, dir: "ltr" | "rtl"): string {
  return dir === "rtl" || REORDERS.test(value) ? `\u2068${value}\u2069` : value;
}

/**
 * `{name}` replaced by its value, isolated by `isolate`. A name with no value stays as written.
 * `dir` is the direction the text is shown in, by default its language's.
 */
export function formatMessage(
  text: string,
  params: Params | undefined,
  locale: string,
  dir: "ltr" | "rtl" = directionOf(locale),
): string {
  if (!params || !text.includes("{")) return text;
  let numbers: Intl.NumberFormat | undefined;
  return text.replace(/\{([A-Za-z][A-Za-z0-9]*)\}/g, (whole, name: string) => {
    const value = params[name];
    if (value === undefined) return whole;
    let said: string;
    if (typeof value === "number") {
      numbers ??= new Intl.NumberFormat(intlLocale(locale));
      said = numbers.format(value);
    } else said = value;
    return isolate(said, dir);
  });
}

type DurationFormatCtor = new (
  locale: string,
  options: { style: string },
) => { format(parts: { minutes?: number; seconds: number }): string };

/** The texts one language has for the built-in keys, or for a namespace's. */
interface Voice {
  /** The language the texts are in: the closest registered, else `en`. */
  readonly lang: string;
  /** The tag every `Intl` formatter takes. */
  readonly locale: string;
  /** A text as written, but not English for another language. */
  own(key: string): string | undefined;
  /**
   * The one place a key and its values become text, undefined for a key there is none of. A
   * catalogue syntax other than `{name}` and plural suffixes (MessageFormat 2, once a
   * browser has it) would be another formatter behind this seam, chosen by the
   * catalogue, with the keys unchanged. `dir` is the direction the text is shown in.
   */
  say(key: string, params: Params | undefined, dir: "ltr" | "rtl"): string | undefined;
}

/** The voice of a language: `overrides` first, then what is registered for it, then English. */
function voiceOf(
  tag: string,
  registered: ReadonlyMap<string, Spoken>,
  source: Texts,
  overrides: Texts = {},
): Voice {
  const chain = chainOf(registered, tag);
  const lang = chain[0]?.$lang ?? "en";
  const asked = intlTag(tag);
  const locale = intlLocale(sameLanguage(asked, lang) ? asked : intlTag(lang));
  const plural = new Intl.PluralRules(locale);
  /** English only for an English language: another one asks for its own plural categories first. */
  const first = [overrides, ...chain, ...(partsOf(tag)?.language === "en" ? [source] : [])];
  const own = (key: string): string | undefined => {
    for (const texts of first) {
      const text = textOf(texts, key);
      if (text !== undefined) return text;
    }
    return undefined;
  };
  return {
    lang,
    locale,
    own,
    say(key, params, dir) {
      let text: string | undefined;
      const count = params?.["count"];
      if (typeof count === "number") {
        text = own(`${key}_${plural.select(count)}`) ?? own(`${key}_other`);
        text ??= textOf(source, `${key}_${plural.select(count) === "one" ? "one" : "other"}`);
      }
      text ??= own(key) ?? textOf(source, key);
      return text === undefined ? undefined : formatMessage(text, params, locale, dir);
    },
  };
}

/**
 * A translator for a language. `overrides` (an element's `messages`) win over
 * the registered catalogues, which win over English.
 *
 * Every `Intl` formatter takes `locale`: the tag asked for when a catalogue speaks that
 * language (script included, region free), else the language of the texts, so English words
 * are not set with another language's numbers. A site's registered words have a language of
 * their own: they can speak one that no catalogue does. Where the runtime lacks the texts'
 * language (Latin), `locale` is English: plurals and numbers follow English's rules, never the
 * runtime's default locale, a list is joined with commas and no English word, and a duration
 * is the catalogue's text.
 */
export function createTranslator(tag: string, overrides?: MessageOverrides): Translator {
  const { catalogues } = state();
  const voice = voiceOf(tag, catalogues, english, overrides);
  const { lang, locale, own } = voice;
  /** Whether `Intl` speaks the texts' language, so that its words (a list's "and") join them. */
  const spoken = sameLanguage(locale, lang);
  const dir =
    chainOf(catalogues, tag)
      .map((c) => c["@dir"])
      .find((d) => d === "ltr" || d === "rtl") ?? directionOf(lang);
  const voices = new Map<string, Voice>();
  /** The voice of a key with a dot, whose namespace is registered. */
  const registeredVoice = (namespace: string): Voice | undefined => {
    const words = state().words.get(namespace);
    const known = voices.get(namespace) ?? (words && voiceOf(tag, words.locales, words.english));
    if (known) voices.set(namespace, known);
    return known;
  };
  const say = (key: string, params?: Params): string => {
    const dot = key.indexOf(".");
    const said =
      dot < 0
        ? voice.say(key, params, dir)
        : registeredVoice(key.slice(0, dot))?.say(key.slice(dot + 1), params, dir);
    return said ?? key;
  };
  const t = say as Translator & {
    -readonly [K in keyof Translator]: Translator[K];
  };
  const numbers = new Map<string, Intl.NumberFormat>();
  const number = (value: number, options?: Intl.NumberFormatOptions) => {
    const id = JSON.stringify(options ?? {});
    const known = numbers.get(id);
    const f = known ?? new Intl.NumberFormat(locale, options);
    if (!known) numbers.set(id, f);
    return f.format(value);
  };
  Object.defineProperties(t, {
    locale: { value: locale },
    lang: { value: lang },
    dir: { value: dir },
    number: { value: number },
    list: {
      // Each item isolated, so that the list's own words set its direction (D103).
      value: (items: readonly string[]) => {
        const isolated = items.map((item) => isolate(item, dir));
        return spoken && typeof Intl.ListFormat === "function"
          ? new Intl.ListFormat(locale, { type: "conjunction" }).format(isolated)
          : isolated.join(", ");
      },
    },
    bytes: {
      value: (count: number) =>
        count < 1000
          ? t("sizeB", { n: count })
          : count < 1_000_000
            ? t("sizeKB", { n: Math.round(count / 1000) })
            : t("sizeMB", {
                n: Number((count / 1_000_000).toFixed(count < 10_000_000 ? 1 : 0)),
              }),
    },
    duration: {
      value: (ms: number) => {
        const total = Math.max(0, Math.round(ms / 1000));
        const m = Math.floor(total / 60);
        const s = total % 60;
        // The language's own texts first; else `Intl.DurationFormat` where the browser has it
        // and speaks the language; else English's. The texts (`durationSeconds`,
        // `durationMinutes`) stay until the browser floor includes `Intl.DurationFormat`
        // (docs/plan.md D103).
        const own_ = own(m > 0 ? "durationMinutes" : "durationSeconds");
        const Format = (Intl as unknown as { DurationFormat?: DurationFormatCtor }).DurationFormat;
        if (own_ === undefined && spoken && typeof Format === "function") {
          try {
            return new Format(locale, { style: "short" }).format(
              m > 0 ? { minutes: m, seconds: s } : { seconds: s },
            );
          } catch {
            // Fall through to the texts.
          }
        }
        return formatMessage(
          own_ ?? (m > 0 ? english.durationMinutes : english.durationSeconds),
          { m, s },
          locale,
          dir,
        );
      },
    },
  });
  return t;
}

/** What a catalogue's source offers: a `Catalog` does (`messages(tag)`). */
export interface CatalogueSource {
  messages(tag: string): Promise<Catalogue | undefined>;
}

/**
 * Loads and registers the catalogue for a language, or the closest one by `localeChain`,
 * from a built directory. Plain English (built in) and a language already registered are
 * not fetched; a regional English (`en-GB`, `en-XA`) may have a catalogue of its own, but
 * `en` itself is never asked for. A failure leaves English: a missing catalogue is not an error.
 */
export async function ensureLocale(tag: string, source: CatalogueSource): Promise<void> {
  const parts = partsOf(tag);
  if (parts?.language === "en" && !parts.region) return;
  const chain = localeChain(tag).filter((t) => t !== "en");
  const found = state().catalogues;
  if (chain.some((t) => found.has(keyOf(t)))) return;
  for (const candidate of chain) {
    try {
      const catalogue = await source.messages(candidate);
      if (catalogue) {
        registerLocale(catalogue);
        return;
      }
    } catch {
      // Not there, or not valid: the next candidate, then English.
    }
  }
}

/** Forgets every registered catalogue and every site's words (for tests). */
export function clearLocales(): void {
  const s = state();
  s.catalogues.clear();
  s.words.clear();
  tell(s);
}
