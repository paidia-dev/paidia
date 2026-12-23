/// <reference types="vite/client" />
/**
 * What the element implementations share (docs/plan.md D69): the
 * constructed stylesheets, events on the host, `playground-render`, and states
 * for CSS (`:state(name)`).
 */
import type { MessageOverrides } from "../core/i18n.ts";
import { warnUnknownKeys } from "../core/message-keys.ts";
import { isMetaKey } from "../data/messages-base.ts";
import { adoptStyles, sheetOf } from "../core/styles.ts";
import css from "../view/playground.css?raw";

/** What function needs, from `playground.css`: it stays when a page drops the default look. */
const body = css.slice(css.indexOf("/*! required:begin */"), css.indexOf("/*! required:end */"));
const required = `:host { display: block; }\n:host([hidden]) { display: none; }\n${body}`;
/** `<paidia-control>` sits in a line of text, and goes when its control does not apply. */
const inlineRequired = `:host { display: inline-block; }\n:host([hidden]), :host(:state(unavailable)) { display: none; }\n${body}`;

let sheets: { required: CSSStyleSheet; defaults: CSSStyleSheet; inline: CSSStyleSheet } | undefined;

/**
 * Gives a shadow root its stylesheets (docs/plan.md D76): what function needs,
 * the default look unless the host has `unstyled` or the page turned it off,
 * and the sheets the page added. Constructed stylesheets: no `<style>` element,
 * so no page policy is involved.
 */
export function adoptElementStyles(
  root: ShadowRoot,
  host: HTMLElement,
  options: { inline?: boolean } = {},
): void {
  sheets ??= {
    required: sheetOf(required),
    defaults: sheetOf(css),
    inline: sheetOf(inlineRequired),
  };
  adoptStyles(root, {
    required: options.inline ? sheets.inline : sheets.required,
    defaults: sheets.defaults,
    unstyled: () => host.hasAttribute("unstyled"),
  });
}

/** A bubbling, composed event on the host. */
export function fire(host: HTMLElement, type: string, detail: unknown): void {
  host.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
}

/**
 * Fires `playground-render` on the host after a draw changed the size of
 * `target`. The first size is reported too: a page that sizes a frame to it
 * hears of it.
 */
export function watchSize(host: HTMLElement, target: Element): () => void {
  if (typeof ResizeObserver === "undefined") return () => {};
  let last = "";
  const observer = new ResizeObserver(() => {
    const box = target.getBoundingClientRect();
    const size = `${Math.round(box.width)}x${Math.round(box.height)}`;
    if (size === last) return;
    last = size;
    fire(host, "playground-render", { width: box.width, height: box.height });
  });
  observer.observe(target);
  return () => observer.disconnect();
}

/** Sets exactly these states on an element (a `CustomStateSet`, where the browser has one). */
export function setStates(states: Set<string> | undefined, wanted: Iterable<string>): void {
  if (!states) return;
  const next = new Set(wanted);
  for (const state of [...states]) if (!next.has(state)) states.delete(state);
  for (const state of next) states.add(state);
}

/**
 * What a page set as an element's `messages`: an object of texts. Anything else
 * (null, a non-object) clears it, and a value that is not a string is dropped. The console
 * names a key that does not exist.
 */
export function messagesOf(value: unknown): MessageOverrides | undefined {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return undefined;
  const texts = Object.entries(value).filter(
    ([key, text]) => !isMetaKey(key) && typeof text === "string",
  );
  if (texts.length === 0) return undefined;
  const given = Object.fromEntries(texts) as MessageOverrides;
  warnUnknownKeys(given);
  return given;
}

/** The words of an attribute: `"run lines"` is `["run", "lines"]`. */
export function words(value: string | null | undefined): string[] {
  return (value ?? "").trim().split(/\s+/).filter(Boolean);
}
