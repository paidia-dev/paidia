// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * What the Preact wrapper of an element runs (docs/plan.md D219): the component that this package and
 * the React one share (`packages/adapters/shared/use-host.ts`), over this framework's functions.
 */
import { createElement, type VNode } from "preact";
import { useCallback, useLayoutEffect, useRef, useState } from "preact/hooks";
import type { Props } from "./generated/host.ts";
import { type Kit, type Spec, useElement } from "./generated/use-host.ts";
import { Outlet } from "./portals.ts";

export type { Spec } from "./generated/use-host.ts";

const kit = {
  createElement,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  Outlet,
  className: "class",
} as Kit<VNode>;

/** Renders the element of `spec` with the component's props; `ref` is the page's, for the element. */
export const useHost = (spec: Spec, props: object, ref: unknown): VNode =>
  useElement(kit, spec, props as Props, ref);
