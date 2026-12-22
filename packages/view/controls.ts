// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Draws a built-in control from its definition (`@paidia/core/controls`, docs/plan.md D116, D118): a
 * button with its pieces named (D106), the examples menu, the Vim keys checkbox. The toolbar
 * and `<paidia-control>` both draw through here, so a control looks and acts the same in both.
 *
 * A button's pieces: an icon slot, a label and, for Run, the download's size. A site restyles
 * each piece with `::part(<part>-label)`, hides it, or fills it from the element's light DOM
 * (`<svg slot="run-icon">`, `<span slot="run-label">`); the button's name and tooltip stay the
 * words, so an icon-only button is still named. Every drawn control passes the reader's event
 * to the model and names its act (`data-pg-act`, D115); a control with a key says it
 * (`aria-keyshortcuts`, `keys.ts`). A button draws itself again when a press's acknowledgement
 * ("Copied", D143) begins or ends, which is the controls' and not the model's. The pointer or
 * the focus on a control whose press starts the workers (`starts`) fetches the engine's code
 * (D141). Reset's button is Undo reset's while there is a Reset to take back (D171).
 */
import {
  type BoundControl,
  control,
  controlNamed,
  loadControl,
  onAcknowledgement,
  pressControl,
  type ViewFacts,
} from "../core/controls/index.ts";
import type { Playground } from "../core/facade.ts";
import type { MessageKey, Translator } from "../core/i18n.ts";
import { prepareEngine } from "../kernel/index.ts";
import { h, set, setText } from "./dom.ts";
import { shortcutOf } from "./keys.ts";

/**
 * Registers `element` with the `remote` feature as one that names the site's remote, once the
 * package is in and only if it has one (the snapshot's `state.remote`). The returned function
 * unregisters it.
 */
function nameRemoteHost(pg: Playground, element: Element): () => void {
  let off: (() => void) | undefined;
  let gone = false;
  void pg.ready.then(
    async () => {
      if (gone || pg.snapshot.state.remote === undefined) return;
      off = (await pg.feature("remote")).nameRemoteHost(element);
      if (gone) off();
    },
    () => {},
  );
  return () => {
    gone = true;
    off?.();
  };
}

/** An example the page offers in the examples menu. */
export interface ExampleEntry {
  id: string;
  label: string;
  code: string;
}

export interface ControlEnv {
  pg: Playground;
  /** The translator now: the language can change. */
  translator(): Translator;
  /** What only the view knows (`keymap`, `readOnly`, `examples`, `output`, `notice`, `title`). */
  facts(): ViewFacts;
  /** The view's own part of a press, before the model's (showing a tab). */
  before?(name: string, event: Event): void;
  /** The examples menu's entries, and what choosing one does. */
  examples?: {
    list(): readonly ExampleEntry[];
    choose(example: ExampleEntry): void;
  };
}

export interface DrawnControl {
  /** The control's node: a button, a menu or a label. */
  readonly node: HTMLElement;
  /** Whether the control applies now: a control that does not is not in the DOM. */
  readonly hidden: boolean;
  /** Reads the control's state again and sets what changed. */
  update(): void;
  destroy(): void;
}

/** The class a control's button carries: the look it shares with the built-in buttons. */
const CLASS: Record<string, string> = {
  run: "pg-run",
  activate: "pg-run",
  refresh: "pg-run",
  stop: "pg-stop",
  reset: "pg-reset",
  edit: "pg-reset pg-edit",
};

/** The engine's states before it is ready, through which Run keeps its width (D106). */
const COMING: ReadonlySet<string> = new Set(["idle", "loading", "starting"]);

/** A control that has another's button while it applies (D171). */
interface StandIn {
  name: string;
  /** What the button shows. */
  label: MessageKey;
  /** Its name and tooltip. */
  words: MessageKey;
  applies(pg: Playground): boolean;
}

/**
 * By the control whose button it is. The button stays the same element, so the focus stays where the
 * reader pressed, and its box is the same with either label, so nothing moves (D106). The other
 * control keeps its meaning: a button of the page's own, a command or `control()` never becomes this
 * one.
 */
const STANDS_IN: Readonly<Record<string, StandIn | undefined>> = {
  reset: {
    name: "undo-reset",
    label: "undo",
    words: "undoReset",
    applies: (pg) => pg.snapshot.canUndoReset,
  },
};

