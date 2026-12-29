/**
 * What a page that has a pack says of it (docs/plan.md D251), for the command that writes the pack into the page
 * (./pack.ts) and the one that checks it (./verify-pack.ts).
 */
import { posix } from "node:path";
import { PACK_SCRIPT } from "./built-files.ts";
import { type ElementNode, elementsIn } from "./html.ts";
import type { EXPORTS } from "./npm-exports.ts";

/** How a pack's script begins, in a folder and in a page. */
export const PACK_MARK = "/*! A pack of Paidia ";

/** The names of the framework's npm package that a page with a pack imports, each with its file of `cdn/mapped/`. */
export const ENTRIES = {
  "./element": "index.js",
  "./element/define": "define.js",
  "./highlight": "highlight-build.js",
  "./items": "items.js",
  "./controls": "controls.js",
} as const satisfies Partial<Record<keyof typeof EXPORTS, string>>;

/** The elements of a page that `parse` read, in its order, without what a `<template>` keeps: nothing of that loads. */
export function loadingIn(page: ElementNode): ElementNode[] {
  const elements = [...elementsIn(page)];
  const templates = elements.filter(({ tag }) => tag === "template");
  return elements.filter(
    ({ outer }) => !templates.some(({ from, to }) => outer.from >= from && outer.to <= to),
  );
}

/** The attributes by which an element names the files that it loads. */
const LOADS: Readonly<Record<string, readonly string[]>> = {
  script: ["src"],
  link: ["href", "imagesrcset"],
  img: ["src", "srcset"],
  source: ["src", "srcset"],
  image: ["href", "xlink:href"],
  input: ["src"],
  iframe: ["src"],
  embed: ["src"],
  object: ["data"],
  audio: ["src"],
  video: ["src", "poster"],
  track: ["src"],
};

/** The kinds of link that a browser loads a file for; not `canonical`, say. */
const LOADED_LINK = /(?:^|\s)(?:stylesheet|icon|preload|modulepreload|manifest)(?:\s|$)/i;

/** An address in a list of pictures (`srcset`), before its size or density. */
const IN_SET = /(\S*[^\s,])(?:\s[^,]*)?(?:,|$)/g;

/** An address in CSS. */
const IN_CSS = /(?:\burl\(\s*|@import\s+)(?:"([^"]*)"|'([^']*)'|([^"'\s)][^\s)]*))/gi;

/** What a module imports, where a statement stands, or by `import()`. */
const IMPORTS =
  /(?:(?:^|[;}\n])\s*(?:import\s*(?:[\w$*{},\s]+?\bfrom\s*)?|export\s*[\w$*{},\s]+?\bfrom\s*)|\bimport\s*\(\s*)["']([^"']+)["']/g;

/** Whether an address leads to another file: not to a place of the page, nor to what the address holds itself. */
const isFile = (address: string): boolean =>
  !/^(?:$|#|(?:data|blob|about|javascript):)/i.test(address);

const textOf = ({ children }: ElementNode): string =>
  children.map((child) => ("text" in child ? child.text : "")).join("");

export const typeOf = ({ attributes }: ElementNode): string | undefined =>
  attributes.get("type")?.text.trim().toLowerCase();

/** What a module that the page holds imports, by name or by address, as it is written there. */
export const importsOf = (element: ElementNode): string[] =>
  element.tag === "script" && typeOf(element) === "module"
    ? [...textOf(element).matchAll(IMPORTS)].map(([, name = ""]) => name)
    : [];

/** Whether a module's import is an address and no name, which an import map would have to know. */
export const isAddress = (name: string): boolean => /^(?:\.{0,2}\/|[a-z][a-z\d+.-]*:)/i.test(name);

/** The address of the file that a script or a link loads, as the page writes it; none for one that holds it itself. */
export function loadedBy({ tag, attributes }: ElementNode): string | undefined {
  if (tag === "link" && !LOADED_LINK.test(attributes.get("rel")?.text ?? "")) return undefined;
  const address = attributes.get(tag === "link" ? "href" : "src")?.text.trim();
  return address !== undefined && isFile(address) ? address : undefined;
}

/** The addresses of all files that an element loads: by its attributes, its CSS and its module's imports. */
export function filesOf(element: ElementNode): string[] {
  const { tag, attributes } = element;
  if (tag === "link" && loadedBy(element) === undefined && !attributes.has("imagesrcset"))
    return [];
  const named = (Object.hasOwn(LOADS, tag) ? (LOADS[tag] ?? []) : []).flatMap((name) => {
    const text = attributes.get(name)?.text.trim() ?? "";
    return name.endsWith("srcset") ? [...text.matchAll(IN_SET)].map(([, one = ""]) => one) : [text];
  });
  const css = [attributes.get("style")?.text ?? "", tag === "style" ? textOf(element) : ""];
  const styled = css.flatMap((text) =>
    [...text.matchAll(IN_CSS)].map(([, a, b, c]) => a ?? b ?? c ?? ""),
  );
  return [...named, ...styled, ...importsOf(element).filter(isAddress)].filter(isFile);
}

/** The path that an address names from the page on, without its query and its fragment, as the name of a file. */
export function pathOf(address: string): string {
  const path = address.replace(/[?#].*$/, "");
  try {
    return posix.normalize(decodeURIComponent(path));
  } catch {
    return posix.normalize(path);
  }
}

/** The script of a pack's folder among a page's elements, with the address of the folder: `../paidia/`. */
export const folderScripts = (
  elements: readonly ElementNode[],
): { script: ElementNode; folder: string }[] =>
  elements.flatMap((script) => {
    const path = script.tag === "script" ? pathOf(loadedBy(script) ?? "") : "";
    const folder = path.slice(0, -PACK_SCRIPT.length);
    return path === folder + PACK_SCRIPT && /(?:^|\/)$/.test(folder) ? [{ script, folder }] : [];
  });
