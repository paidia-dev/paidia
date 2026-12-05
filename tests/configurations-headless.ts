/**
 * The `headless` configuration's script (docs/plan.md D108): a model with no view, and
 * one run of the page's code, bundled by `configurations-prepare.ts` as a site's build
 * would. The run's text goes into `#result`.
 */
import { createPlayground } from "../packages/core/index.ts";

const result = document.getElementById("result") as HTMLOutputElement;
const pg = createPlayground({ language: "echo", base: "/", code: 'echo "headless"' });
const done = await pg.run("run");
result.textContent = (done.outputs["run"]?.items ?? [])
  .map((item) => {
    const data = item.data as string | { text?: string };
    return typeof data === "string" ? data : (data.text ?? "");
  })
  .join("");
