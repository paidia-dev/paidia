// Type check only (`tsc`): the bare elements are known to Solid's JSX, with their attributes.
import "../solid/generated/elements.d.ts";

export const accepted = (
  <>
    <paidia-playground language="python" readonly storage-key="k" />
    <paidia-output for="p" output="run" controls />
    <paidia-output language="python" />
  </>
);

// @ts-expect-error: `language` is text
export const wrong = <paidia-playground language={1} />;
// @ts-expect-error: not an element of this package
export const unknown = <paidia-nothing />;
