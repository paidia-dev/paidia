// The page's own classic script, beside it: the names of the pack are the modules' that the page imports. The
// hostile package tries to run it under this name.
globalThis.fromScript = Promise.all(
  ["@paidia/core/element", "@paidia/core/element/define"].map((name) => import(name)),
).then(([element, define]) => element.configure === define.configure);
