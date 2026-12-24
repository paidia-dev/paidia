"use client";
// SPDX-License-Identifier: MIT OR Apache-2.0
// A copy of `packages/adapters/shared/use-host.ts`. Do not edit: `node packages/adapters/gen/write.ts --write`.
/**
 * What the React and Preact wrappers share (docs/plan.md D127, D219): one component that renders an
 * element from its wiring and wires it in layout effects, which run after hydration too, and before
 * or after the element is defined (the element takes over a property that was set on it before).
 *
 * - The attributes are rendered, so the server's HTML has them; so is the program, as the static view
 *   `<pre><code>`, made once from the first value: the element reads a later change of its children
 *   as the page's new text.
 * - Each named slot is a prop, drawn in a `<span slot>`, which the element's sheet shows with
 *   `display: contents`.
 * - A prop the element does not know (`id`, `className`, `onClick`, `data-*`) goes to it as it is;
 *   `style` does not (the page's policy refuses a `style` attribute), nor does an HTML text.
 *
 * `gen/` puts a copy of this file in both packages, `<framework>/generated/use-host.ts`; each gives
 * its framework's functions in its own `host.ts`.
 */
import { attributesOf, Host, type Props, type Wiring } from "./host.ts";

/** The wiring of a component whose slots and events are props. */
export interface Spec<P = Record<string, unknown>> extends Wiring<P> {
  /** Slot prop to slot name. */
  readonly slots: { readonly [K in keyof P]?: string };
}

interface Ref<T> {
  current: T;
}

/** The functions of React and of Preact that a component is made with; `N` is what it renders. */
export interface Kit<N> {
  createElement(type: unknown, props: object | null, ...children: unknown[]): N;
  useCallback<F>(callback: F, deps: readonly unknown[]): F;
  useLayoutEffect(effect: () => undefined | (() => void), deps?: readonly unknown[]): void;
  useRef<T>(first: T): Ref<T>;
  useState<T>(first: () => T): readonly [T, unknown];
  /** Draws the views a site registered (`itemView`, `controlView`) after the element's children. */
  readonly Outlet: unknown;
  /** The name of the class among the framework's attributes. */
  readonly className: "class" | "className";
}

/** A ref the page gave: a function, which may return its cleanup, or an object. */
type PageRef = ((el: Element | null) => unknown) | Ref<unknown> | null | undefined;

/** The props the component handles itself, or refuses: the element is not given them as they are. */
const own = (spec: Spec): ReadonlySet<string> =>
  new Set([
    ...["children", "dangerouslySetInnerHTML", "defaultValue", "ref", "style"],
    ...[spec.attributes, spec.events, spec.slots].flatMap((names) => Object.keys(names)),
    ...spec.properties,
    ...(spec.value ? [spec.value] : []),
  ]);

/** The static view: the program as the page gave it first. */
function firstView<N>({ createElement, className }: Kit<N>, spec: Wiring, props: Props): N | null {
  const text = spec.value && (props[spec.value] ?? props["defaultValue"]);
  if (text === undefined || text === null) return null;
  const { language } = props;
  const attributes = language ? { [className]: `language-${language}` } : null;
  return createElement("pre", null, createElement("code", attributes, `${text}\n`));
}

export function useElement<N>(kit: Kit<N>, spec: Spec, props: Props, given: unknown): N {
  const { createElement, useCallback, useLayoutEffect, useRef, useState } = kit;
  const element = useRef<Element | null>(null);
  const host = useRef<Host | undefined>(undefined);
  const latest = useRef(props);
  const [view] = useState(() => firstView(kit, spec, props));
  const [handled] = useState(() => own(spec));
  // A callback ref's cleanup is kept: the framework calls it, in place of the ref with `null`.
  const ref = useCallback(
    (el: Element | null) => {
      element.current = el;
      const page = given as PageRef;
      if (typeof page !== "function") {
        if (page) page.current = el;
        return;
      }
      const cleanup = page(el);
      if (typeof cleanup !== "function") return;
      return () => {
        element.current = null;
        cleanup();
      };
    },
    [given],
  );
  useLayoutEffect(() => {
    latest.current = props;
    return undefined;
  });
  // The listeners, once per element: each calls the handler of the latest rendering.
  useLayoutEffect(() => {
    if (!element.current) return undefined;
    host.current ??= new Host(element.current, spec, latest.current, (name, ...told) => {
      const handler = latest.current[name];
      if (typeof handler === "function") handler(...told);
    });
    return host.current.start();
  }, []);
  useLayoutEffect(() => {
    host.current?.give(props);
    return undefined;
  });

  const attributes: Record<string, unknown> = { ...attributesOf(spec, props, true), ref };
  for (const [name, value] of Object.entries(props))
    if (!handled.has(name)) attributes[name] = value;
  const slots = Object.entries(spec.slots).map(([prop, slot]) =>
    props[prop] === undefined ? null : createElement("span", { slot }, props[prop]),
  );
  return createElement(
    spec.tag,
    attributes,
    props["children"] ?? view,
    ...slots,
    createElement(kit.Outlet, { owner: element }),
  );
}
