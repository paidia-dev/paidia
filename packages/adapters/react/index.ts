// SPDX-License-Identifier: MIT OR Apache-2.0
"use client";
/**
 * `paidia/react` (docs/plan.md D87): the four elements as React
 * components (`Playground`, `PlaygroundOutput`, `PlaygroundItems`, `PlaygroundControl`), typed props
 * and events, the hooks, and the JSX types of the bare elements. The components
 * are printed from the elements' API (`packages/adapters/gen`).
 *
 *   <Playground language="python" code={code} onCodeChange={setCode} />
 *
 * React 18 and 19; the file is a client module, so a server component imports
 * it and passes `<StaticCode>` (`paidia/react/server`) as children.
 */
import "./generated/jsx.ts";

export * from "./generated/components.ts";
export { useElementPlayground, usePlaygroundState } from "./hooks.ts";
