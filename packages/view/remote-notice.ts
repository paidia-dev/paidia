// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The consent notice for a remote (docs/plan.md D93, D126), in the output pane of the run that
 * asked and never above the code (D106). Shown when a press of Run was held back because the
 * code would go to the site's remote and the reader has not agreed. It names the host, and the
 * press of its button is the only one that agrees (`pg.nameRemoteHost`, D115). Focus moves to
 * it when it appears; Escape or Cancel closes it (the press stays unanswered, nothing is
 * sent). A chunk of its own: a page with no remote never loads it.
 */
import type { Translator } from "../core/i18n.ts";
import type { Playground } from "../core/facade.ts";
import { h, setText } from "./dom.ts";

export interface RemoteNotice {
  readonly node: HTMLElement;
  /** Says the words again (the host, the language). */
  update(): void;
  focus(): void;
  destroy(): void;
}

export function createRemoteNotice(
  pg: Playground,
  translator: () => Translator,
  cancel: () => void,
): RemoteNotice {
  const text = h("p", { class: "pg-remote-text", part: "remote-text" });
  const send = h("button", {
    type: "button",
    class: "pg-remote-send",
    part: "remote-send",
    "data-pg-act": "run",
    onclick: (event: Event) => void pg.run(undefined, { by: event }).catch(() => {}),
  });
  const no = h("button", {
    type: "button",
    class: "pg-remote-cancel",
    part: "remote-cancel",
    onclick: cancel,
  });
  const node = h(
    "fieldset",
    {
      class: "pg-remote",
      part: "remote",
      onkeydown: (event: KeyboardEvent) => {
        if (event.key !== "Escape") return;
        event.stopPropagation();
        cancel();
      },
    },
    text,
    send,
    no,
  );
  // The question names the host in its text: only a press through it agrees (D115).
  const named = pg.nameRemoteHost(node, { question: true });
  const notice: RemoteNotice = {
    node,
    update() {
      const t = translator();
      node.setAttribute("aria-label", t("remoteTitle"));
      setText(text, t("remoteConsent", { host: pg.state.remote?.host ?? "" }));
      setText(send, t("remoteSend"));
      setText(no, t("remoteCancel"));
    },
    focus: () => send.focus(),
    destroy: named,
  };
  notice.update();
  return notice;
}
