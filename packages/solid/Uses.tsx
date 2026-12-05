/**
 * "Uses: Area, Setup": the cells that this one builds on (docs/plan.md D92), as links, in the
 * toolbar's own line beside the language: it never takes a line of its own, so it never
 * moves the code. Following one goes to that cell (`#id`, or the host's `onUse`).
 */
import type { Use } from "../core/cells.ts";
import { useMessages } from "./messages.ts";

export function Uses(props: { uses: readonly Use[]; onUse?: ((id: string) => void) | undefined }) {
  const t = useMessages();
  return (
    <span class="pg-uses" part="uses">
      {t("uses")}{" "}
      {props.uses.map((use, index) => (
        <>
          {index > 0 ? ", " : ""}
          <a
            class="pg-uses-link"
            part="uses-link"
            href={`#${use.id}`}
            onClick={(event) => {
              if (!props.onUse) return;
              event.preventDefault();
              props.onUse(use.id);
            }}
          >
            {use.label}
          </a>
        </>
      ))}
    </span>
  );
}
