/**
 * The `headless` configuration's script (docs/plan.md D108): a model with no view, and
 * one run of the page's code, bundled by `configurations-prepare.ts` as a site's build
 * would. The run's text goes into `#result`.
 */
import { configure, createPlayground } from "../packages/core/index.ts";

// The playgrounds directory, where the frame documents come from: a bundled page has no
// built directory beside its script, and a playground's `base` names packages only, never
// the frame they run in (docs/plan.md D68).
configure({ base: "/" });
const result = document.getElementById("result") as HTMLOutputElement;
const pg = createPlayground({ language: "echo", code: 'echo "headless"' });
const done = await pg.run("run");
result.textContent = (done.outputs["run"]?.items ?? [])
  .map((item) => {
    const data = item.data as string | { text?: string };
    return typeof data === "string" ? data : (data.text ?? "");
  })
  .join("");
