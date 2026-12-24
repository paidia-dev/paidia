/**
 * The Angular wrapper (docs/plan.md D89, D127), printed from the elements' API:
 * `packages/adapters/angular/generated/components.ts`. One standalone component per element, on
 * the element's own selector, with `<ng-content />` for a template: the element's children
 * (its static view, a slot's `<span slot>`) are the page's, as in any Angular template. It is a
 * component, not a directive, because Angular's template checker accepts a custom element's tag
 * without `CUSTOM_ELEMENTS_SCHEMA` only where a component matches it; `[formField]` itself binds
 * either (it looks for a `value` model on any directive of the node). It
 *
 * - has signal inputs for the attributes and the properties that are not text, `output()`s for
 *   the events, and `value = model<string>()`: `[(value)]`, and `[formField]` through
 *   `FormValueControl<string>` (no `ControlValueAccessor`);
 * - writes the element's `value` and properties after rendering (`afterRenderEffect`, which
 *   runs in the browser only), never over the reader's edits (the element ignores an echo of a
 *   text it reported), and renders attributes as host bindings, so a server's HTML has them;
 * - needs no zone.js: every state is a signal;
 * - loads the elements' definition in the browser.
 *
 * It is compiled by `ngc` in partial mode, Angular's library format (compiling in the browser
 * needs `eval`, which a page's policy refuses).
 */
import { HEADER } from "./element-types.ts";
import { allImports, type ElementModel, elements, hasCode, oneLine } from "./model.ts";

const lit = (value: string) => JSON.stringify(value);

/** An event the page may cancel says so in its description. */
const CANCELABLE = /\bCancelable\b/;

/** The name of an element's class in Angular: its component, `Playground`. */
const className = (e: ElementModel) => e.component;

/** `FormUiControl`'s own inputs: their types are the contract's, not `string | undefined`. */
const FORM_CONTROL: Record<string, string> = {
  name: 'input<string>("")',
};

function attributeInput(a: ElementModel["attributes"][number]): {
  field: string;
  declaration: string;
  binding: string;
} {
  const alias = a.attribute === "for" ? `, { alias: "for" }` : "";
  // An input is its attribute's name in camel case (D127); `readonly` is also the name that
  // `FormUiControl` gives the input a signal form's field writes. `for` is the alias of `htmlFor`.
  const field = a.attribute === "for" ? a.prop : a.camel;
  if (a.type === "boolean")
    return {
      field,
      declaration: `input<boolean, unknown>(false, { transform: booleanAttribute${a.attribute === "for" ? ', alias: "for"' : ""} })`,
      binding: `${field}() ? '' : null`,
    };
  if (a.type === "number")
    return {
      field,
      declaration: `input<number | undefined, unknown>(undefined, { transform: numeric${a.attribute === "for" ? ', alias: "for"' : ""} })`,
      binding: `${field}()`,
    };
  // A flag with words: `true`, and `""` as the attribute alone gives an input, are its words (`alone`).
  if (a.alone !== undefined)
    return {
      field,
      declaration: "input<boolean | string>()",
      binding: `${field}() === true || ${field}() === '' ? '${a.alone}' : ${field}() || null`,
    };
  const form = FORM_CONTROL[a.attribute];
  if (form) return { field, declaration: form, binding: `${field}() || null` };
  return {
    field,
    declaration: alias ? `input<string | undefined>(undefined${alias})` : "input<string>()",
    binding: `${field}()`,
  };
}

