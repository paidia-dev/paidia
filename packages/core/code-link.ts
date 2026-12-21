/**
 * The link of a diagnostic's code to the page that describes it (docs/plan.md D169), in the editor
 * and in an output, made by the kernel's HTML sink under the rule for a server's links (D115): the
 * host is shown after the words, and a URL with a long query or fragment leaves the words alone. So
 * does a page whose `sandbox.markup` is `"text"` (D122). A chunk only such a diagnostic loads.
 */
import { htmlSink } from "../kernel/index.ts";
import { is, object, string } from "../protocol/schema.ts";

const codeDescription = object({ href: string() });

/**
 * A code that may be a link: short, on one line, with no control or invisible character. Any other
 * could push the host that follows it out of sight.
 */
const LINKABLE = /^[^\p{Cc}\p{Cf}\p{Zl}\p{Zp}]{1,64}$/u;

/**
 * Makes the words in `element` the link that `description` names, if it is LSP's `CodeDescription`.
 * `foreign`: whether the diagnostic may come from foreign code or a foreign package now; it is asked
 * again when the link's code has loaded, and the words stay words if it says so once.
 */
export async function linkCode(
  element: HTMLElement,
  description: unknown,
  foreign: () => boolean,
): Promise<void> {
  const words = element.textContent ?? "";
  if (foreign() || !is(codeDescription, description) || !LINKABLE.test(words)) return;
  const { linkTo } = await htmlSink();
  if (foreign()) return;
  element.replaceChildren(linkTo(words, description.href));
  // The default look's colour of a link, which the editor's sheet and the outputs' both have.
  element.querySelector("a")?.classList.add("pg-t-link");
}
