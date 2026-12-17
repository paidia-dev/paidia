// The mistake of a page with two copies of Paidia (docs/plan.md D135): a script tag for the built
// `define.js`, and this bundle, which brings its own. The button asks this copy to start.
import { configure, createPlayground } from "@paidia/core";
import "@paidia/core/element/define";

/** The error's code and text, or "started". */
const outcome = (error: unknown) =>
  error instanceof Error ? `${(error as { code?: string }).code}: ${error.message}` : "started";

document.getElementById("second")?.addEventListener("click", async () => {
  let configured: unknown;
  try {
    configure({ sandbox: { consent: "site" } });
  } catch (error) {
    configured = error;
  }
  const ran: unknown = await createPlayground({ language: "echo", code: 'echo "second"' })
    .run("run")
    .catch((error: unknown) => error);
  for (const [id, error] of [
    ["configured", configured],
    ["ran", ran],
  ] as const) {
    const line = document.getElementById(id);
    if (line) line.textContent = outcome(error);
  }
});
