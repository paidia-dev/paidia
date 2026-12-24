/// <reference types="vite/client" />
/**
 * `<paidia-tabs>`'s implementation (docs/plan.md D196): a group of whole playgrounds of which one shows
 * at a time, under a row of tabs. The playgrounds are the element's children and stay as the page wrote
 * them: each is given to the slot of a panel in the shadow root, and the panels of the others are
 * hidden, so a playground that has not been shown loads nothing (`shell.ts`) and one that has keeps its
 * code, its engine and its outputs.
 *
 * What shows a tab: the reader's press; a word the browser finds in it or a link to something in it
 * (`hidden="until-found"`), a share link of its playground; `show()`. With `sync`, a press holds for
 * every group of that name, on this page and on the site's later ones. When a press changes what is
 * above or below the row, the row stays where it is in the window.
 */
import { refreshStyles, sheetOf } from "../core/styles.ts";
import type { TABS_ATTRIBUTES } from "../data/attributes.ts";
import { packageIndex } from "../kernel/index.ts";
import { h, keyedList, set } from "../view/dom.ts";
import css from "../view/group.css?raw";
import { panelRole, tabRow } from "../view/tab-row.ts";
import { adoptElementStyles, setStates } from "./common.ts";
import { choices, choose } from "./tabs-choice.ts";
import { keepingPlace, letGo } from "./tabs-place.ts";
import type { AttributeHandlers, Factory, Implementation } from "./shell.ts";
import type { TabsHeld, TabsMembers } from "./specs.ts";

type Table = typeof TABS_ATTRIBUTES;

let sheet: CSSStyleSheet | undefined;

/** The groups on the page: what a press in one tells the others of its `sync`. */
const groups = new Set<TabsImpl>();

/** Children that draw nothing: no tabs of the group. */
const UNDRAWN = "script, style, link, template";

/**
 * What a tab's name is read from, on its playground: `label`, else the language's name, which a build
 * writes as `data-pg-name` and the index of the packages gives.
 */
const NAMING = ["label", "language", "base", "data-pg-name"];

/** A tab's playground, which may stand in an element of the page's own (a framework's island). */
const playgroundOf = (tab: Element): Element =>
  tab.matches("paidia-playground") ? tab : (tab.querySelector("paidia-playground") ?? tab);

/** The package a playground is of: where its index is, and its language. */
const packageOf = (playground: Element): string =>
  JSON.stringify([playground.getAttribute("base"), playground.getAttribute("language")]);

/**
 * The ids the page's address names: a link's to an element, and those of the playgrounds a share link
 * has a program for (`core/features/share.ts`).
 */
function linkedIds(): string[] {
  const hash = location.hash.slice(1);
  const shared = hash.split("&").flatMap((part) => /^pg\.([^=]+)=/.exec(part)?.[1] ?? []);
  return [hash, ...shared].flatMap((id) => {
    try {
      return id === "" ? [] : [decodeURIComponent(id)];
    } catch {
      return [];
    }
  });
}

