// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * What the Solid wrapper of an element runs (docs/plan.md D127, D219): `renderHost` renders the
 * element from its wiring, with `dynamic` and no JSX, and wires it. Solid 2.
 *
 * - Each attribute is read where Solid tracks it, so it follows its prop, and the server's HTML has
 *   it. So has it the program, as the static view `<pre><code>`, made once from the first value: the
 *   element reads a later change of its children as the page's new text.
 * - The listeners, the properties and the program go to the element once it is there, after
 *   hydration, and before or after the element is defined (it takes over a property that was set on
 *   it before): Solid 2 has no `prop:` or `on:` namespace.
 * - A prop the element does not know (`id`, `class`, `onClick`, `data-*`) goes to it as it is; `style`
 *   does not (the page's policy refuses a `style` attribute), nor does an HTML text.
 */
import {
  createComponent,
  createEffect,
  createMemo,
  createRoot,
  getOwner,
  merge,
  omit,
  onSettled,
  runWithOwner,
} from "solid-js";
import { applyRef, dynamic, insert, type JSX } from "@solidjs/web";
import { Host, type Props, textOf, type Wiring, whole } from "./generated/host.ts";
import { adopt } from "./portals.ts";

/** The wiring of a component whose slots and events are props. */
export interface Spec<P = Record<string, unknown>> extends Wiring<P> {
  /** Slot prop to slot name. */
  readonly slots: { readonly [K in keyof P]?: string };
}

/** An element made with `dynamic`, which renders on a server and hydrates; a getter among `props` is tracked. */
const make = (component: string, props: object): JSX.Element =>
  createComponent(
    dynamic(() => component),
    props as never,
  );

export function renderHost(spec: Spec, given: object): JSX.Element {
  const props = given as Props;
  let element: Element | undefined;
  let host: Host | undefined;
  /** What the component gives the element, by prop. */
  const wired = [
    ...Object.keys(spec.attributes),
    ...spec.properties,
    ...spec.objects,
    ...(spec.value ? [spec.value, "defaultValue"] : []),
  ];
  const now = () => whole(spec, Object.fromEntries(wired.map((name) => [name, props[name]])));
  /** The props of the first rendering, kept: a later one makes no other static view. */
  const first = createMemo<Props>((kept) => kept ?? now());
  let latest: Props | undefined;
  createEffect(now, (next) => {
    latest = next;
    host?.give(next);
  });

  // The views a site registered (itemView, controlView) are drawn into their hosts, each in a root
  // under this component's owner, so the app's contexts reach them.
  const owner = getOwner();
  const roots = new Map<Element, () => void>();
  onSettled(() => {
    if (!element) return;
    const release = adopt(element, {
      add: (entry) => {
        roots.get(entry.host)?.();
        roots.set(
          entry.host,
          runWithOwner(owner, () =>
            createRoot((dispose) => {
              insert(entry.host, entry.render);
              return dispose;
            }),
          ) as () => void,
        );
      },
      remove: (at) => {
        roots.get(at)?.();
        roots.delete(at);
      },
    });
    host = new Host(element, spec, first(), (name, ...told) => {
      const handler = props[name];
      if (typeof handler === "function") handler(...told);
    });
    const stop = host.start();
    if (latest) host.give(latest);
    return () => {
      stop();
      release();
      for (const dispose of roots.values()) dispose();
      roots.clear();
    };
  });

  const own = {
    ref: (el: Element) => {
      element = el;
      const page = props["ref"];
      if (page) applyRef(page as never, el);
    },
    // The static view, then each slot's content in an element of its own, which the element's sheet
    // shows with `display: contents`.
    get children() {
      return [
        props["children"] ??
          (() => {
            const text = spec.value && (first()[spec.value] ?? first()["defaultValue"]);
            if (text === undefined || text === null) return undefined;
            const { language } = first();
            const code = {
              class: language ? `language-${language}` : undefined,
              children: `${text}\n`,
            };
            return make("pre", { children: make("code", code) });
          }),
        ...Object.entries(spec.slots).map(([prop, slot]) => () => {
          if (props[prop] === undefined) return undefined;
          return make("span", { slot, children: props[prop] as JSX.Element });
        }),
      ];
    },
  };
  for (const [prop, attribute] of Object.entries(spec.attributes))
    if (attribute !== undefined)
      Object.defineProperty(own, attribute, {
        enumerable: true,
        get: () => {
          const text = textOf(spec, props, prop);
          return text !== undefined && spec.booleans.includes(prop) ? true : text;
        },
      });
  const handled = [
    ...wired,
    ...Object.keys(spec.events),
    ...Object.keys(spec.slots),
    ...["style", "innerHTML", "textContent"],
  ];
  return make(spec.tag, merge(omit(props, ...handled), own));
}
