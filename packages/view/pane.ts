// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * One output of a playground in plain DOM (docs/plan.md D40, D69, D118): its status and its
 * items, as the tab view shows the selected one. The base view draws what every page has:
 * text and ANSI items, the failure's words, the placeholder and the page's own copy of the
 * output through a named slot. An output that needs more (a kind that is neither, or the
 * remote's consent question) hands the pane over to the rich view, which loads then
 * (`PaneOptions.rich`); nothing of it is on a page without one.
 *
 * Showing an output makes it live (`follow`): a `change` or `demand` output is produced once the
 * engine is ready and it is empty or stale. A `run` output shows "Press Run" until Run fills it.
 * Stale items stay, marked, until replaced. A failure is words in the pane. The page's own copy of
 * the output (`<div slot="output-<id>">`, what a build writes beside the code, D86) shows in the
 * empty pane, so what a reader saw before the element mounted stays until items replace it.
 */
import { parseAnsi } from "../core/ansi.ts";
import { failureText } from "../core/controls/index.ts";
import type { Translator } from "../core/i18n.ts";
import type { Playground } from "../core/playground.ts";
import type { Item, OutputSnapshot, Range } from "../protocol/index.ts";
import { type Entry, h, keyedList, outputSink, set, setText } from "./dom.ts";
import { type Linker, linkerFor, linkState } from "./linker.ts";

/** What the rich view gives back: the pane's element, and what to tell it. */
export interface RichPane {
  readonly node: HTMLElement;
  /** Called once the node has taken the base pane's place in the page. */
  attached?(): void;
  setTranslator(t: Translator): void;
  destroy(): void;
}

export interface PaneOptions {
  pg: Playground;
  output: string;
  translator(): Translator;
  role?: string;
  id?: string;
  labelledBy?: string;
  /** Show the consent question here, when a press of Run was held back (D93). */
  notice?: boolean;
  chrome?: "full" | "none";
  /** Loads the rich view of this output; the pane keeps its own while it loads and until it is there. */
  rich?: (options: RichOptions) => Promise<RichPane>;
}

/** What the rich view needs to take the pane over. */
export interface RichOptions {
  /** An element already in the page, after the base pane: the rich view renders into it (it sees the page's ancestors). */
  mount: HTMLElement;
  pg: Playground;
  output: string;
  role: string | undefined;
  id: string | undefined;
  labelledBy: string | undefined;
  notice: boolean;
  chrome: "full" | "none";
  translator: Translator;
}

export interface Pane {
  /** The pane's nodes now, in order: its element, and the rich view's mount while that loads; the rich view's alone after. */
  readonly nodes: readonly Node[];
  update(): void;
  destroy(): void;
}

const PLAIN = new Set(["text/plain", "text/x-ansi"]);

/** Whether every item is of a kind the base view draws. */
const plain = (items: readonly Item[]): boolean => items.every((i) => PLAIN.has(i.kind));

export function createPane(options: PaneOptions): Pane {
  const { pg, output } = options;
  const release = pg.follow(output);
  const linker: Linker = linkerFor(pg, () => pg.output(output).firstLine);
  let wantsRich = false;
  let rich: RichPane | undefined;
  let destroyed = false;

  const srRunning = h("span", { class: "pg-sr" });
  const status = h("p", { part: "status" });
  const slot = h("slot", { name: `output-${output}` });
  const placeholder = h("p", { class: "pg-placeholder", part: "placeholder" });
  let slotted = false;
  slot.addEventListener("slotchange", () => {
    slotted = slot.assignedNodes().length > 0;
    update();
  });

  const root = h("div", {
    part: "output",
    "data-output": output,
    id: options.id,
    role: options.role,
    "aria-labelledby": options.labelledBy,
    "aria-live": "polite",
  });
  let node: HTMLElement = root;
  let loading: HTMLElement | undefined;
  // Items go after this marker; the status, the page's copy and the placeholder before it.
  const itemsStart = document.createComment("");
  const items = keyedList<Item>(
    root,
    null,
    (item, index) => item.id ?? `#${index}`,
    (item) => drawItem(item),
  );
  root.append(slot, itemsStart);

  function drawItem(first: Item): Entry<Item> {
    const frame = h("div", { part: "item", class: "pg-item-frame" });
    let content: HTMLElement | undefined;
    let sink: ReturnType<typeof outputSink> | undefined;
    let shown: Item | undefined;
    const actions = h("div", { class: "pg-actions", part: "actions" });
    let current = first;
    const show = (ranges: readonly Range[]) => linker.show(ranges);
    const source = () => current.source;
    frame.addEventListener("mouseenter", () => source() && show([source() as Range]));
    frame.addEventListener("mouseleave", () => source() && show([]));
    frame.addEventListener("focusin", () => source() && show([source() as Range]));
    frame.addEventListener("focusout", () => source() && show([]));
    return {
      node: frame,
      update(item) {
        current = item;
        const same = shown?.kind === item.kind;
        if (!same || !content) {
          sink?.destroy();
          sink = undefined;
          content =
            item.kind === "text/x-ansi"
              ? h("pre", {
                  class: `pg-item pg-item-ansi pg-${(item.data as { stream: string }).stream}`,
                  part: "item-ansi",
                })
              : h("pre", { class: "pg-item pg-item-text", part: "item-text" });
          if (item.kind === "text/plain") sink = outputSink(content);
          frame.replaceChildren(content, ...(actions.parentNode ? [actions] : []));
        }
        if (item.kind === "text/x-ansi") {
          const data = item.data as { text: string; stream: string };
          if (shown?.data !== item.data) {
            content.replaceChildren(
              ...parseAnsi(data.text).map((run) =>
                run.classes
                  ? h("span", { class: run.classes }, run.text)
                  : document.createTextNode(run.text),
              ),
            );
            set(content, "class", `pg-item pg-item-ansi pg-${data.stream}`);
          }
        } else {
          const text = String(item.data);
          const was = sink?.text ?? "";
          if (text.startsWith(was)) sink?.append(text.slice(was.length));
          else sink?.set(text);
        }
        shown = item;
        // Hover, focus and the page's marks.
        const range = item.source;
        const state = range ? linkState(linker, range) : { linked: false, marked: false };
        frame.classList.toggle("pg-linked", state.linked);
        frame.classList.toggle("pg-marked", state.marked);
        // The actions: buttons that act on this item while the pane is live.
        const list = item.actions ?? [];
        if (list.length === 0) actions.remove();
        else {
          const live = pg.isLive(output) && !!item.id;
          actions.replaceChildren(
            ...list.map((a) =>
              h(
                "button",
                {
                  type: "button",
                  class: "pg-action",
                  part: "action",
                  "data-pg-act": "run",
                  disabled: !live,
                  onclick: (event: Event) =>
                    void pg.act(output, item.id ?? "", a.id, a.args, { by: event }).catch(() => {}),
                },
                a.title,
              ),
            ),
          );
          if (!actions.parentNode) frame.append(actions);
        }
      },
      destroy() {
        sink?.destroy();
        if (current.source) show([]);
      },
    };
  }

  function update(): void {
    if (destroyed || rich) return;
    const t = options.translator();
    const snapshot: OutputSnapshot = pg.output(output);
    const decl = pg.outputs.find((o) => o.id === output);
    const running = snapshot.status === "running";
    const stale = pg.state.stale.includes(output);
    const empty = snapshot.items.length === 0 && !running;
    const triggers = decl?.triggers ?? [];
    const remote = pg.state.remote;
    if (
      !plain(snapshot.items) ||
      (options.notice && remote?.status === "consent" && (remote.asks ?? 0) > 0)
    )
      handOver();
    set(
      root,
      "class",
      `pg-output${stale ? " pg-stale" : ""}${options.chrome === "none" ? " pg-bare" : ""}`,
    );
    set(root, "data-status", snapshot.status);
    setText(srRunning, running ? t("srRunning") : "");
    srRunning.hidden = !running;
    if (!running) srRunning.remove();
    else if (!srRunning.parentNode) root.prepend(srRunning);
    const message = failureText(snapshot, t);
    if (message) {
      set(status, "class", `pg-status pg-status-${snapshot.status}`);
      setText(status, message);
      if (!status.parentNode) root.insertBefore(status, slot);
    } else status.remove();
    slot.hidden = !empty;
    const showPlaceholder =
      empty &&
      !slotted &&
      snapshot.status === "idle" &&
      triggers.includes("run") &&
      !triggers.includes("change");
    if (showPlaceholder) {
      setText(placeholder, t("pressRun"));
      if (!placeholder.parentNode) root.insertBefore(placeholder, itemsStart);
    } else placeholder.remove();
    items.set(rich ? [] : snapshot.items);
  }

  /** Hands the pane to the rich view: it loads now, and takes this pane's place when it is there. */
  function handOver(): void {
    if (wantsRich || !options.rich) return;
    wantsRich = true;
    // The rich view renders where it will stay, so what it reads of its ancestors is the page's:
    // wait until the base pane is in the page.
    const start = (tries: number): void => {
      if (destroyed) return;
      if (!root.isConnected && tries > 0) {
        requestAnimationFrame(() => start(tries - 1));
        return;
      }
      const mount = h("div", { class: "pg-rich" });
      root.after(mount);
      loading = mount;
      load(mount);
    };
    queueMicrotask(() => start(60));
  }

  function load(mount: HTMLElement): void {
    if (!options.rich) return;
    void options
      .rich({
        mount,
        pg,
        output,
        role: options.role,
        id: options.id,
        labelledBy: options.labelledBy,
        notice: options.notice === true,
        chrome: options.chrome ?? "full",
        translator: options.translator(),
      })
      .then(
        (view) => {
          if (destroyed) {
            view.destroy();
            mount.remove();
            return;
          }
          rich = view;
          loading = undefined;
          items.destroy();
          root.remove();
          node = view.node;
          view.attached?.();
        },
        () => {
          wantsRich = false;
          loading = undefined;
          mount.remove();
        },
      );
  }

  update();
  return {
    get nodes() {
      return rich ? [node] : loading ? [root, loading] : [root];
    },
    update() {
      if (rich) rich.setTranslator(options.translator());
      else update();
    },
    destroy() {
      destroyed = true;
      release();
      items.destroy();
      rich?.destroy();
    },
  };
}
