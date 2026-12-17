import { createSSRApp } from "vue";
import App from "./App.vue";

const root = document.getElementById("root");
if (!root) throw new Error("no #root");
// A mismatch between the server's HTML and the first render is reported to the console.
const app = createSSRApp(App);
app.config.warnHandler = (message) => console.warn(`vue: ${message}`);
app.mount(root);
document.documentElement.setAttribute("data-hydrated", "");
// The playgrounds directory, where the frame documents come from: an element's `base` names
// packages only, never the frame they run in (docs/plan.md D68). Set before any Run.
void import("@paidia/core/element/define").then(({ configure }) => configure({ base: "/paidia/" }));
