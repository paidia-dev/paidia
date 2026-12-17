import { defineControl } from "@paidia/core/controls";
import { defineItemView } from "@paidia/core/element";
import { h, hydrate } from "preact";
import { schema } from "@paidia/core/items";
import { App, richView, shout } from "./ViewsApp.ts";

const root = document.getElementById("root");
if (!root) throw new Error("no #root");
hydrate(h(App, null), root);
document.documentElement.setAttribute("data-hydrated", "");
// The playgrounds directory, where the frame documents come from: an element's `base` names
// packages only, never the frame they run in (docs/plan.md D68). Set before any Run.
void import("@paidia/core/element/define").then(({ configure }) => configure({ base: "/paidia/" }));
defineItemView({
  kind: "application/vnd.echo.shout+json",
  schema: schema.object({ text: schema.string() }),
  view: shout,
});
defineControl({
  name: "site.rich",
  state: () => ({ label: "Rich" }),
  press: (pg, event) => void pg.run("rich", { by: event as Event }),
  view: richView,
});
