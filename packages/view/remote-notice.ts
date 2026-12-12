// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The consent notice for a remote (docs/plan.md D93, D126), in the output pane of the run that
 * asked and never above the code (D106). Shown when a press of Run was held back because the
 * code would go to the site's remote and the reader has not agreed; or, with only the language
 * server on the remote, to ask whether it may check the code (D125). It names the host, and the
 * press of its button is the only one that agrees (`pg.nameRemoteHost`, D115). Focus moves to
 * the question only when a press of Run raised it, never while the reader types (`pane.ts`);
 * Escape or Cancel closes either (nothing is sent). A chunk
 * of its own: a page with no remote never loads it.
 */
import type { Translator } from "../core/i18n.ts";
import type { Playground } from "../core/facade.ts";
import { h, setText } from "./dom.ts";

/** The words of the question before a run, and of the one before checking alone (D125). */
const RUN = {
  title: "remoteTitle",
  consent: "remoteConsent",
  send: "remoteSend",
  cancel: "remoteCancel",
} as const;
const CHECK = {
  title: "remoteCheckTitle",
  consent: "remoteCheckConsent",
  send: "remoteCheckSend",
  cancel: "remoteCheckCancel",
} as const;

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
    // A remote that holds no run role asks to check the code, not to run it (D125): the press
    // connects the language server and Run stays Run.
    onclick: (event: Event) =>
      void (
        pg.state.remote?.check ? pg.activate({ by: event }) : pg.run(undefined, { by: event })
      ).catch(() => {}),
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
      const host = pg.state.remote?.host ?? "";
      const check = pg.state.remote?.check === true;
      const words = check ? CHECK : RUN;
      node.setAttribute("aria-label", t(words.title));
      setText(text, t(words.consent, { host }));
      send.setAttribute("data-pg-act", check ? "activate" : "run");
      setText(send, t(words.send, { host }));
      setText(no, t(words.cancel));
    },
    focus: () => send.focus(),
    destroy: named,
  };
  notice.update();
  return notice;
}