/** Whether `name` has the button of one of `names` while it applies, and needs none of its own beside it. */
export const standsIn = (name: string, names: readonly string[]): boolean =>
  names.some((other) => STANDS_IN[other]?.name === name);

/**
 * How long a button takes no press once one made it another control's (D171), the usual time of a
 * double click: the second click, or a phone's second tap, was meant for the control it was before.
 * A system may give a double click longer, which the click's `detail` tells, but not of two taps.
 */
const SWAPPED_MS = 500;

/**
 * The controls whose press leaves the focus where it is (D171): in the editor, so that a phone's
 * keyboard neither closes nor opens. One that cannot be pressed now says so and is not `disabled`,
 * which would take the focus from the editor at a tap, or from the button itself at its last step.
 */
const KEEPS_FOCUS: ReadonlySet<string> = new Set(["undo", "redo"]);

export function drawControl(
  name: string,
  env: ControlEnv,
  options: { part?: string } = {},
): DrawnControl {
  const bound = control(env.pg, name, () => env.facts());
  if (name === "examples") return drawExamples(bound, env);
  if (name === "keymap") return drawKeymap(bound, env);
  return drawButton(name, options.part ?? name, bound, env);
}

function drawButton(
  name: string,
  part: string,
  bound: BoundControl,
  env: ControlEnv,
): DrawnControl {
  const labelText = document.createTextNode("");
  const other = STANDS_IN[name];
  /** The other control has the button, as it is drawn: the press is what the reader read. */
  let instead = false;
  /** The button was pressed and has not changed hands since. */
  let pressed = false;
  /** When it last did, if a press was the cause. */
  let swapped: number | undefined;
  const otherText = document.createTextNode("");
  const slot = h("slot", { name: `${part}-label` }, labelText);
  // The other control's icon, else this one's.
  const icon = h("slot", { name: `${part}-icon` }, other && h("slot", { name: `${part}-icon` }));
  // A control that may say something (`says`, D143) stacks its label and each of those texts,
  // hidden, in one grid cell: the button is as wide as the widest, so saying one moves nothing.
  const says = controlNamed(name)?.says ?? [];
  const ghost = () => h("span", { class: "pg-ghost", "aria-hidden": "true" });
  const rest = ghost();
  const ghosts = says.map(ghost);
  // A button that another control has for a while holds both labels, the site's own too (D171).
  const mine = h("span", {}, slot);
  const theirs = other && ghost();
  theirs?.append(h("slot", { name: `${other?.name}-label` }, otherText));
  const stacked = theirs ? [theirs] : says.length > 0 ? [rest, ...ghosts] : undefined;
  const label = stacked
    ? h("span", { class: "pg-label pg-says", part: `${part}-label` }, mine, ...stacked)
    : h("span", { class: "pg-label", part: `${part}-label` }, slot);
  const size = h("span", { class: "pg-size", part: `${part}-size` });
  const gap = document.createTextNode(" ");
  const button = h(
    "button",
    {
      type: "button",
      class: CLASS[name] ?? "pg-reset",
      part,
      "aria-keyshortcuts": shortcutOf(name),
      onclick: (event: MouseEvent) => {
        if (swapped !== undefined && (event.detail > 1 || event.timeStamp - swapped < SWAPPED_MS))
          return;
        pressed = true;
        if (other && instead) {
          void pressControl(env.pg, other.name, event, env.facts());
          return;
        }
        env.before?.(name, event);
        void bound.press(event);
      },
    },
    icon,
    label,
  );
  // Nor does a key held down press what the button has become.
  if (other)
    button.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && event.repeat) event.preventDefault();
    });
  const keeps = KEEPS_FOCUS.has(name);
  if (keeps) button.addEventListener("mousedown", (event) => event.preventDefault());
  // On the way to a control that starts the workers, the engine's code (D141): nothing else.
  if (controlNamed(name)?.starts) {
    button.addEventListener("pointerenter", prepareEngine, { once: true });
    button.addEventListener("focus", prepareEngine, { once: true });
  }
  // The framework-drawn Run names the site's remote while the reader has not agreed: a press of
  // it is that agreement (D115, D118). The kernel registers nothing without a remote.
  const named = name === "run" ? nameRemoteHost(env.pg, button) : undefined;
  let hidden = true;
  const state = {
    update() {
      let s = bound.state(env.translator());
      hidden = s.hidden === true;
      if (hidden) return;
      setText(labelText, s.label);
      if (other && theirs) {
        const t = env.translator();
        setText(otherText, t(other.label));
        if (other.applies(env.pg) !== instead) {
          instead = !instead;
          swapped = pressed ? performance.now() : undefined;
          pressed = false;
          if (instead) void loadControl(other.name);
          for (const [span, shown] of [
            [mine, !instead],
            [theirs, instead],
          ] as const) {
            set(span, "class", shown ? undefined : "pg-ghost");
            set(span, "aria-hidden", shown ? undefined : "true");
          }
          set(icon, "name", `${instead ? other.name : part}-icon`);
          set(button, "part", instead ? `${part} ${other.name}` : part);
        }
        if (instead) s = { label: otherText.data, words: t(other.words) };
      }
      const words = s.words ?? (s.detail ? `${s.label} ${s.detail}` : s.label);
      if (says.length > 0) {
        const t = env.translator();
        const said = says.map((key) => t(key));
        // The label at rest: the one shown while the control says nothing.
        if (!said.includes(s.label)) setText(rest, s.label);
        for (const [i, text] of said.entries()) setText(ghosts[i] as HTMLElement, text);
      }
      set(button, "aria-label", words);
      set(button, "title", words);
      set(button, "disabled", !keeps && (s.disabled ?? false));
      if (keeps) set(button, "aria-disabled", s.disabled ? "true" : undefined);
      set(button, "aria-busy", s.busy ? "true" : undefined);
      set(button, "aria-pressed", s.pressed === undefined ? undefined : String(s.pressed));
      set(button, "data-pg-act", s.act);
      if (s.detail) {
        setText(size, s.detail);
        set(size, "class", "pg-size");
        if (!size.parentNode) button.append(gap, size);
      } else if (size.parentNode && COMING.has(env.pg.snapshot.state.engine)) {
        // The files came before the reader's press (D175): the size goes and its place stays.
        set(size, "class", "pg-size pg-ghost");
      } else if (size.parentNode) {
        gap.remove();
        size.remove();
      }
    },
  };
  state.update();
  const offSaid = onAcknowledgement(env.pg, state.update);
  return {
    node: button,
    get hidden() {
      return hidden;
    },
    update: state.update,
    destroy() {
      named?.();
      offSaid();
    },
  };
}

