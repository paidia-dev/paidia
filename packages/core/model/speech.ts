/**
 * The language a playground's titles are in (docs/plan.md D205): the `locale` it was given, which the
 * package's worker is told too. Where nobody gave one it is the page's, and follows it: at the place
 * the playground is shown (`attach()`), before that at its element, else `<html lang>`. A view's labels
 * are in the language of the same place, so a reader meets one language.
 */
import { resolveLanguage, watchLanguage } from "../page-language.ts";
import type { Parts } from "./parts.ts";
import { refresh } from "./state.ts";

/** `options.locale` is given, or was taken away: then the page's language counts, from now on. */
export function chooseLanguage(me: Parts): void {
  me.session.offLanguage?.call(me.model);
  me.session.offLanguage = undefined;
  const { locale, element } = me.options;
  // No page (a server): the titles stay the package's own.
  if (locale !== undefined || typeof document === "undefined") {
    speakIn(me, locale);
    return;
  }
  const place =
    me.session.place ?? (element instanceof Element ? element : document.documentElement);
  me.session.offLanguage = watchLanguage(place, (language) => speakIn(me, language));
  speakIn(me, resolveLanguage(place));
}

/**
 * The editor goes into `host`, a part of `page`: the page's language there counts, where no `locale`
 * was given. The same host without a `page`, after a `detach()`, is in the one named before.
 */
export function placeLanguage(me: Parts, host: Node, page?: Node): void {
  if (typeof document === "undefined" || (!page && me.session.place?.contains(host))) return;
  me.session.place = page ?? host;
  if (!me.session.offLanguage) return;
  delete me.options.locale;
  chooseLanguage(me);
}

function speakIn(me: Parts, locale: string | undefined): void {
  if (locale === undefined) delete me.options.locale;
  else me.options.locale = locale;
  if (locale === me.session.spokenIn) return;
  me.session.spokenIn = locale;
  void speak(me);
}

/** Reads the titles again: in another language, or after the site gave titles of its own. */
export async function speak(me: Parts): Promise<void> {
  // A connection that is being opened reads them again before it is the model's.
  me.session.spoken++;
  const { conn } = me.session;
  const before = conn?.package.manifest;
  await conn?.speak(me.options.locale);
  if (me.disposed || me.session.conn !== conn || conn?.package.manifest === before) return;
  refresh(me, true);
}
