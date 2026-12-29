/**
 * `<paidia-control>`'s implementation (docs/plan.md D116, D118): one control of a playground
 * (`name`: a built-in's, such as `run` or `copy`, or a `defineControl` name) wherever the page puts it. The playground is the `playground` property
 * (an element or a model), else the `<paidia-playground>` that `for` names in the control's root,
 * else the one it is inside.
 *
 * Three ways to look:
 * - it wraps the site's own element (a `<button>` is the usual one): the control's presses go
 *   through it, its `disabled` and `aria-busy` follow the control (`aria-disabled` while it has the focus,
 *   which `disabled` would take), and `:state()` says the rest;
 * - empty, it draws the stock button (`@paidia/core/controls`'s definition, the toolbar's own code);
 * - a control that is not built in and has a `view` gets an element of the control's own in its
 *   light DOM (a child, `data-pg-view`), so the site's stylesheet reaches what the view draws.
 *
 * Its states for CSS are `disabled`, `busy`, `running`, `problem`, `unavailable` and `pressed`.
 * Loaded by the shell when its `load` attribute says (shell.ts).
 */
import {
  type BoundControl,
  control,
  controlNamed,
  type ControlState,
  isBuiltIn,
  type ControlViewHandle,
  loadControl,
  playgroundActivity,
} from "../core/controls/index.ts";
import type { PlaygroundModel } from "../core/facade.ts";
import { replaceSaid } from "../core/said.ts";
import { refreshStyles } from "../core/styles.ts";
import { PRESS_MS, settings } from "../kernel/index.ts";
import { type DrawnControl, drawControl, type ExampleEntry } from "../view/controls.ts";
import { h } from "../view/dom.ts";
import { focused, joinFocus, keepFocus } from "../view/focus.ts";
import { createViewMessages } from "../view/messages.ts";
import { type Hold, holdPress } from "../view/press.ts";
import { modelOf } from "./bind.ts";
import { BoundView } from "./bound.ts";
import { adoptElementStyles, setStates } from "./common.ts";
import type { AttributeHandlers, Factory, Implementation } from "./shell.ts";
import { wake } from "./shell.ts";
import type { Held } from "./held.ts";
import type { ControlMembers, ViewHeld } from "./specs.ts";
import type { CONTROL_ATTRIBUTES } from "../data/attributes.ts";

type Table = typeof CONTROL_ATTRIBUTES;

