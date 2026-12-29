/**
 * The props of a component as the lines of its interface (docs/plan.md D127, D219): the text and
 * the type of each attribute, property, slot and event of the element. A framework gives its own
 * spelling, and the names under which its components tell a change of the code.
 */
import { type ElementModel, hasCode, oneLine } from "./model.ts";

/** A prop: its name, its type and its text. */
export interface Prop {
  readonly name: string;
  readonly type: string;
  readonly text: string;
}

/** How a framework spells what every element has. */
export interface Spelling {
  /** The prop of an attribute: the property's name (`readOnly`) or the attribute's (`readonly`). */
  readonly attribute: "prop" | "camel";
  /** The type of a slot's content; none: slots are no props. */
  readonly slot?: string;
  /** The prop, output or emitted event for the element's event `playground-<name>`. */
  event(name: string): string;
  /** What tells each change of the code, and the reader's committed one, where that is a prop. */
  readonly input: string;
  readonly change?: string;
  /** The prop with the program, and how a page binds it. */
  readonly value: string;
}

const EDITED =
  "The code changed, and not by what the page gave: the new text, then the event's detail, whose `by` says whose change it was.";
const COMMITTED = "The reader changed the code and left the editor: the text, then the event.";

/** The attributes, the program and the properties. */
export function valueProps(e: ElementModel, spelling: Spelling): Prop[] {
  return [
    ...e.attributes.map((a) => ({
      name: a[spelling.attribute],
      type: a.accepts,
      text: a.description,
    })),
    ...(hasCode(e)
      ? [
          {
            name: spelling.value,
            type: "string",
            text: `The program: the element shows it, and \`${spelling.input}\` tells every change of it that the page did not make. Give that text back and nothing happens; give another and the element shows that. The server's HTML has the first one as the static view.`,
          },
          {
            name: "defaultValue",
            type: "string",
            text: `The program that the editor starts with, where \`${spelling.value}\` is not given.`,
          },
        ]
      : []),
    ...e.properties.map((p) => ({ name: p.prop, type: p.type, text: p.description })),
  ];
}

/** What a component tells: the name, the types of what a listener is given, and the text. */
export interface Told {
  readonly name: string;
  readonly event: string;
  readonly given: readonly (readonly [name: string, type: string])[];
  readonly text: string;
}

/** The events of the element, a change of the code with the text first. */
export function tellings(e: ElementModel, spelling: Spelling): Told[] {
  return e.events.flatMap((v): Told[] => {
    if (v.event !== "playground-change")
      return [
        {
          name: spelling.event(v.event.replace(/^playground-/, "")),
          event: v.event,
          given: [
            ["detail", v.detail],
            ["event", `CustomEvent<${v.detail}>`],
          ],
          text: v.description,
        },
      ];
    const edited: Told = {
      name: spelling.input,
      event: v.event,
      given: [
        ["value", "string"],
        ["detail", v.detail],
      ],
      text: EDITED,
    };
    if (spelling.change === undefined) return [edited];
    const committed: Told = {
      name: spelling.change,
      event: "change",
      given: [
        ["value", "string"],
        ["event", "Event"],
      ],
      text: COMMITTED,
    };
    return [edited, committed];
  });
}

/** The lines of an interface whose slots and events are props. */
export function propLines(e: ElementModel, spelling: Spelling): string {
  const all: Prop[] = [
    ...valueProps(e, spelling),
    ...e.slots.map((s) => ({
      name: s.prop,
      type: spelling.slot ?? "never",
      text: `Slot \`${s.name}\`. ${s.description}`,
    })),
    ...tellings(e, spelling).map((t) => ({
      name: t.name,
      type: `(${t.given.map(([name, type]) => `${name}: ${type}`).join(", ")}) => void`,
      text: t.text,
    })),
  ];
  return all.map((p) => `  /** ${oneLine(p.text)} */\n  ${p.name}?: ${p.type};`).join("\n");
}

/** What the wiring's type (`shared/host.ts`) names, in a framework's spelling. */
export function wiring(e: ElementModel, spelling: Spelling): Record<string, unknown> {
  const { attribute } = spelling;
  const byLanguage = e.attributes.filter((a) => a.byLanguage).map((a) => a[attribute]);
  return {
    tag: e.tag,
    attributes: Object.fromEntries(e.attributes.map((a) => [a[attribute], a.attribute])),
    booleans: e.attributes.filter((a) => a.type === "boolean").map((a) => a[attribute]),
    ...(byLanguage.length > 0 ? { byLanguage } : {}),
    flags: Object.fromEntries(
      e.attributes.flatMap((a) => (a.alone === undefined ? [] : [[a[attribute], a.alone]])),
    ),
    properties: e.properties.map((p) => p.prop),
    objects: e.attributes.filter((a) => a.object).map((a) => a[attribute]),
    events: Object.fromEntries(tellings(e, spelling).map((t) => [t.name, t.event])),
    ...(hasCode(e) ? { value: spelling.value } : {}),
  };
}

/** The slots of an element whose slots are props: prop to name. */
export const slotProps = (e: ElementModel): Record<string, string> =>
  Object.fromEntries(e.slots.map((s) => [s.prop, s.name]));

/** The name of an element's table in a generated file. */
export const specName = (e: ElementModel): string =>
  `${e.component[0]?.toLowerCase()}${e.component.slice(1)}Spec`;
