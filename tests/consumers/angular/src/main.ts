import { defineItemView } from "paidia/element";
import { bootstrapApplication } from "@angular/platform-browser";
import { App } from "./app/app";
import { schema } from "paidia/items";
import { itemView } from "paidia/angular";
import { appConfig } from "./app/app.config";
import { Shout } from "./app/shout";

bootstrapApplication(App, appConfig)
  .then(() => document.documentElement.setAttribute("data-hydrated", ""))
  .catch((error: unknown) => console.error("bootstrap:", error));
// The playgrounds directory, where the frame documents come from: an element's `base` names
// packages only, never the frame they run in (docs/plan.md D68). Set before any Run.
void import("paidia/element/define").then(({ configure }) => configure({ base: "/paidia/" }));
defineItemView({
  kind: "application/vnd.echo.shout+json",
  schema: schema.object({ text: schema.string() }),
  view: itemView(Shout),
});
