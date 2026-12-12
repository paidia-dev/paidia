// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * One output of a playground in plain DOM (docs/plan.md D40, D69, D118, D126): its status and its
 * items, as the tab view shows the selected one. The pane draws what every page has (text and
 * ANSI items, the failure's words, the placeholder and the page's own copy of the output through
 * a named slot); each other kind of item is a view of its own, loaded with the first item of its
 * kind (`item.ts`), and the remote's consent question loads when it is asked (`remote-notice.ts`).
 * Nothing of them is on a page whose outputs print text.
 *
 * Showing an output makes it live (`follow`): a `change` or `demand` output is produced once the
 * engine is ready and it is empty or stale. A `run` output shows "Press Run" until Run fills it.
 * Stale items stay, marked, until replaced. A failure is words in the pane. The page's own copy of
 * the output (`<div slot="output-<id>">`, what a build writes beside the code, D86) shows in the
 * empty pane, so what a reader saw before the element mounted stays until items replace it.
 */
import { failureText } from "../core/controls/index.ts";
import type { Translator } from "../core/i18n.ts";
import type { Playground } from "../core/facade.ts";
import type { OutputSnapshot } from "../data/snapshot.ts";
import type { Item } from "../protocol/index.ts";
import { h, keyedList, set, setText } from "./dom.ts";
import { createItemEntry, type ItemEnv } from "./item.ts";
import { type Linker, linkerFor } from "./linker.ts";
import type { RemoteNotice } from "./remote-notice.ts";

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
  /** The element that holds the pane: a view the site wrote gets its host in its light DOM (D124). */
  owner?: HTMLElement;
}

export interface Pane {
  /** The pane's element. */
  readonly root: HTMLElement;
  /** The pane's nodes, in order. */
  readonly nodes: readonly Node[];
  update(): void;
  destroy(): void;
}

export function createPane(options: PaneOptions): Pane {
  const { pg, output } = options;
  const release = pg.follow(output);
  const linker: Linker = linkerFor(pg, () => pg.output(output).firstLine);
  let destroyed = false;
  /** How many held-back presses the reader has answered with Cancel. */
  let dismissed = 0;
  /** The reader said "not now" to checking the code on the remote (D125). */
  let notNow = false;
  let notice: RemoteNotice | undefined;
  let askedNotice = false;
  /** The held-back presses this pane has seen (`remote.asks`): one more is a press of the reader's. */
  let seen = 0;
  /** A press raised the question before its chunk came: it takes focus when drawn. */
  let pressed = false;

  const srRunning = h("span", { class: "pg-sr" });
  const status = h("p", { part: "status" });
  const slot = h("slot", { name: `output-${output}` });
  const degraded = h("p", { class: "pg-note-line", part: "degraded" });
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
  // Items go after this marker; the status, the page's copy and the placeholder before it.
  const itemsStart = document.createComment("");
  const env: ItemEnv = {
    catalog: () => pg.catalog,
    language: () => pg.language?.id,
    translator: options.translator,
    linker: () => linker,
    live: (item) => pg.isLive(output) && !!item.id,
    act: (item, action, args, event) =>
      void pg.act(output, item.id ?? "", action, args, { by: event ?? "host" }).catch(() => {}),
    siteOwner: () => (pg.foreign ? undefined : options.owner),
  };
  const items = keyedList<Item>(
    root,
    null,
    (item, index) => item.id ?? `#${index}`,
    (item) => createItemEntry(env, item),
  );
  root.append(slot, itemsStart);

  /**
   * The consent question: loaded when a held-back press asks, gone when answered. It takes focus
   * only when the reader's own press raised it (`press`), so that a keyboard reader answers it at
   * once. Raised otherwise (a foreign text the reader agreed to send, then typed in, needs a new
   * yes) it takes none: the pane's live region announces it, and every key the reader types goes
   * on to the editor, never to its button.
   */
  function question(asking: boolean, press = false): void {
    if (!asking) {
      notice?.destroy();
      notice?.node.remove();
      notice = undefined;
      askedNotice = false;
      pressed = false;
      return;
    }
    if (notice) {
      notice.update();
      if (press && !pg.state.remote?.check) notice.focus();
      return;
    }
    pressed ||= press;
    if (askedNotice) return;
    askedNotice = true;
    void import("./remote-notice.ts").then(
      (m) => {
        if (destroyed || !askedNotice) return;
        notice = m.createRemoteNotice(pg, options.translator, () => {
          if (pg.state.remote?.check) notNow = true;
          else dismissed = pg.state.remote?.asks ?? 0;
          update();
        });
        root.prepend(notice.node);
        // The question of a press takes focus; the one that only offers to check the code does not.
        if (pressed && !pg.state.remote?.check) notice.focus();
        pressed = false;
      },
      () => {
        askedNotice = false;
      },
    );
  }

  function update(): void {
    if (destroyed) return;
    const t = options.translator();
    const snapshot: OutputSnapshot = pg.output(output);
    const decl = pg.outputs.find((o) => o.id === output);
    const running = snapshot.status === "running";
    const stale = pg.state.stale.includes(output);
    const empty = snapshot.items.length === 0 && !running;
    const triggers = decl?.triggers ?? [];
    const remote = pg.state.remote;
    const asks = remote?.asks ?? 0;
    const press = asks > seen;
    seen = Math.max(seen, asks);
    question(
      options.notice === true &&
        remote?.status === "consent" &&
        (remote.check ? !notNow : asks > dismissed),
      press,
    );
    set(
      root,
      "class",
      `pg-output${stale ? " pg-stale" : ""}${options.chrome === "none" ? " pg-bare" : ""}`,
    );
    set(root, "data-status", snapshot.status);
    setText(srRunning, running ? t("srRunning") : "");
    srRunning.hidden = !running;
    if (!running) srRunning.remove();
    else if (!srRunning.parentNode) root.insertBefore(srRunning, status.parentNode ? status : slot);
    const message = failureText(snapshot, t);
    if (message) {
      set(status, "class", `pg-status pg-status-${snapshot.status}`);
      setText(status, message);
      if (!status.parentNode) root.insertBefore(status, slot);
    } else status.remove();
    // This browser runs a variant that lacks features the package declares: said here, with the
    // output the run fills, and below the code (D94).
    const lacks = pg.snapshot.degraded;
    if (lacks.length > 0 && triggers.includes("run")) {
      setText(degraded, t("degraded", { name: pg.language?.name ?? "", features: t.list(lacks) }));
      if (!degraded.parentNode) root.insertBefore(degraded, slot);
    } else degraded.remove();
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
    items.set(snapshot.items);
  }

  update();
  return {
    root,
    nodes: [root],
    update,
    destroy() {
      destroyed = true;
      release();
      items.destroy();
      question(false);
    },
  };
}
