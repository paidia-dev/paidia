/**
 * `<paidia-control>`'s implementation (docs/plan.md D116, D118): one control of a playground
 * (`name`: `run`, `stop`, `reset`, `activate`, `refresh`, `keymap`, `examples`, `edit`, or a
 * `defineControl` name) wherever the page puts it. The playground is the `playground` property
 * (an element or a model), else the `<paidia-playground>` that `for` names in the control's root,
 * else the one it is inside.
 *
 * Three ways to look:
 * - it wraps the site's own element (a `<button>` is the usual one): the control's presses go
 *   through it, its `disabled` and `aria-busy` follow the control, and `:state()` says the rest;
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
  isBuiltIn,
  type ControlViewHandle,
  loadControl,
  playgroundActivity,
} from "../core/controls/index.ts";
import type { Playground as Model } from "../core/facade.ts";
import { refreshStyles } from "../core/styles.ts";
import { PRESS_MS, settings } from "../kernel/index.ts";
import { type DrawnControl, drawControl } from "../view/controls.ts";
import { h } from "../view/dom.ts";
import { createViewMessages } from "../view/messages.ts";
import { type Hold, holdPress } from "../view/press.ts";
import { modelOf } from "./bind.ts";
import { BoundView } from "./bound.ts";
import { adoptElementStyles, setStates } from "./common.ts";
import type { AttributeHandlers, Factory, Implementation } from "./shell.ts";
import { wake } from "./shell.ts";
import type { ControlMembers } from "./specs.ts";
import type { CONTROL_ATTRIBUTES } from "../data/attributes.ts";

type Table = typeof CONTROL_ATTRIBUTES;

class ControlImpl extends BoundView implements Implementation<Table>, ControlMembers {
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

  constructor(host: HTMLElement, states: Set<string> | undefined) {
    super(host, states);
    host.addEventListener("click", this.#onClick);
    this.#messages.subscribe(() => this.#sync());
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
  protected override target(): Model | undefined {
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
    this.#messages.configure({ overrides: this.overrides, source: wanted.catalog });
    this.#messages.watch(mount);
    const facts = () => {
      const element = this.#for();
      return {
        output: this.#attr("output") ?? undefined,
        title: element?.getAttribute("title") || element?.getAttribute("label") || undefined,
        readOnly: wanted.readOnly,
        notice: settings().sandbox.consent === "notice",
        keymap: element?.getAttribute("keymap") === "vim" ? ("vim" as const) : undefined,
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
          choose: (example) =>
            wanted.applyChanges([{ from: 0, to: wanted.code.length, insert: example.code }], {
              as: "reader",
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
  #examples(): { id: string; label: string; code: string }[] {
    const list = (this.#for() as { examples?: unknown } | null)?.examples;
    return Array.isArray(list) ? (list as { id: string; label: string; code: string }[]) : [];
  }

  #sync(): void {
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

  #follow(el: Element, state: { disabled?: boolean; busy?: boolean; pressed?: boolean }): void {
    if (el instanceof HTMLButtonElement && !this.#pressed.has(el))
      this.#pressed.set(
        el,
        holdPress(el, () => this.#sync()),
      );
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
    put("disabled", state.disabled ? "" : undefined);
    put("aria-busy", state.busy ? "true" : undefined);
    put("aria-pressed", state.pressed === undefined ? undefined : String(state.pressed));
    this.#set.set(el, mine);
    if (state.disabled) this.host.setAttribute("data-pg-disabled", "");
    else this.host.removeAttribute("data-pg-disabled");
  }

  protected unbind(): void {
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
    unstyled: () => refreshStyles(),
    load: () => this.changed(),
  };

  protected messagesChanged(): void {
    this.#messages.configure({ overrides: this.overrides, source: this.bound?.catalog });
  }
}

export const create: Factory<ControlMembers, Table> = (host, states) =>
  new ControlImpl(host, states);
