// SPDX-License-Identifier: MIT OR Apache-2.0
/// <reference types="vite/client" />
/**
 * The consent notice for a remote (docs/plan.md D93, D126), at the start of an output's pane and
 * never above the code (D106). Shown when a press of Run was held back because the code would go
 * to the site's remote and the reader has not agreed; or to ask whether the code may be checked there: with
 * only the language server on the remote (D125), and after a press that runs nothing (Step). It names the host, and the press of its
 * Send button is the only one that agrees (the `remote` feature's `nameRemoteHost`, D115): the
 * element named holds the words and Send, not Cancel, and a press of its words names nothing
 * (D158).
 *
 * Focus moves to the question only when a press raised it and the reader has done nothing since, so that
 * a keyboard reader who waits answers it with one key, and goes back to what had it as the question goes
 * (`focus.ts`). It may come seconds after the press, once the package and this file are there: a reader who
 * typed or pressed something else by then keeps the focus, and so does one whose press did not raise it (a
 * foreign text they agreed to send, then typed in, needs a new yes). The pane's live region announces it then, and
 * each key goes on to where the reader is, never to its button. In the first half second nobody has
 * read the question, and a character typed on Send says that the reader writes on: Enter and Space press nothing there
 * then, nor where a foreign text took the place of the one that the question is for (`askFocus`). Escape or Cancel closes either (nothing is sent), until the
 * `remote` feature says to ask again: it keeps the answer (`decline()`, D249). The question may stand in
 * another pane next (a tab, a `<paidia-output>`), where one already seen takes no focus. A region (D140, `regions.ts`): a page with no remote never loads it.
 */
import type { RemoteApi } from "../core/features/remote.ts";
import { addDefaultSheet } from "../core/styles.ts";
import { buttonNames, h, setText } from "./dom.ts";
import { returnFocus } from "./focus.ts";
import type { RegionView, RemoteQuestion, ViewContext } from "./regions.ts";
import css from "./remote-notice.css?raw";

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

let nextId = 0;

/** The question's elements, drawn while it is asked. */
function draw(ctx: ViewContext, cancel: () => void, remote: Promise<RemoteApi>) {
  const textId = `pg-remote-${++nextId}`;
  const text = h("p", { id: textId, class: "pg-remote-text", part: "remote-text" });
  let check = false;
  const send: HTMLButtonElement = h("button", {
    type: "button",
    ...buttonNames("remote-send"),
    // The question gives it the focus: who hears only the button hears where the code goes.
    "aria-describedby": textId,
    // It asks to check the code, not to run it: the press starts the language server or does the step, and Run stays Run.
    onclick: (event: Event) => ctx.press(check ? "activate" : "run", event),
  });
  const no = h("button", {
    type: "button",
    ...buttonNames("remote-cancel"),
    onclick: cancel,
  });
  // The words and Send, without Cancel: only a press of Send passes through what names the host.
  const ask = h("div", { class: "pg-remote-ask" }, text, send);
  const node = h(
    "fieldset",
    {
      class: "pg-remote",
      part: "remote",
      onkeydown: (event: KeyboardEvent) => {
        if (event.key !== "Escape") return;
        event.stopPropagation();
        // Taken: a dialog around the playground, or the full window (D173), stays.
        event.preventDefault();
        cancel();
      },
    },
    ask,
    no,
  );
  returnFocus(node);
  // The question names the host in its text: only a press of Send agrees (D115, D158).
  let gone = false;
  let unname: (() => void) | undefined;
  void remote.then(
    (api) => {
      if (!gone) unname = api.nameRemoteHost(ask, { question: true });
    },
    () => {},
  );
  return {
    node,
    update(question: RemoteQuestion) {
      const t = ctx.translator;
      check = question.check;
      const words = check ? CHECK : RUN;
      node.setAttribute("aria-label", t(words.title));
      setText(text, t(words.consent, { host: question.host }));
      send.setAttribute("data-pg-act", check ? "activate" : "run");
      setText(send, t(words.send, { host: question.host }));
      setText(no, t(words.cancel));
    },
    focus: () => ctx.askFocus(send),
    destroy() {
      gone = true;
      unname?.();
      node.remove();
    },
  };
}

/** The held-back presses that each playground's questions showed: one more is a press of the reader's. */
const seen = new WeakMap<object, number>();

export const view: RegionView<RemoteQuestion> = (host, ctx) => {
  addDefaultSheet(css);
  const remote = ctx.feature("remote");
  let drawn: ReturnType<typeof draw> | undefined;
  const drop = () => {
    drawn?.destroy();
    drawn = undefined;
  };
  const cancel = () => {
    ctx.keepFocus(host, drop);
    void remote.then(
      (api) => api.decline(),
      () => {},
    );
  };
  return {
    update(question) {
      if (!question) {
        drop();
        return;
      }
      const before = seen.get(ctx.key) ?? 0;
      const press = question.asks > before;
      seen.set(ctx.key, Math.max(before, question.asks));
      if (!drawn) {
        drawn = draw(ctx, cancel, remote);
        host.append(drawn.node);
      }
      drawn.update(question);
      // The question of a press takes focus once it is on the page, unless the reader went on since; the
      // one that only offers to check the code does not.
      if (press) {
        const focusing = drawn;
        queueMicrotask(() => {
          if (drawn === focusing && focusing.node.isConnected && !ctx.wentOn(host))
            focusing.focus();
        });
      }
    },
    destroy: drop,
  };
};
