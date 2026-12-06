// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The pane's way to the kernel's gate for a site's item views (docs/plan.md D124), set by
 * `defineItemView` when a site registers one: a page that registers none never loads the gate,
 * and the pane carries only this object.
 */
import type { siteItemView } from "../kernel/index.ts";

export const siteGate: { check?: typeof siteItemView } = {};
