/**
 * The options of the Vite plugin and of the Astro integration, by their names: one that there is not
 * is a mistake in the site's configuration, and is told before anything is built.
 */

/** Throws a `TypeError` where `options` is no object or has a key that `names` lacks, naming those there are. */
export function onlyOptions<T extends object>(
  call: string,
  options: T,
  names: Readonly<Record<keyof T, true>>,
): void {
  const known = Object.keys(names).join(", ");
  if (typeof options !== "object" || options === null)
    throw new TypeError(`${call}(): expected an object with the options ${known}`);
  for (const name of Object.keys(options))
    if (!Object.hasOwn(names, name))
      throw new TypeError(
        `${call}(): unknown option ${JSON.stringify(name)}: the options are ${known}`,
      );
}
