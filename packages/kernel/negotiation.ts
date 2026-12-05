/**
 * What the host tells a worker at `initialize` (docs/plan.md D84, docs/protocol.md
 * §4.1): the features it understands, and the language the page shows its
 * interface in (LSP's `locale`). No DOM and no editor.
 */
import { isLocaleTag } from "../protocol/index.ts";
import type { Channel } from "./channel.ts";

/**
 * The features this host names: the protocol additions it can take. None yet:
 * the host sends and takes only what version 1 had, plus what outputs and the
 * manifest declare (`takes`, `options`, `follow`, `project`, `l10n`).
 */
export const HOST_FEATURES_NAMED: readonly string[] = [];

/**
 * `channel`, with `locale` put into the params of the `initialize` request that
 * passes through, if it is a language tag. A locale no one can read is
 * dropped: the worker then has none, as before.
 */
export function withLocale(channel: Channel, locale: string | undefined): Channel {
  if (!isLocaleTag(locale)) return channel;
  return {
    send: (text) => {
      try {
        const message = JSON.parse(text) as { method?: unknown; id?: unknown; params?: unknown };
        if (
          message.method === "initialize" &&
          message.id !== undefined &&
          typeof message.params === "object" &&
          message.params !== null
        ) {
          channel.send(JSON.stringify({ ...message, params: { ...message.params, locale } }));
          return;
        }
      } catch {
        // Not JSON: the channel's own receiver says so.
      }
      channel.send(text);
    },
    subscribe: (h) => channel.subscribe(h),
    unsubscribe: (h) => channel.unsubscribe(h),
  };
}
