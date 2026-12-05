import { bootstrapApplication } from "@angular/platform-browser";
import { App } from "./app/app";
import { appConfig } from "./app/app.config";

bootstrapApplication(App, appConfig)
  .then(() => document.documentElement.setAttribute("data-hydrated", ""))
  .catch((error: unknown) => console.error("bootstrap:", error));
