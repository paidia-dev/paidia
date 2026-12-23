// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Which catalogues speak a language, and in which order a text is looked up in them
 * (docs/plan.md D103, D204). The tags come from CLDR's rules (`localeChain`). The page asks it at
 * run time (`packages/core/i18n.ts`), and `paidia site` when it lays a site's own words over the
 * shipped catalogues (`packages/build/site.ts`), so both follow one rule. The titles of a language
 * package follow it too (`titles.ts`, D205).
 */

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
export function partsOf(
  tag: string,
): { language: string; script?: string; region?: string } | undefined {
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

/** The key a catalogue is kept under: its tag in lower case, `_` as `-`, the language as CLDR names it. */
export const localeKey = (tag: string): string =>
  tag
    .toLowerCase()
    .replaceAll("_", "-")
    .replace(/^[a-z]+/, (language) => LANGUAGE_ALIASES[language] ?? language);

/**
 * The catalogues that speak `tag`, in the order a text is looked up in them. Each of `layers`
 * holds catalogues by `localeKey`, and a layer lies over the ones after it: the first one's
 * closest tag, its next (`localeChain`), then the second layer's. So words for `pt` in the first
 * layer come before a catalogue for `pt-BR` in the second. What is in another script of the
 * language (`zh`, Simplified, for `zh-TW`) comes after all that is in the asked one.
 */
export function cataloguesFor<T extends { readonly $lang: string }>(
  layers: readonly ReadonlyMap<string, T>[],
  tag: string,
): T[] {
  const keys = localeChain(tag).map(localeKey);
  const found = layers.flatMap((layer) => keys.flatMap((key) => layer.get(key) ?? []));
  const other = (catalogue: T) => Number(!sameLanguage(catalogue.$lang, tag));
  return found.sort((a, b) => other(a) - other(b));
}

/** Of `files` by language tag, those that speak `tag`, the closest first, each with its tag. */
export const filesThatSpeak = <F extends object>(
  files: Readonly<Record<string, F>>,
  tag: string,
): (F & { readonly $lang: string })[] => {
  const byKey = Object.entries(files).map(
    ([$lang, file]) => [localeKey($lang), { ...file, $lang }] as const,
  );
  return cataloguesFor([new Map(byKey)], tag);
};
