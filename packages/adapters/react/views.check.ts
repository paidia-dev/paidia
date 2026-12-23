// SPDX-License-Identifier: MIT OR Apache-2.0
// Type check only (`tsc`): a view's props are what the framework calls it with (D124, D127), so a
// component reads `ctx.translator()` and `control.state(t)` with no type of its own.
import type { ControlViewProps, ItemViewProps } from "./views.ts";

export const item = ({ ctx }: ItemViewProps<{ points: number[] }>) => ctx.translator().lang;
export const control = ({ control, context }: ControlViewProps) =>
  control.state(context.translator()).label;