function drawKeymap(bound: BoundControl, env: ControlEnv): DrawnControl {
  const input = h("input", {
    type: "checkbox",
    onchange: () => env.pg.setKeymap(input.checked ? "vim" : "default"),
  });
  const text = document.createTextNode("");
  const node = h("label", { class: "pg-keymap", part: "keymap" }, input, " ", text);
  let pressed: boolean | undefined;
  return {
    node,
    hidden: false,
    update() {
      const s = bound.state(env.translator());
      setText(text, s.label);
      // The box keeps what the reader chose until the view's own `keymap` changes.
      if (pressed !== (s.pressed ?? false)) {
        pressed = s.pressed ?? false;
        input.checked = pressed;
      }
    },
    destroy() {},
  };
}

function drawExamples(bound: BoundControl, env: ControlEnv): DrawnControl {
  let listed = "";
  let hidden = true;
  const first = h("option", { value: "" });
  const select = h(
    "select",
    {
      class: "pg-examples",
      part: "examples",
      onchange: () => {
        const chosen = env.examples?.list().find((e) => e.id === select.value);
        if (chosen) env.examples?.choose(chosen);
        select.value = "";
      },
    },
    first,
  );
  return {
    node: select,
    get hidden() {
      return hidden;
    },
    update() {
      const s = bound.state(env.translator());
      hidden = s.hidden === true;
      if (hidden) return;
      set(select, "aria-label", s.label);
      setText(first, s.label);
      const list = env.examples?.list() ?? [];
      const signature = JSON.stringify(list.map((e) => [e.id, e.label]));
      if (signature !== listed) {
        listed = signature;
        select.replaceChildren(first, ...list.map((e) => h("option", { value: e.id }, e.label)));
      }
    },
    destroy() {},
  };
}
