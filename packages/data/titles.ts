// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The titles of what a package declares, in the language of a page (docs/plan.md D205): its own name
 * and description, its outputs' titles with their options, values, parameters and parts, its groups' and its
 * examples' names. A page (`packages/kernel/titles-read.ts`), `renderStatic` and `paidia pages` all
 * take them from here, so one thing has one title everywhere.
 *
 * A title is looked up as a message is (D204, `cataloguesFor`): in the site's own titles along the
 * page's language, then in the package's files, then it is the manifest's.
 */
import { member } from "../protocol/freeze.ts";
import type { L10nFile } from "../protocol/l10n.ts";
import type { Manifest } from "../protocol/manifest.ts";
import { cataloguesFor, localeKey } from "./locale-chain.ts";

/** What of a manifest has a title. */
export type Declarations = Partial<Pick<Manifest, "name" | "description" | "groups" | "examples">> &
  Pick<Manifest, "outputs">;

/** Titles by language tag, in the shape of a package's `l10n` files. */
export type Titles = Readonly<Record<string, L10nFile>>;

/**
 * The files of `layers` that speak `tag`, in the order a title is looked up in them; in a layer the
 * first of a tag wins.
 */
export function filesFor(
  layers: readonly Iterable<readonly [tag: string, file: L10nFile]>[],
  tag: string,
): L10nFile[] {
  const byTag = layers.map((layer) => {
    const files = new Map<string, { $lang: string; files: L10nFile[] }>();
    for (const [$lang, file] of layer) {
      const key = localeKey($lang);
      const there = files.get(key);
      if (there) there.files.push(file);
      else files.set(key, { $lang, files: [file] });
    }
    return files;
  });
  return cataloguesFor(byTag, tag).flatMap(({ files }) => files);
}

/**
 * `declared` with the titles of `files`, the first that has one; an empty one is none. `clean` is
 * what every title goes through, the manifest's own too. Ids, and all else, stay.
 */
export function titledBy<T extends Declarations>(
  declared: T,
  files: readonly L10nFile[],
  clean: (text: string) => string = (text) => text,
): T {
  const say = <V>(own: V, ...path: string[]): V | string => {
    const said = files.map((file) => member(file, ...path)).find((text) => text);
    const text = said ?? own;
    // A part of a later version of the protocol may hold anything (D174).
    return typeof text === "string" ? clean(text) : own;
  };
  /** Each of `list` with its title under `path` and its id. */
  const each = <I extends { readonly id: string; readonly title: string }>(
    list: readonly I[],
    ...path: string[]
  ) => list.map((one) => ({ ...one, title: say(one.title, ...path, one.id) }));
  const { name, description, groups, examples } = declared;
  return {
    ...declared,
    ...(name === undefined ? {} : { name: say(name, "name") }),
    ...(description === undefined ? {} : { description: say(description, "description") }),
    outputs: declared.outputs.map((output) => {
      const { id, options, params, parts } = output;
      return {
        ...output,
        title: say(output.title, "outputs", id, "title"),
        ...(options && {
          options: options.map((option) => {
            const path = ["outputs", id, "options", option.id];
            return {
              ...option,
              title: say(option.title, ...path, "title"),
              values: each(option.values, ...path, "values"),
            };
          }),
        }),
        ...(params && { params: each(params, "outputs", id, "params") }),
        ...(parts && { parts: each(parts, "outputs", id, "parts") }),
      };
    }),
    ...(groups && { groups: each(groups, "groups") }),
    ...(examples && {
      examples: examples.map((one) => ({ ...one, name: say(one.name, "examples", one.name) })),
    }),
  };
}

/**
 * What a manifest declares, with its titles in the language `lang`: for a server or a build that
 * hands `renderStatic` a package's outputs. A layer of `layers` lies over the ones after it: the
 * site's own titles first, then the package's `l10n` files, each by language tag. Where none has a
 * title, it is the manifest's.
 */
export const titledIn = <T extends Declarations>(
  declared: T,
  lang: string,
  layers: readonly Titles[],
): T => titledBy(declared, filesFor(layers.map(Object.entries<L10nFile>), lang));

/** What `file` names that `declared` does not have, so that no translation points at nothing. */
export function strayTitles(declared: Declarations, file: L10nFile): string[] {
  const keys = (held: object | undefined) => Object.keys(held ?? {});
  const others = (held: object | undefined, ids: readonly { readonly id: string }[] = []) =>
    keys(held).filter((id) => !ids.some((one) => one.id === id));
  const { outputs, groups = [], examples = [] } = declared;
  return [
    ...Object.entries(file.outputs ?? {}).flatMap(([id, titles]) => {
      const output = outputs.find((one) => one.id === id);
      if (!output) return [`output ${id} is not declared`];
      return [
        ...others(titles.options, output.options).map((one) => `output ${id} has no option ${one}`),
        ...(output.options ?? []).flatMap((option) =>
          others(titles.options?.[option.id]?.values, option.values).map(
            (value) => `option ${option.id} of ${id} has no value ${value}`,
          ),
        ),
        ...others(titles.params, output.params).map(
          (param) => `output ${id} has no parameter ${param}`,
        ),
        ...others(titles.parts, output.parts).map((part) => `output ${id} has no part ${part}`),
      ];
    }),
    ...others(file.groups, groups).map((id) => `group ${id} is not declared`),
    ...keys(file.examples)
      .filter((name) => !examples.some((one) => one.name === name))
      .map((name) => `example ${JSON.stringify(name)} is not declared`),
  ];
}
