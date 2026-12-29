/**
 * The Angular wrapper (docs/plan.md D89, D127, D219), printed from the elements' API:
 * `packages/adapters/angular/generated/components.ts`. One standalone component per element, on
 * the element's own selector, with `<ng-content />` for a template: the element's children
 * (its static view, a slot's `<span slot>`) are the page's, as in any Angular template. It is a
 * component, not a directive, because Angular's template checker accepts a custom element's tag
 * without `CUSTOM_ELEMENTS_SCHEMA` only where a component matches it; `[formField]` itself binds
 * either (it looks for a `value` model on any directive of the node).
 *
 * A component declares signal inputs for the attributes and the properties, `output()`s for the
 * events, `value = model<string>()` (`[(value)]`, and `[formField]` through
 * `FormValueControl<string>`, no `ControlValueAccessor`), the host bindings of its attributes and the
 * table of its wiring; its constructor calls `wire`, which is what runs (`angular/host.ts`).
 *
 * It is compiled by `ngc` in partial mode, Angular's library format (compiling in the browser
 * needs `eval`, which a page's policy refuses).
 */
import { HEADER } from "./element-types.ts";
import {
  type AttributeProp,
  type ElementModel,
  elements,
  hasCode,
  importNames,
  literal,
  oneLine,
} from "./model.ts";
import { type Spelling, specName, tellings, wiring } from "./props.ts";

const lit = (value: string) => JSON.stringify(value);

/** An event the page may cancel says so in its description. */
const CANCELABLE = /\bCancelable\b/;

/** `edited` for a change of the code: `change` is the element's own DOM event, which a template hears as it is. */
const SPELLING: Spelling = {
  attribute: "camel",
  event: (name) => name,
  input: "edited",
  value: "value",
};

/** `FormUiControl`'s own inputs: their types are the contract's, not `string | undefined`. */
const FORM_CONTROL: Readonly<Record<string, string>> = { name: 'input<string>("")' };

/**
 * An input is its attribute's name in camel case (D127); `readonly` is also the name that
 * `FormUiControl` gives the input that a signal form's field writes. `for` is the alias of `htmlFor`.
 */
const fieldOf = (a: AttributeProp): string => (a.attribute === "for" ? a.prop : a.camel);

function attributeInput(
  e: ElementModel,
  a: AttributeProp,
): { declaration: string; binding: string } {
  const field = fieldOf(a);
  const options = (list: readonly string[]) => (list.length ? `, { ${list.join(", ")} }` : "");
  const alias = field === a.camel ? [] : [`alias: ${lit(a.camel)}`];
  if (a.byLanguage)
    return {
      declaration: `input<boolean | undefined, unknown>(undefined${options(["transform: said", ...alias])})`,
      binding: `${field}() === false ? 'false' : ${field}() ? '' : null`,
    };
  if (a.type === "boolean")
    return {
      declaration: `input<boolean, unknown>(false${options(["transform: booleanAttribute", ...alias])})`,
      binding: `${field}() ? '' : null`,
    };
  if (a.type === "number")
    return {
      declaration: `input<number | undefined, unknown>(undefined${options(["transform: numeric", ...alias])})`,
      binding: `${field}()`,
    };
  // A flag with words: `true`, and `""` as the attribute alone gives an input, are its words (`alone`).
  if (a.alone !== undefined)
    return {
      declaration: `input<string | undefined, ${a.accepts} | undefined>(undefined${options([`transform: flag(${lit(a.alone)})`, ...alias])})`,
      binding: `${field}()`,
    };
  const form = hasCode(e) ? FORM_CONTROL[a.attribute] : undefined;
  if (form) return { declaration: form, binding: `${field}() || null` };
  // An object goes to the element's property; the attribute is its text.
  if (a.object)
    return {
      declaration: `input<${a.accepts}>()`,
      binding: `typeof ${field}() === 'string' ? ${field}() : null`,
    };
  if (a.accepts.startsWith("string | readonly "))
    return {
      declaration: `input<string | undefined, ${a.accepts} | undefined>(undefined${options(["transform: words", ...alias])})`,
      binding: `${field}()`,
    };
  return {
    declaration: alias.length
      ? `input<${a.accepts} | undefined>(undefined${options(alias)})`
      : `input<${a.accepts}>()`,
    binding: `${field}()`,
  };
}

function component(e: ElementModel): string {
  const members: { text: string; line: string }[] = [
    {
      text: "The custom element.",
      line: `element = inject<ElementRef<${e.element}>>(ElementRef).nativeElement;`,
    },
  ];
  const bindings: string[] = [];
  for (const a of e.attributes) {
    const { declaration, binding } = attributeInput(e, a);
    members.push({ text: a.description, line: `${fieldOf(a)} = ${declaration};` });
    bindings.push(`    ${lit(`[attr.${a.attribute}]`)}: ${lit(binding)},`);
  }
  if (hasCode(e))
    members.push({
      text: "The program, two ways: `[(value)]`, or `[formField]` of a signal form (`FormValueControl`). The element shows it, and every change of it that the page did not make is written back. Give the static view as the element's children.",
      line: `value = model<string>("");`,
    });
  for (const p of e.properties)
    members.push({ text: p.description, line: `${p.prop} = input<${p.type}>();` });
  const cancelable: string[] = [];
  for (const t of tellings(e, SPELLING)) {
    const type = (name: string) => t.given.find(([given]) => given === name)?.[1] ?? "";
    if (CANCELABLE.test(t.text)) {
      cancelable.push(t.name);
      members.push({
        text: `${t.text} Emits the event: its \`detail\`, and \`preventDefault()\` to cancel.`,
        line: `${t.name} = output<${type("event")}>();`,
      });
    } else
      members.push({
        text:
          t.event === "playground-change"
            ? "The code changed, and not by what the page gave: the event's detail, whose `by` says whose change it was; `valueChange` carries the text."
            : t.text,
        line: `${t.name} = output<${type("detail")}>();`,
      });
  }
  if (hasCode(e))
    members.push({
      text: "The reader left the editor: for signal forms, which mark the field touched.",
      line: "touch = output<void>();",
    });
  const table = wiring(e, SPELLING) as { attributes: object };
  const attributes = Object.fromEntries(e.attributes.map((a) => [fieldOf(a), a.attribute]));
  return `const ${specName(e)} = ${literal({ ...table, attributes, cancelable })} satisfies Spec<${e.component}>;

/** <${e.tag}>. ${oneLine(e.summary)} */
@Component({
  selector: ${lit(e.tag)},
  exportAs: ${lit(`paidia${e.component}`)},
  template: "<ng-content />",
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
${bindings.join("\n")}
  },
})
export class ${e.component}${hasCode(e) ? " implements FormValueControl<string>" : ""} {
${members.map((m) => `  /** ${oneLine(m.text)} */\n  readonly ${m.line}`).join("\n\n")}

  constructor() {
    wire(this, ${specName(e)});
  }
}
`;
}

export function angularComponents(): string {
  const all = elements();
  return `${HEADER("the Angular component of each element")}
import {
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
import type { ${importNames(all)} } from "@paidia/core/element";
import { flag, numeric, said, type Spec, wire, words } from "../host.ts";

${all.map(component).join("\n")}
export type { ${all.map((e) => `${e.element}, ${e.className}EventMap`).join(", ")} };
`;
}