function classOf(e: ElementModel): string {
  const members: string[] = [];
  const hostBindings: string[] = [];
  const effects: string[] = [];
  const doc = (text: string) => `  /** ${oneLine(text)} */`;
  for (const a of e.attributes) {
    const { field, declaration, binding } = attributeInput(a);
    members.push(`${doc(a.description)}\n  readonly ${field} = ${declaration};`);
    hostBindings.push(`    ${lit(`[attr.${a.attribute}]`)}: ${lit(binding)},`);
  }
  if (hasCode(e)) {
    members.push(
      `${doc(
        "The program, two ways: `[(value)]`, or `[formField]` of a signal form (`FormValueControl`). The element shows it and the reader's edits write it back; the reader's text stays (the element ignores a text it reported). Give the static view as the element's children.",
      )}\n  readonly value = model<string>("");`,
    );
    effects.push(`    // The value: written when it changed, never over what the reader typed.
    afterRenderEffect(() => {
      const value = this.value();
      if (value === this.applied) return;
      this.applied = value;
      this.element.value = value;
    });`);
  }
  for (const p of e.properties) {
    members.push(`${doc(p.description)}\n  readonly ${p.prop} = input<${p.type}>();`);
    effects.push(`    afterRenderEffect(() => {
      const value = this.${p.prop}();
      if (value !== undefined) this.element.${p.prop} = value;
    });`);
  }
  const hostListeners: string[] = [];
  const handlers: string[] = [];
  for (const v of e.events) {
    const name = v.event.replace(/^playground-/, "");
    if (v.event === "playground-change") {
      members.push(
        `${doc(
          "The code changed: the event's detail (`value`, `changes`, `by`). Emitted for every change but the wrapper's own writes (`value`); `valueChange` carries the text.",
        )}\n  readonly edited = output<${v.detail}>();`,
      );
      hostListeners.push(`    ${lit(`(${v.event})`)}: "changed($event)",`);
      handlers.push(`  /** The element's \`playground-change\`: the model first, then the output. */
  protected changed(event: Event): void {
    const detail = (event as CustomEvent<${v.detail}>).detail;
    // Only the reader's edits: not the site's own writes, nor text from elsewhere (D192).
    if (detail.by !== "reader") return;
    this.applied = detail.code;
    this.value.set(detail.code);
    this.edited.emit(detail);
  }`);
    } else {
      // A cancelable event comes as the event itself (`event.detail`, `event.preventDefault()`):
      // the output emits while the element dispatches, so the page's call cancels it.
      const cancelable = CANCELABLE.test(v.description);
      members.push(
        `${doc(cancelable ? `${v.description} Emits the event: its \`detail\`, and \`preventDefault()\` to cancel.` : v.description)}\n  readonly ${name} = output<${cancelable ? `CustomEvent<${v.detail}>` : v.detail}>();`,
      );
      hostListeners.push(
        `    ${lit(`(${v.event})`)}: ${lit(`${name}.emit($any($event)${cancelable ? "" : ".detail"})`)},`,
      );
    }
  }
  if (hasCode(e)) {
    members.push(
      `${doc(
        "The reader left the editor: for signal forms, which mark the field touched.",
      )}\n  readonly touch = output<void>();`,
    );
    hostListeners.push(`    "(focusout)": "left($event)",`);
    handlers.push(`  /** Focus left the element (not moved inside its shadow root). */
  protected left(event: Event): void {
    if ((event as FocusEvent).relatedTarget !== this.element) this.touch.emit();
  }`);
  }
  const applied = hasCode(e)
    ? `\n  /** The last text written to or read from the element. */\n  private applied = "";\n`
    : "";
  return `/** <${e.tag}>. ${oneLine(e.summary)} */
@Component({
  selector: ${lit(e.tag)},
  exportAs: ${lit(`paidia${e.component}`)},
  template: "<ng-content />",
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
${[...hostBindings, ...hostListeners].join("\n")}
  },
})
export class ${className(e)}${hasCode(e) ? " implements FormValueControl<string>" : ""} {
  /** The custom element. */
  readonly element = inject<ElementRef<${e.element}>>(ElementRef).nativeElement;
${applied}
${members.join("\n\n")}

  constructor() {
    // The views a site registered (itemView, controlView) are created with this component's injectors.
    ownElement(this.element);
    // The elements' definition, in the browser only.
    afterNextRender(() => void defineElements());
${effects.join("\n")}
  }
${handlers.length ? `\n${handlers.join("\n\n")}\n` : ""}}
`;
}

const RUNTIME = `
let defined: Promise<unknown> | undefined;

/**
 * Loads the elements' definition, in the browser only: the components call it after rendering;
 * call it yourself from \`afterNextRender\` or a browser-only module, never while rendering on a
 * server (the definition extends \`HTMLElement\`). Resolves when they are defined.
 */
export function defineElements(): Promise<void> {
  if (typeof customElements === "undefined") return Promise.resolve();
  defined ??= import("@paidia/core/element/define");
  return defined.then(() => undefined);
}

/** A number attribute: a bound number, or the text of a static one; none is \`undefined\`. */
const numeric = (value: unknown): number | undefined =>
  value === undefined || value === null || value === "" ? undefined : Number(value);
`;

export function angularComponents(): string {
  const all = elements();
  // Every type comes through the generated interfaces: an adapter imports nothing else of the package.
  const { names } = allImports(all);
  const elementImport = `import type { ${[
    ...all.flatMap((e) => [e.element, `${e.className}EventMap`]),
    ...names,
  ].join(", ")} } from "@paidia/core/element";`;
  return `${HEADER("the Angular component of each element")}
import {
  afterNextRender,
  afterRenderEffect,
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  input,
  model,
  output,
} from "@angular/core";
import type { FormValueControl } from "@angular/forms/signals";
import { ownElement } from "../portals.ts";
${elementImport}
${RUNTIME}
${all.map(classOf).join("\n")}
export type { ${all.map((e) => `${e.element}, ${e.className}EventMap`).join(", ")} };
`;
}
