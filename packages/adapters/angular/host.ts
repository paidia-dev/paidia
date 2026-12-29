// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * What the Angular component of an element runs (docs/plan.md D89, D127, D219): `wire`, called in
 * its constructor, gives the element the component's inputs after each rendering (in the browser
 * only), and tells the outputs what the element dispatches. The attributes are host bindings of the
 * component, so a server's HTML has them. Every state is a signal: no zone.js.
 */
import {
  afterNextRender,
  afterRenderEffect,
  booleanAttribute,
  DestroyRef,
  ElementRef,
  inject,
  type OutputEmitterRef,
  type Signal,
  untracked,
  type WritableSignal,
} from "@angular/core";
import { attributeOf, flagOf, Host, type Props, type Wiring } from "./generated/host.ts";
import { ownElement } from "./portals.ts";

/** The wiring of a component: its inputs by their field, its events by their output. */
export interface Spec<P = Record<string, unknown>> extends Wiring<P> {
  /** The outputs that emit the event itself, which its listener may cancel; another emits its detail. */
  readonly cancelable: readonly string[];
}

/** An input that is a number, given as one or as an attribute's text. */
export const numeric = (value: unknown): number | undefined =>
  value === undefined || value === null || value === "" ? undefined : Number(value);

/** An input of several words, given as one text or as a list. */
export const words = (
  value: string | readonly (string | number)[] | undefined,
): string | undefined => attributeOf(value);

/** An input that is a flag with words, `all` of them for `true` or the attribute alone. */
export const flag =
  (all: string) =>
  (value: boolean | string | readonly string[] | undefined): string | undefined =>
    flagOf(all, value);

/** An input that is a flag which a language may say too: a `false` is told from none. */
export const said = (value: unknown): boolean | undefined =>
  value === undefined || value === null ? undefined : booleanAttribute(value);

/** Wires `component` to its element. Call in the component's constructor. */
export function wire(component: object, spec: Spec): void {
  const members = component as Readonly<Record<string, unknown>>;
  const element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  // The views a site registered (itemView, controlView) are created with this component's injectors.
  ownElement(element);
  const names = [
    ...Object.keys(spec.attributes),
    ...spec.properties,
    ...spec.objects,
    ...(spec.value ? [spec.value] : []),
  ];
  const now = (): Props =>
    Object.fromEntries(names.map((name) => [name, (members[name] as Signal<unknown>)()]));
  const emit = (name: string, value: unknown) =>
    (members[name] as OutputEmitterRef<unknown>).emit(value);
  let host: Host | undefined;
  const offs: (() => void)[] = [];
  inject(DestroyRef).onDestroy(() => {
    for (const off of offs) off();
  });
  // The program is the element's children until the component is given one: none given is "".
  const none: Props = spec.value ? { [spec.value]: "" } : {};
  afterNextRender(() => {
    host = new Host(element, spec, none, (name, ...told) => {
      if (spec.events[name] === "playground-change") {
        const [code, detail] = told;
        // The model first: a listener of the output reads the value it follows. It holds the text
        // from here on, so what the page gives later is the page's own.
        host?.held(String(code));
        // The code may change while Angular renders (it writes an attribute), which allows no write.
        untracked(() => (members[String(spec.value)] as WritableSignal<string>).set(String(code)));
        emit(name, detail);
      } else emit(name, spec.cancelable.includes(name) ? told[1] : told[0]);
    });
    offs.push(host.start());
    host.give(untracked(now));
    if (spec.value === undefined) return;
    // The reader left the editor: a signal form marks the field touched.
    const left = (event: FocusEvent) => {
      if (event.relatedTarget !== element) emit("touch", undefined);
    };
    element.addEventListener("focusout", left);
    offs.push(() => element.removeEventListener("focusout", left));
  });
  afterRenderEffect(() => {
    const given = now();
    host?.give(given);
  });
}
