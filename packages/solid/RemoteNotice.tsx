/**
 * The consent notice for a remote (docs/plan.md D93), in the output pane of the run that asked and
 * never above the code (D106). Shown when a press of Run was held back because the code would go
 * to the site's remote and the reader has not agreed. It names the host, and the press of its button is the
 * only one that agrees (`pg.nameRemoteHost`, D115). Focus moves to it when it appears; Escape or
 * Cancel closes it (the press stays unanswered, nothing is sent).
 */
import { createSignal, onCleanup, Show } from "solid-js";
import type { Playground } from "../core/playground.ts";
import { useMessages } from "./messages.ts";

export function RemoteNotice(props: { pg: Playground }) {
  const t = useMessages();
  /** How many held-back presses the reader has answered with Cancel. */
  const [dismissed, setDismissed] = createSignal(0);
  const remote = () => props.pg.state.remote;
  const asking = () => {
    const r = remote();
    return r?.status === "consent" && (r.asks ?? 0) > dismissed();
  };
  const cancel = () => setDismissed(remote()?.asks ?? 0);
  let confirm: HTMLButtonElement | undefined;
  return (
    <Show when={asking() ? remote() : undefined}>
      {(r) => (
        <fieldset
          class="pg-remote"
          part="remote"
          aria-label={t("remoteTitle")}
          onKeyDown={(e) => {
            if (e.key !== "Escape") return;
            e.stopPropagation();
            cancel();
          }}
          ref={(el) => {
            queueMicrotask(() => confirm?.focus());
            // The question names the host in its text: only a press through it agrees (D115).
            onCleanup(props.pg.nameRemoteHost(el, { question: true }));
          }}
        >
          <p class="pg-remote-text" part="remote-text">
            {t("remoteConsent", { host: r().host })}
          </p>
          <button
            type="button"
            class="pg-remote-send"
            part="remote-send"
            data-pg-act="run"
            ref={(el) => {
              confirm = el;
            }}
            onClick={(event) => {
              void props.pg.run(undefined, { by: event }).catch(() => {});
            }}
          >
            {t("remoteSend")}
          </button>
          <button type="button" class="pg-remote-cancel" part="remote-cancel" onClick={cancel}>
            {t("remoteCancel")}
          </button>
        </fieldset>
      )}
    </Show>
  );
}
