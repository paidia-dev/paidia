/**
 * A toolbar button with its pieces named (docs/plan.md D106): an icon slot, a
 * label and, for Run, the download's size. A site restyles each piece with
 * `::part(<part>-label)`, hides it, or fills it from the element's light DOM
 * (`<svg slot="run-icon">`, `<span slot="run-label">`); the button's name and
 * tooltip stay the words, so an icon-only button is still named. The slots do
 * nothing outside the elements (Solid's own components render in the page).
 */
import type { JSX } from "@solidjs/web";
import { createMemo, Show } from "solid-js";
import { control, type ViewFacts } from "../../core/controls/index.ts";
import type { Playground } from "../../core/playground.ts";
import { useMessages } from "../messages.ts";

export function Control(props: {
  class: string;
  /** The button's part; its pieces are `<part>-label` and `<part>-size`, its slots `<part>-icon` and `<part>-label`. */
  part: string;
  label: string;
  /** What follows the label, in its own part: the download's size. */
  size?: string | undefined;
  /** The name and tooltip when they say more than the visible label and size. */
  words?: string | undefined;
  disabled?: boolean;
  /** Something is going on that the button started: `aria-busy`. */
  busy?: boolean;
  /** The act the button names (D115): a foreign document runs only on a press of a control that names it. */
  act?: "run" | "activate" | undefined;
  onClick: (event: MouseEvent) => void;
}): JSX.Element {
  const words = () => props.words ?? (props.size ? `${props.label} ${props.size}` : props.label);
  return (
    <button
      type="button"
      class={props.class}
      part={props.part}
      aria-label={words()}
      title={words()}
      disabled={props.disabled ?? false}
      aria-busy={props.busy ? "true" : undefined}
      data-pg-act={props.act}
      onClick={(event) => props.onClick(event)}
    >
      <slot name={`${props.part}-icon`} />
      <span class="pg-label" part={`${props.part}-label`}>
        <slot name={`${props.part}-label`}>{props.label}</slot>
      </span>
      <Show when={props.size}>
        {" "}
        <span class="pg-size" part={`${props.part}-size`}>
          {props.size}
        </span>
      </Show>
    </button>
  );
}

/**
 * A button whose label, detail, words and states come from a built-in control definition
 * (`paidia/controls`, D116), and whose press is that definition's. `before` is the view's own
 * part of a press (showing a tab). Nothing is drawn while the control is hidden.
 */
export function BoundControl(props: {
  class: string;
  part: string;
  name: string;
  pg: Playground;
  facts?: () => ViewFacts;
  before?: (event: MouseEvent) => void;
}): JSX.Element {
  const t = useMessages();
  const bound = createMemo(() => control(props.pg, props.name, props.facts));
  const state = createMemo(() => bound().state(t));
  return (
    <Show when={!state().hidden}>
      <Control
        class={props.class}
        part={props.part}
        label={state().label}
        size={state().detail}
        words={state().words}
        disabled={state().disabled ?? false}
        busy={state().busy ?? false}
        act={state().act}
        onClick={(event) => {
          props.before?.(event);
          void bound().press(event);
        }}
      />
    </Show>
  );
}
