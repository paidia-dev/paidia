import { bootstrapApplication } from "@angular/platform-browser";
import { App } from "./app/app";
import { appConfig } from "./app/app.config";

bootstrapApplication(App, appConfig)
  .then(() => document.documentElement.setAttribute("data-hydrated", ""))
  .catch((error: unknown) => console.error("bootstrap:", error));
// The playgrounds directory, where the frame documents come from: an element's `base` names
// packages only, never the frame they run in (docs/plan.md D68). Set before any Run.
void import("@paidia/core/element/define").then(({ configure }) => configure({ base: "/paidia/" }));
