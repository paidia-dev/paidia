import { hydrate } from "svelte";
import App from "./App.svelte";

const root = document.getElementById("root");
if (!root) throw new Error("no #root");
// A mismatch between the server's HTML and the first render is reported to the console (a
// development build of the components says so; see build.ts).
hydrate(App, { target: root });
document.documentElement.setAttribute("data-hydrated", "");
