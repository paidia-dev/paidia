// SPDX-License-Identifier: MIT OR Apache-2.0
/// <reference types="vite/client" />
/**
 * The consent notice for a remote (docs/plan.md D93, D126), at the start of an output's pane and
 * never above the code (D106). Shown when a press of Run was held back because the code would go
 * to the site's remote and the reader has not agreed; or, with only the language server on the
 * remote, to ask whether it may check the code (D125). It names the host, and the press of its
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
 * next press asks again. The answer is the playground's, not the pane's: the question may stand in
 * another one next (a tab, a `<paidia-output>`), where a refused one does not come back and one
 * already seen takes no focus. A region (D140, `regions.ts`): a page with no remote never loads it.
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
    // A remote that holds no run role asks to check the code, not to run it (D125): the press
    // connects the language server and Run stays Run.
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

/** What the reader has seen and answered in one playground. */
interface Answers {
  /** How many held-back presses the reader has answered with Cancel. */
  dismissed: number;
  /** The reader said "not now" to checking the code on the remote (D125). */
  notNow: boolean;
  /** The held-back presses seen: one more is a press of the reader's. */
  seen: number;
}

const answers = new WeakMap<object, Answers>();

export const view: RegionView<RemoteQuestion> = (host, ctx) => {
  addDefaultSheet(css);
  const remote = ctx.feature("remote");
  const given = answers.get(ctx.key) ?? { dismissed: 0, notNow: false, seen: 0 };
  answers.set(ctx.key, given);
  let last: RemoteQuestion | undefined;
  let drawn: ReturnType<typeof draw> | undefined;
  const drop = () => {
    drawn?.destroy();
    drawn = undefined;
  };
  const cancel = () => {
    if (last?.check) given.notNow = true;
    else given.dismissed = last?.asks ?? 0;
    ctx.keepFocus(host, drop);
  };
  return {
    update(question) {
      last = question;
      const press = (question?.asks ?? 0) > given.seen;
      given.seen = Math.max(given.seen, question?.asks ?? 0);
      if (!question || (question.check ? given.notNow : question.asks <= given.dismissed)) {
        drop();
        return;
      }
      if (!drawn) {
        drawn = draw(ctx, cancel, remote);
        host.append(drawn.node);
      }
      drawn.update(question);
      // The question of a press takes focus once it is on the page, unless the reader went on since; the
      // one that only offers to check the code does not.
      if (press && !question.check) {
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