class ControlImpl extends BoundView implements Implementation<Table, ViewHeld>, ControlMembers {
  readonly #messages = createViewMessages();
  #boundName = "";
  #off: (() => void) | undefined;
  #watcher: MutationObserver | undefined;
  #drawn: DrawnControl | undefined;
  #custom: { handle: ControlViewHandle; node: HTMLElement } | undefined;
  #control: BoundControl | undefined;
  /** The attributes this element set on the site's own button, to take back. */
  #set = new Map<Element, string[]>();
  /** Whether a site's own button is pressed now (D106): it stays as it is until the release. */
  readonly #pressed = new WeakMap<Element, Hold>();
  /** The site's own button that cannot be pressed now and has the focus: it is `disabled` once that has moved on. */
  #waits: Element | undefined;
  /** The site's own button is about to be given the focus. */
  #takes = false;
  /** Ends what makes the site's own button one that takes or hands on the focus (`view/focus.ts`). */
  #leave: (() => void) | undefined;
  /**
   * The last click from before the control was bound, kept until it is (D61): one the shell kept
   * before this was there, or one on the site's own button before its playground was.
   */
  #early: Event | undefined;
  #onClick = (event: Event): void => {
    // The site's own element is wrapped: its press is the control's, with the reader's event.
    if (this.#drawn || this.#custom) return;
    if (this.host.hasAttribute("data-pg-disabled")) return;
    if (this.#control) void this.#control.press(event);
    else this.#early = event;
  };

  /** Whether the pointer rests on it, and whether the keyboard's focus is in it: `Control.point`. */
  readonly #points = { pointer: false, focus: false };
  #onPoint = (event: Event): void => {
    const was = this.#pointed();
    const on = event.type === "pointerenter" || event.type === "focusin";
    if (event instanceof PointerEvent) this.#points.pointer = on && event.pointerType !== "touch";
    else this.#points.focus = on && (event.composedPath()[0] as Element).matches(":focus-visible");
    if (this.#pointed() !== was) void this.#control?.point(!was);
  };

  constructor(host: HTMLElement, states: Set<string> | undefined, held: Held<ViewHeld>) {
    super(host, states, held);
    host.addEventListener("click", this.#onClick);
    for (const type of ["pointerenter", "pointerleave", "focusin", "focusout"])
      host.addEventListener(type, this.#onPoint);
    // Not `disabled` yet, the site's own button acts as if it were: no listener of the site's hears its press.
    host.addEventListener(
      "click",
      (event) => {
        if (!this.#waits || !event.composedPath().includes(this.#waits)) return;
        event.preventDefault();
        event.stopImmediatePropagation();
      },
      { capture: true },
    );
    this.#messages.subscribe(() => this.#sync());
  }

  override disconnected(): void {
    super.disconnected();
    // What leaves the page hears of neither end.
    this.#points.pointer = this.#points.focus = false;
  }

  #pointed(): boolean {
    return this.#points.pointer || this.#points.focus;
  }

  /** The shell's kept click (D61): pressed once bound. */
  press(event: Event): void {
    this.#kept(event);
  }

  /**
   * Presses with a kept click (D61), unless it is older than a press may be (D115): the reader
   * has waited that long and presses again, and nothing starts that late by itself. Admission
   * judges the rest (trusted, unused).
   */
  #kept(event: Event): void {
    if (performance.now() - event.timeStamp < PRESS_MS) this.#onClick(event);
  }

  #attr(name: string): string | null {
    return this.host.getAttribute(name);
  }

  /** The playground it is for: `playground`, `for`, else the one it is inside. */
  protected override target(): PlaygroundModel | undefined {
    const found = super.target();
    if (found || this.explicit !== undefined || this.#attr("for")) return found;
    const inside = this.host.closest("paidia-playground");
    if (!inside) return undefined;
    const model = modelOf(inside);
    if (!model) wake(inside);
    return model;
  }

  /** Whether the page put its own element inside (the control wraps it). */
  #wrapped(): boolean {
    return [...this.host.children].some(
      (c) => !c.hasAttribute("data-pg-view") && !c.hasAttribute("slot"),
    );
  }

  protected rebind(): void {
    const target = this.target();
    const name = this.#attr("name") ?? "";
    // A built-in control that loads on demand is drawn once its chunk is in (D91).
    if (target && !controlNamed(name))
      void loadControl(name).then((found) => found && this.rebind());
    const wanted = target && name && controlNamed(name) ? target : undefined;
    if (wanted === this.bound && name === this.#boundName) return;
    this.unbind();
    if (!wanted) {
      this.announce(undefined);
      return;
    }
    this.bound = wanted;
    this.#boundName = name;
    const root = this.host.shadowRoot ?? this.host.attachShadow({ mode: "open" });
    adoptElementStyles(root, this.host, { inline: true });
    const mount = h("div", { class: "pg pg-control", part: "root" });
    root.replaceChildren(mount);
    this.#messages.configure({ overrides: this.overrides, source: wanted.packages });
    this.#messages.watch(mount);
    const facts = () => {
      const element = this.#for();
      return {
        output: this.#attr("output") ?? undefined,
        markers: this.#attr("markers") ?? undefined,
        title: element?.getAttribute("title") || element?.getAttribute("label") || undefined,
        readOnly: wanted.readOnly,
        notice: settings().sandbox.consent === "notice",
        examples: this.#examples().length,
      };
    };
    this.#control = control(wanted, name, facts);
    const definition = controlNamed(name);
    if (definition?.view && !isBuiltIn(name)) {
      // A third party's control: its view gets an element of its own in the light DOM.
      let node = this.host.querySelector(":scope > [data-pg-view]");
      if (!(node instanceof HTMLElement)) {
        node = h("span", { "data-pg-view": "" });
        this.host.append(node);
      }
      const handle = definition.view(node as HTMLElement, this.#control, {
        pg: wanted,
        translator: () => this.#messages.translator(),
      });
      this.#custom = { handle, node: node as HTMLElement };
      mount.append(h("slot"));
    } else if (this.#wrapped()) mount.append(h("slot"));
    else {
      this.#drawn = drawControl(name, {
        pg: wanted,
        translator: () => this.#messages.translator(),
        facts,
        examples: {
          list: () => this.#examples(),
          choose: ({ code }) =>
            replaceSaid(wanted, () => {
              const all = { from: 0, to: wanted.code.length, insert: code };
              wanted.applyChanges([all], { provenance: "reader" });
            }),
        },
      });
      mount.append(this.#drawn.node, h("slot"));
    }
    // A change of what the page put inside switches between wrapping and drawing.
    this.#watcher = new MutationObserver(() => {
      const wrapping = this.#drawn === undefined && this.#custom === undefined;
      if (!this.#custom && this.#wrapped() !== wrapping) this.#rebindNow();
    });
    this.#watcher.observe(this.host, { childList: true });
    // Through the bound control: it hears a press's acknowledgement too (D143), which a site's view
    // and the element's `:state()` follow.
    this.#off = this.#control.subscribe(() => this.#sync());
    this.#sync();
    if (this.#pointed()) void this.#control.point(true);
    const early = this.#early;
    this.#early = undefined;
    if (early) this.#kept(early);
    this.announce(wanted);
  }

  #rebindNow(): void {
    this.unbind();
    this.rebind();
  }

