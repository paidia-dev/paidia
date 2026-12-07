/**
 * Translation (docs/plan.md D81, D103): which language a playground speaks, the
 * catalogues a page registered, and `Translator`, the function that turns a key
 * into text. A catalogue is a flat record (`packages/protocol/messages.ts`):
 * `{name}` placeholders, plurals as `key_one`/`key_other` chosen by
 * `Intl.PluralRules`, numbers through `Intl.NumberFormat`. There is no parser.
 *
 * The language is the page's, never the browser's: the element's own `lang`,
 * else the nearest ancestor's (across shadow roots), else `<html lang>`, else
 * `en`. `navigator.language` is not read, so a server renders what the browser
 * will. A catalogue is found by CLDR's rules (`localeChain`): `zh-TW` is `zh-Hant-TW`,
 * `zh-Hant`, `zh-TW`, `zh`; then English, key by key. Catalogues are page-wide and
 * shared by copies of the library.
 */
import { english } from "../protocol/messages-base.ts";
import type { Catalogue, MessageKey, MessageOverrides, Messages } from "../protocol/messages.ts";

import { settings } from "../kernel/index.ts";

export type { Catalogue, MessageKey, MessageOverrides, Messages };

/** Values for a message's `{name}`s; numbers are formatted for the language. */
export type Params = Readonly<Record<string, string | number>>;

/** Turns a key into text in one language. */
export interface Translator {
  (key: MessageKey, params?: Params): string;
  /** The tag every `Intl` formatter takes: the language asked for, or the text's when no catalogue has it. */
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

interface State {
  catalogues: Map<string, Catalogue>;
  listeners: Set<() => void>;
}

const KEY = Symbol.for("paidia.messages");

/** The catalogues of `configure({ messages })` already registered. */
const seen = new WeakSet<object>();

function state(): State {
  const g = globalThis as unknown as Record<symbol, State | undefined>;
  g[KEY] ??= { catalogues: new Map(), listeners: new Set() };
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

/** The catalogues for a language and its fallbacks, closest first. */
function catalogueChain(tag: string): Catalogue[] {
  const found = state().catalogues;
  return localeChain(tag).flatMap((t) => {
    const c = found.get(keyOf(t));
    return c ? [c] : [];
  });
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

/** `{name}` replaced by its value. A name with no value stays as written. */
export function formatMessage(text: string, params: Params | undefined, locale: string): string {
  if (!params || !text.includes("{")) return text;
  let numbers: Intl.NumberFormat | undefined;
  return text.replace(/\{([A-Za-z][A-Za-z0-9]*)\}/g, (whole, name: string) => {
    const value = params[name];
    if (value === undefined) return whole;
    if (typeof value !== "number") return value;
    numbers ??= new Intl.NumberFormat(locale);
    return numbers.format(value);
  });
}

type DurationFormatCtor = new (
  locale: string,
  options: { style: string },
) => { format(parts: { minutes?: number; seconds: number }): string };

/**
 * The one place a key and its values become text: `(key, params) => string`. A
 * catalogue syntax other than `{name}` and plural suffixes (MessageFormat 2, once a
 * browser has it) would be another formatter behind this seam, chosen by the
 * catalogue, with the keys unchanged.
 */
type Formatter = (key: string, params?: Params) => string;

/**
 * A translator for a language. `overrides` (an element's `messages`) win over
 * the registered catalogues, which win over English.
 *
 * Every `Intl` formatter takes `locale`: the tag asked for when a catalogue speaks that
 * language (script included, region free), else the language of the texts, so English words
 * are not set with another language's numbers.
 */
export function createTranslator(tag: string, overrides?: MessageOverrides): Translator {
  const chain = catalogueChain(tag);
  const parts = partsOf(tag);
  const speaksEnglish = parts?.language === "en";
  const lang = chain[0]?.$lang ?? "en";
  const asked = intlTag(tag);
  const locale = sameLanguage(asked, lang) ? asked : intlTag(lang);
  const dir =
    chain.map((c) => c["@dir"]).find((d) => d === "ltr" || d === "rtl") ?? directionOf(lang);
  const plural = new Intl.PluralRules(locale);
  const english_ = english as unknown as Record<string, string>;
  /** A text from the element, the catalogues, and English only for an English language. */
  const own = (key: string): string | undefined => {
    const fromElement = (overrides as Record<string, string | undefined> | undefined)?.[key];
    if (fromElement !== undefined) return fromElement;
    for (const c of chain) {
      const text = (c as unknown as Record<string, string | undefined>)[key];
      if (text !== undefined) return text;
    }
    return speaksEnglish ? english_[key] : undefined;
  };
  const lookup = (key: string) => own(key) ?? (english_[key] as string);
  const format: Formatter = (key, params) => {
    let text: string | undefined;
    const count = params?.["count"];
    if (typeof count === "number") {
      text = own(`${key}_${plural.select(count)}`) ?? own(`${key}_other`);
      text ??= english_[`${key}_${plural.select(count) === "one" ? "one" : "other"}`];
    }
    return formatMessage(text ?? lookup(key), params, locale);
  };
  const t = ((key: MessageKey, params?: Params): string => format(key, params)) as Translator & {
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
      value: (items: readonly string[]) =>
        typeof Intl.ListFormat === "function"
          ? new Intl.ListFormat(locale, { type: "conjunction" }).format(items)
          : items.join(", "),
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
        // The language's own texts first; else `Intl.DurationFormat` where the browser has it;
        // else English's. The texts (`durationSeconds`, `durationMinutes`) stay until the
        // browser floor includes `Intl.DurationFormat` (docs/plan.md D103).
        const own_ = own(m > 0 ? "durationMinutes" : "durationSeconds");
        const Format = (Intl as unknown as { DurationFormat?: DurationFormatCtor }).DurationFormat;
        if (own_ === undefined && typeof Format === "function") {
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

/** Forgets every registered catalogue (for tests). */
export function clearLocales(): void {
  state().catalogues.clear();
  for (const listener of [...state().listeners]) listener();
}
