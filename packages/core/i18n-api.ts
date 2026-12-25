/**
 * `@paidia/core/i18n` (docs/plan.md D81, D103, D150): the languages and the words a site adds, and the
 * translator for a page that draws its own interface, listed by hand. The logic is `i18n.ts`.
 */
export {
  type Catalogue,
  createTranslator,
  type MessageKey,
  type MessageOverrides,
  type Messages,
  type Params,
  type RegisteredKey,
  type RegisteredLocale,
  type RegisteredMessages,
  registerLocale,
  registerMessages,
  resolveLanguage,
  type Translator,
  watchLanguage,
} from "./i18n.ts";