  /** The `<paidia-playground>` element that `for` names, or the one this is in. */
  #for(): Element | null {
    const id = this.#attr("for");
    const root = this.host.getRootNode();
    if (id && (root instanceof Document || root instanceof ShadowRoot))
      return root.getElementById(id);
    return this.host.closest("paidia-playground");
  }

  /** The examples the page offers: the playground element's own, else none. */
  #examples(): readonly ExampleEntry[] {
    const list = (this.#for() as { examples?: unknown } | null)?.examples;
    return Array.isArray(list) ? (list as readonly ExampleEntry[]) : [];
  }

  #sync(): void {
    if (this.bound) keepFocus(this.host, this.bound, () => this.#draw());
    else this.#draw();
  }

  #draw(): void {
    const pg = this.bound;
    const bound = this.#control;
    if (!pg || !bound) {
      setStates(this.states, []);
      return;
    }
    const t = this.#messages.translator();
    const state = bound.state(t);
    this.#drawn?.update();
    this.#custom?.handle.update();
    const wanted: string[] = ["mounted"];
    if (state.disabled) wanted.push("disabled");
    if (state.busy) wanted.push("busy");
    if (state.pressed) wanted.push("pressed");
    if (state.hidden) wanted.push("unavailable");
    if (pg.state.running.length > 0) wanted.push("running");
    if (playgroundActivity(pg, Date.now(), t).kind === "failed") wanted.push("problem");
    setStates(this.states, wanted);
    // The act it names (D115): a foreign document runs only on a press of a control that names it.
    if (state.act) this.host.setAttribute("data-pg-act", state.act);
    else this.host.removeAttribute("data-pg-act");
    // The site's own element follows the control.
    if (!this.#drawn && !this.#custom) {
      const el =
        this.host.querySelector(":scope > button, :scope > * > button") ??
        this.host.firstElementChild;
      if (el) this.#follow(el, state);
    }
  }

  #follow(el: Element, state: ControlState): void {
    if (el instanceof HTMLButtonElement && !this.#pressed.has(el)) {
      this.#pressed.set(
        el,
        holdPress(el, () => this.#sync()),
      );
      el.addEventListener("blur", () => this.#waits === el && this.#sync());
    }
    if (el instanceof HTMLElement && !this.#set.has(el) && this.bound) {
      this.#leave?.();
      this.#leave = joinFocus(this.bound, this.#boundName, el, () => {
        // A stopped engine starts again: the button cannot be pressed yet, and is about to have the focus.
        this.#takes = true;
        this.#sync();
        this.#takes = false;
      });
    }
    // As the drawn button does (view/controls.ts): the playground's own run shows.
    const runs = state.busy === true && (this.bound?.state.running.length ?? 0) > 0;
    if (this.#pressed.get(el)?.held && !runs) return;
    const mine = this.#set.get(el) ?? [];
    const put = (name: string, value: string | undefined) => {
      if (value === undefined) {
        if (mine.includes(name)) {
          el.removeAttribute(name);
          mine.splice(mine.indexOf(name), 1);
        }
      } else if (!el.hasAttribute(name) || mine.includes(name)) {
        el.setAttribute(name, value);
        if (!mine.includes(name)) mine.push(name);
      }
    };
    // As a drawn button: `disabled` would take the focus it has (`view/controls.ts`).
    const has = this.#takes || focused() === el;
    const waits = state.disabled === true && el instanceof HTMLButtonElement && has;
    this.#waits = waits ? el : undefined;
    put("disabled", state.disabled && !waits ? "" : undefined);
    put("aria-disabled", waits ? "true" : undefined);
    put("aria-busy", state.busy ? "true" : undefined);
    put("aria-pressed", state.pressed === undefined ? undefined : String(state.pressed));
    put("aria-description", state.description);
    this.#set.set(el, mine);
    if (state.disabled) this.host.setAttribute("data-pg-disabled", "");
    else this.host.removeAttribute("data-pg-disabled");
  }

  protected unbind(): void {
    if (this.#pointed()) void this.#control?.point(false);
    this.#watcher?.disconnect();
    this.#watcher = undefined;
    this.#off?.();
    this.#off = undefined;
    this.#drawn?.destroy();
    this.#drawn = undefined;
    if (this.#custom) {
      this.#custom.handle.destroy();
      this.#custom.node.remove();
      this.#custom = undefined;
    }
    for (const [el, names] of this.#set) for (const name of names) el.removeAttribute(name);
    this.#set.clear();
    this.#waits = undefined;
    this.#leave?.();
    this.#leave = undefined;
    this.host.removeAttribute("data-pg-act");
    this.host.removeAttribute("data-pg-disabled");
    this.#control = undefined;
    this.bound = undefined;
    this.#boundName = "";
    this.host.shadowRoot?.replaceChildren();
    setStates(this.states, []);
  }

  /** Each attribute but `unstyled` says which control of which playground it is: it binds again (D139). */
  readonly attributes: AttributeHandlers<Table> = {
    htmlFor: () => this.changed(),
    name: () => this.changed(),
    output: () => this.changed(),
    markers: () => this.#sync(),
    unstyled: () => refreshStyles(),
    load: () => this.changed(),
  };

  protected messagesChanged(): void {
    this.#messages.configure({ overrides: this.overrides, source: this.bound?.packages });
  }
}

export const create: Factory<ControlMembers, Table, ViewHeld> = (host, states, _internals, held) =>
  new ControlImpl(host, states, held);
