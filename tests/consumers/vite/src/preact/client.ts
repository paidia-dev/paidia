import { h, hydrate } from "preact";
import { App } from "./App.ts";

const root = document.getElementById("root");
if (!root) throw new Error("no #root");
hydrate(h(App, null), root);
document.documentElement.setAttribute("data-hydrated", "");
// The playgrounds directory, where the frame documents come from: an element's `base` names
// packages only, never the frame they run in (docs/plan.md D68). Set before any Run.
void import("@paidia/core/element/define").then(({ configure }) => configure({ base: "/paidia/" }));
