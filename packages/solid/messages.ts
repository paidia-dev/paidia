/**
 * The view's translator (docs/plan.md D81): which language a playground
 * speaks, kept current, and the function every component says its words
 * through. The language is the `lang` prop, else the page's (the node's own
 * `lang`, an ancestor's across shadow roots, `<html lang>`, watched), else
 * English. A catalogue the page registers re-renders the view; one the built
 * directory lists is fetched when the language needs it. When the texts' language
 * is not the page's, the view's root says its own `lang` and `dir` (`attrs`).
 */
import {
  type Accessor,
  createContext,
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
  untrack,
  useContext,
} from "solid-js";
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

/** A translator that reads a reactive one at each call, so a component calls `t("run")` in its JSX. */
export function delegate(get: Accessor<Translator>): Translator {
  const t = ((key, params) => get()(key, params)) as Translator;
  Object.defineProperties(t, {
    locale: { get: () => get().locale },
    lang: { get: () => get().lang },
    dir: { get: () => get().dir },
    number: { value: (...args: Parameters<Translator["number"]>) => get().number(...args) },
    list: { value: (items: readonly string[]) => get().list(items) },
    bytes: { value: (count: number) => get().bytes(count) },
    duration: { value: (ms: number) => get().duration(ms) },
  });
  return t;
}

/** Provides a translator to a subtree: `<MessagesContext value={t}>`. */
export const MessagesContext = createContext<Translator | null>(null);

/**
 * The translator of the nearest playground view. Outside one (an item drawn on
 * its own), English, or the page's language where `<html lang>` says one.
 */
export function useMessages(): Translator {
  return useContext(MessagesContext) ?? standalone;
}

const standalone = delegate(() => createTranslator(resolveLanguage()));

export interface MessagesOptions {
  /** The language the page chose with a `lang` prop (else the node's). */
  lang?: () => string | undefined;
  /** A partial catalogue for this view only. */
  overrides?: () => MessageOverrides | undefined;
  /** Where a catalogue the built directory lists is fetched from. */
  source?: () => CatalogueSource | undefined;
  /**
   * Take the enclosing view's translator when there is one and this view was
   * given no `lang` or `messages` of its own (an output pane inside a playground).
   */
  inherit?: boolean;
}

/**
 * The translator of one view. Call `watch(node)` once the view is in the DOM
 * (in `onSettled`): the language is then read from there and followed.
 */
export function createMessages(options: MessagesOptions = {}): {
  t: Translator;
  watch: (node: Node) => void;
  /** `lang` and `dir` for the view's root: set only where the texts' language differs from the page's. */
  attrs: () => { lang?: string; dir?: "ltr" | "rtl" };
} {
  const parent = options.inherit ? useContext(MessagesContext) : null;
  if (parent && !untrack(() => options.lang?.() || options.overrides?.()))
    return { t: parent, watch: () => {}, attrs: () => ({}) };
  const [detected, setDetected] = createSignal(resolveLanguage());
  const [version, setVersion] = createSignal(0);
  const language = () => options.lang?.() || detected();
  const off = onLocales(() => setVersion((v) => v + 1));
  onCleanup(off);
  createEffect(
    () => ({ lang: language(), source: options.source?.() }),
    ({ lang, source }) => {
      if (source) void ensureLocale(lang, source).catch(() => {});
    },
  );
  const translator = createMemo(() => {
    version();
    return createTranslator(language(), options.overrides?.());
  });
  return {
    t: delegate(translator),
    attrs: () => {
      const spoken = translator();
      return sameLanguage(spoken.lang, detected()) ? {} : { lang: spoken.lang, dir: spoken.dir };
    },
    watch(node) {
      // From the view's parent: the view's own root may carry the `lang` it sets itself (`attrs`).
      const from = node.parentNode ?? node;
      setDetected(resolveLanguage(from));
      onCleanup(watchLanguage(from, setDetected));
    },
  };
}
