// SPDX-License-Identifier: MIT OR Apache-2.0
/** @jsxImportSource react */
// Type check only (`tsc`): the bare elements are known to React's JSX, with their attributes. A flag
// with words (`inputs`) stands alone or with its words, on the element and on its wrapper.
import { Playground } from "./generated/components.ts";
import "./generated/jsx.ts";

export const accepted = (
  <>
    <paidia-playground language="python" readonly storage-key="k" inputs />
    <Playground language="python" inputs />
    <Playground language="python" inputs="stdin argv" />
    <paidia-output for="p" output="run" controls />
    <paidia-output language="python" />
  </>
);

// @ts-expect-error: `language` is text
export const wrong = <paidia-playground language={1} />;
// @ts-expect-error: `argv` is text, and no flag
export const alone = <Playground language="python" argv />;
// @ts-expect-error: not an element of this package
export const unknown = <paidia-nothing />;
