// A wrapper from npm on a page whose script tag loads the built elements (docs/plan.md D135): the
// wrapper uses the elements the page has, and its bundle starts no kernel.
import {
  type PaidiaPlaygroundElement,
  Playground,
  useElementPlayground,
  usePlaygroundState,
} from "@paidia/react";
import { createElement as h, useRef } from "react";
import { createRoot } from "react-dom/client";

function App() {
  const ref = useRef<PaidiaPlaygroundElement>(null);
  const phase = usePlaygroundState(useElementPlayground(ref), (s) => s.phase);
  return h(
    "main",
    null,
    h("p", { id: "phase" }, phase ?? "none"),
    h(Playground, { ref, id: "lesson", language: "echo", defaultValue: 'echo "wrapped"' }),
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("no #root");
createRoot(root).render(h(App));
