/**
 * The words below a playground whose own code does not come though its server answers (docs/plan.md D247),
 * in the page's language. A chunk of its own, which only such a page asks for.
 */
import {
  createTranslator,
  ensureLocale,
  type MessageOverrides,
  resolveLanguage,
} from "../core/i18n.ts";
import { packageIndex } from "../kernel/index.ts";

/** That the page should be loaded again, as the playground in `host` would say it. */
export async function notLoadedWords(host: Element): Promise<string> {
  const tag = resolveLanguage(host);
  await ensureLocale(tag, packageIndex(host.getAttribute("base") ?? undefined));
  const { messages } = host as { messages?: MessageOverrides };
  return createTranslator(tag, messages)("pageUpdated");
}
