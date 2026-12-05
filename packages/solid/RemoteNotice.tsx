/**
 * The consent notice for a remote (docs/plan.md D93), inline under the toolbar: shown when a
 * press of Run was held back because the code would go to the site's remote and the reader has
 * not agreed. It names the host, and its button is the only control whose run carries
 * `remote: true`. Focus moves to it when it appears; Escape or Cancel closes it (the press
 * stays unanswered, nothing is sent). Beside it, the states a connected remote has: waiting for
 * room, maintenance.
 */
import { createSignal, Show } from "solid-js";
import type { Playground } from "../core/playground.ts";
import { useMessages } from "./messages.ts";

export function RemoteNotice(props: { pg: Playground; showRunTab: () => void }) {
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
          ref={() => queueMicrotask(() => confirm?.focus())}
        >
          <p class="pg-remote-text" part="remote-text">
            {t("remoteConsent", { host: r().host })}
          </p>
          <button
            type="button"
            class="pg-remote-send"
            part="remote-send"
            ref={confirm}
            onClick={() => {
              props.showRunTab();
              void props.pg.run(undefined, { by: "reader", remote: true }).catch(() => {});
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
