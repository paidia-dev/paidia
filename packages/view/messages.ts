// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The view's translator (docs/plan.md D81, D118): which language a view speaks, kept current.
 * The language is the `lang` the page chose, else the page's (the node's own `lang`, an
 * ancestor's across shadow roots, `<html lang>`, watched), else English. A catalogue the page
 * registers redraws the view; one the built directory lists is fetched when the language needs
 * it. Where the texts' language is not the page's, the view's root says its own `lang` and `dir`.
 */
import {
  type CatalogueSource,
  createTranslator,
  ensureLocale,
  type MessageOverrides,
  onLocales,
  resolveLanguage,
  sameLanguage,
  type Translator,
  watchLanguage,
} from "../core/i18n.ts";
import { tell } from "../core/tell.ts";

export interface ViewMessages {
  /** The translator now; read it at each draw. */
  translator(): Translator;
  /** `lang` and `dir` for the view's root: set only where the texts' language differs from the page's. */
  attrs(): { lang?: string; dir?: "ltr" | "rtl" };
  /** Tells the view when its words change: another language, a catalogue, new overrides. */
  subscribe(listener: () => void): () => void;
  /** What the view was given: `lang` and `messages`, and where catalogues come from. */
  configure(options: {
    lang?: string | undefined;
    overrides?: MessageOverrides | undefined;
    source?: CatalogueSource | undefined;
  }): void;
  /** Reads the page's language from `node`'s parent and follows it. */
  watch(node: Node): void;
  destroy(): void;
}

export function createViewMessages(): ViewMessages {
  const listeners = new Set<() => void>();
  let chosen: string | undefined;
  let overrides: MessageOverrides | undefined;
  let source: CatalogueSource | undefined;
  let detected = resolveLanguage();
  let translator = createTranslator(detected);
  let stopWatching: (() => void) | undefined;
  let asked: { lang: string; source: CatalogueSource } | undefined;

  const remake = () => {
    const lang = chosen || detected;
    translator = createTranslator(lang, overrides);
    if (source && (asked?.lang !== lang || asked.source !== source)) {
      asked = { lang, source };
      void ensureLocale(lang, source).catch(() => {});
    }
    tell(listeners);
  };
  const offLocales = onLocales(remake);

  return {
    translator: () => translator,
    attrs() {
      return sameLanguage(translator.lang, detected)
        ? {}
        : { lang: translator.lang, dir: translator.dir };
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    configure(options) {
      if (options.lang === chosen && options.overrides === overrides && options.source === source)
        return;
      chosen = options.lang;
      overrides = options.overrides;
      source = options.source;
      remake();
    },
    watch(node) {
      stopWatching?.();
      const from = node.parentNode ?? node;
      detected = resolveLanguage(from);
      stopWatching = watchLanguage(from, (language) => {
        detected = language;
        remake();
      });
      remake();
    },
    destroy() {
      stopWatching?.();
      offLocales();
      listeners.clear();
    },
  };
}
