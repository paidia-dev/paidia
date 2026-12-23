// SPDX-License-Identifier: MIT OR Apache-2.0
/** @jsxImportSource preact */
// Type check only (`tsc`): the bare elements are known to Preact's JSX, with their attributes.
import "./generated/jsx.ts";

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