class TabsImpl implements Implementation<Table, TabsHeld>, TabsMembers {
  readonly #host: HTMLElement;
  readonly #states: Set<string> | undefined;
  /** What tells a child from the others, for its tab's and its panel's `id`. */
  readonly #keys = new WeakMap<Element, string>();
  #made = 0;
  /** The languages' names, by the attributes that give the package. */
  readonly #names = new Map<string, string>();
  #shown: Element | undefined;
  /** Whether what shows was chosen, by the reader or a link; until then a child that comes later may be it. */
  #settled = false;
  /** The child whose panel the browser uncovers itself, once it has told of it. */
  #uncovered: Element | undefined;
  readonly #box = h("div", { class: "pg-group-panels" });
  readonly #row = tabRow<Element>({
    key: (tab) => this.#key(tab),
    title: (tab) => this.#title(tab),
    tabId: (key) => `tab-${key}`,
    panelId: (key) => `panel-${key}`,
    selected: () => this.#shown && this.#key(this.#shown),
    select: (key) => {
      const tab = this.#tabs().find((t) => this.#key(t) === key);
      if (tab) this.#choose(tab);
    },
  });
  readonly #panels = keyedList<Element>(
    this.#box,
    null,
    (tab) => this.#key(tab),
    (tab) => {
      const key = this.#key(tab);
      const slot = h("slot");
      const panel = h(
        "div",
        {
          class: "pg-group-panel",
          id: `panel-${key}`,
          "aria-labelledby": `tab-${key}`,
          onbeforematch: () => this.#uncover(tab),
        },
        slot,
      );
      return {
        node: panel,
        update: () => {
          slot.assign(tab);
          set(panel, "role", panelRole(this.#tabs().length));
          set(panel, "data-name", this.#title(tab));
          if (tab !== this.#shown) set(panel, "hidden", "until-found");
          else if (tab !== this.#uncovered) set(panel, "hidden", false);
        },
      };
    },
  );
  readonly #watcher = new MutationObserver(() => this.#draw());

  constructor(host: HTMLElement, states: Set<string> | undefined) {
    this.#host = host;
    this.#states = states;
  }

  /** The children that are tabs. */
  #tabs(): Element[] {
    return [...this.#host.children].filter((child) => !child.matches(UNDRAWN));
  }

  #key(tab: Element): string {
    const key = this.#keys.get(tab) ?? `${++this.#made}`;
    this.#keys.set(tab, key);
    return key;
  }

  /** What the reader's choice is kept as, and found by in other groups. */
  #name(tab: Element): string {
    const playground = playgroundOf(tab);
    return playground.getAttribute("label") || playground.getAttribute("language") || "";
  }

  /** What a tab shows: its playground's `label`, else the name of its language, else its place. */
  #title(tab: Element): string {
    const playground = playgroundOf(tab);
    return (
      playground.getAttribute("label") ||
      playground.getAttribute("data-pg-name") ||
      this.#names.get(packageOf(playground)) ||
      playground.getAttribute("language") ||
      `${this.#tabs().indexOf(tab) + 1}`
    );
  }

  /** Reads a language's name in the index of its packages, which the playground shown reads too. */
  async #learn(playground: Element): Promise<void> {
    const language = playground.getAttribute("language");
    const key = packageOf(playground);
    if (!language || this.#names.has(key)) return;
    if (playground.getAttribute("label") || playground.getAttribute("data-pg-name")) return;
    this.#names.set(key, language);
    try {
      const found = await packageIndex(playground.getAttribute("base") ?? undefined).find(language);
      if (!found) return;
      this.#names.set(key, found.name);
      this.#draw();
    } catch {
      // The playground says why its package cannot be read; the tab has the language's id.
    }
  }

  /** The tab the page's address names. */
  #linked(tabs: readonly Element[]): Element | undefined {
    const root = this.#host.getRootNode() as Document | ShadowRoot;
    const named = linkedIds().flatMap((id) => root.getElementById(id) ?? []);
    return tabs.find((tab) => named.some((element) => tab.contains(element)));
  }

  /** The tab the reader chose in a group of this name, here or on another page. */
  #chosen(tabs: readonly Element[]): Element | undefined {
    const sync = this.#host.getAttribute("sync");
    if (!sync) return undefined;
    for (const name of choices(sync)) {
      const tab = tabs.find((t) => this.#name(t) === name);
      if (tab) return tab;
    }
    return undefined;
  }

  #draw(): void {
    const tabs = this.#tabs();
    if (!this.#settled || !this.#shown || !tabs.includes(this.#shown)) {
      const found = this.#linked(tabs) ?? this.#chosen(tabs);
      this.#shown = found ?? tabs[0];
      this.#settled = found !== undefined || document.readyState !== "loading";
    }
    for (const tab of tabs) void this.#learn(playgroundOf(tab));
    // A caption is no list to name.
    const label = tabs.length === 1 ? undefined : this.#host.getAttribute("label");
    set(this.#row.node, "aria-label", label || undefined);
    this.#row.set(tabs);
    this.#panels.set(tabs);
  }

  /** Shows a tab. What held the group's height for the one before is let go. */
  #select(tab: Element): void {
    this.#shown = tab;
    this.#settled = true;
    letGo(this.#box);
    this.#draw();
  }

  /** The reader's press: it holds for every group of the same `sync`. */
  #choose(tab: Element): void {
    const sync = this.#host.getAttribute("sync");
    keepingPlace(this.#row.node, this.#box, () => {
      this.#select(tab);
      if (!sync) return;
      choose(sync, this.#name(tab));
      for (const group of groups)
        if (group !== this && group.#host.getAttribute("sync") === sync) group.#follow();
    });
  }

  /** Another group's press, or another `sync`: the tab chosen, if this group has it. */
  #follow(): void {
    const tab = this.#chosen(this.#tabs());
    if (tab && tab !== this.#shown) this.#select(tab);
  }

  /**
   * The browser found a word in a panel that is hidden, or follows a link into it, and scrolls there
   * next. It takes the panel's `hidden` away itself, and needs it there until then: else it leaves
   * what the group is in, a closed `<details>`, as it is.
   */
  #uncover(tab: Element): void {
    this.#uncovered = tab;
    this.#select(tab);
    setTimeout(() => {
      this.#uncovered = undefined;
      this.#draw();
    });
  }

  /** The address changed: a link to a tab that the browser did not uncover, or a share link's. */
  readonly #follows = (): void => {
    const tab = this.#linked(this.#tabs());
    if (!tab || tab === this.#shown) return;
    this.#select(tab);
    tab.scrollIntoView();
  };

  async show(playground: Element): Promise<void> {
    const tab = this.#tabs().find((t) => t.contains(playground));
    if (!tab) throw new TypeError("<paidia-tabs>.show(): expected a playground of this group");
    if (tab !== this.#shown) keepingPlace(this.#row.node, this.#box, () => this.#select(tab));
  }

  // ---- Implementation

  connected(): void {
    if (!this.#host.shadowRoot) {
      const root = this.#host.attachShadow({ mode: "open", slotAssignment: "manual" });
      sheet ??= sheetOf(css);
      root.adoptedStyleSheets = [sheet];
      adoptElementStyles(root, this.#host);
      root.append(h("div", { class: "pg pg-group", part: "root" }, this.#row.node), this.#box);
    }
    groups.add(this);
    addEventListener("hashchange", this.#follows);
    this.#watcher.observe(this.#host, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: NAMING,
    });
    this.#draw();
    setStates(this.#states, ["mounted"]);
  }

  disconnected(): void {
    groups.delete(this);
    removeEventListener("hashchange", this.#follows);
    this.#watcher.disconnect();
  }

  moved(): void {}

  readonly properties = {};

  readonly attributes: AttributeHandlers<Table> = {
    label: () => this.#draw(),
    sync: () => this.#follow(),
    unstyled: () => refreshStyles(),
  };
}

export const create: Factory<TabsMembers, Table, TabsHeld> = (host, states) =>
  new TabsImpl(host, states);
