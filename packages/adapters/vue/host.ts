// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * What the Vue wrapper of an element runs (docs/plan.md D89, D219): `useHost` renders the element
 * from its wiring and wires it. The attributes are rendered, so the server's HTML has them; so is
 * the program, as the static view `<pre><code>`, made once from the first value: the element reads a
 * later change of its children as the page's new text. The listeners, the properties and the program
 * go to the element after mounting, which follows hydration and is before or after the element is
 * defined (it takes over a property that was set on it before).
 */
import { h, onBeforeUnmount, onMounted, shallowRef, type VNode, watchPostEffect } from "vue";
import { attributesOf, Host, type Props, type Wiring, whole } from "./generated/host.ts";
import { adopt, drawPortals, newPortals } from "./portals.ts";

/** The wiring of a component: its events by the name it emits them under, its slots by theirs. */
export interface Spec<P = Record<string, unknown>> extends Wiring<P> {
  readonly slots: readonly string[];
}

type Slots = Readonly<Record<string, ((...given: never[]) => VNode[]) | undefined>>;

/** What a component's `setup` is given beside its props. */
interface Context {
  readonly attrs: Readonly<Record<string, unknown>>;
  // Any component's own: typed by its `emits`.
  emit(event: never, ...given: never[]): void;
  expose(exposed: Record<string, unknown>): void;
  readonly slots: object;
}

/** The static view: the program as the page gave it first. */
function firstView(spec: Spec, props: Props): VNode[] {
  const text = spec.value && (props[spec.value] ?? props["defaultValue"]);
  if (text === undefined || text === null) return [];
  const { language } = props;
  const attributes = language ? { class: `language-${language}` } : null;
  return [h("pre", null, [h("code", attributes, `${text}\n`)])];
}

/** The component's render function; `element`, the custom element, is exposed. */
export function useHost(spec: Spec, given: object, context: Context): () => VNode {
  const props = given as Props;
  const slots = context.slots as Slots;
  const emit = context.emit as (event: string, ...told: unknown[]) => void;
  const element = shallowRef<Element | null>(null);
  // The views a site registered (itemView, controlView) are teleported by this component.
  const portals = newPortals();
  const text = spec.value && (props[spec.value] ?? props["defaultValue"]);
  const first = { ...props };
  context.expose({ element });
  let host: Host | undefined;
  let stop = (): void => {};
  onMounted(() => {
    const el = element.value;
    if (!el) return;
    const release = adopt(el, portals);
    host = new Host(el, spec, first, (name, ...told) => {
      // `v-model` first: a handler of `@input` reads the value it follows.
      if (name === "input") emit("update:modelValue", told[0]);
      emit(name, ...told);
    });
    const leave = host.start();
    // The effect below ran before this, with no host yet.
    host.give(whole(spec, props));
    stop = () => {
      leave();
      release();
    };
  });
  onBeforeUnmount(() => stop());
  watchPostEffect(() => {
    // Every prop is read, so a change of any, or within one, runs this again.
    const now = whole(spec, props);
    host?.give(now);
  });
  return () => {
    const attributes: Record<string, unknown> = { ...attributesOf(spec, props, ""), ref: element };
    // `id`, `class`, `data-*`, the page's listeners; `style` is the page's policy to refuse.
    for (const [name, value] of Object.entries(context.attrs))
      if (name !== "style") attributes[name] = value;
    const view = slots["default"]?.() ?? (text === undefined ? [] : firstView(spec, first));
    // A slot's content goes in an element of its own, which the element's sheet shows with `display: contents`.
    const named = spec.slots.flatMap((slot) => {
      const content = slots[slot];
      return content ? [h("span", { slot }, content())] : [];
    });
    return h(spec.tag, attributes, [...view, ...named, ...drawPortals(portals)]);
  };
}
