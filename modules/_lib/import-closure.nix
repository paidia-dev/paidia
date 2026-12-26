# The files that `entries' load when Node.js runs them, themselves included, read from their
# relative imports: a list that cannot rot, since it is the imports. A helper:
# `import ./_lib/import-closure.nix { inherit lib; } entries' gives a list of paths, for a fileset.
#
# It follows `from "./x.ts"', `import("./x.ts")' and `import "./x.ts"', and `beside("x")', the module
# of a thread (packages/conformance/node-platform.ts). It leaves out `import type' and `export type',
# which Node.js erases. A comment that quotes an import counts as one (the closure errs wide). Bare
# specifiers are not followed, nor what a program opens by a URL: name such a file as an entry, or
# beside the closure.
#
# `without': files that are neither taken nor followed, such as the commands of a program that a
# derivation does not run. A new import is taken until somebody names it there.
{
  lib,
  without ? [ ],
}:
entries:
let
  # The text around each match of `pattern', and its groups (`builtins.split').
  textOf =
    pattern: text: lib.concatStrings (builtins.filter lib.isString (builtins.split pattern text));
  groupsOf = pattern: text: builtins.filter builtins.isList (builtins.split pattern text);
  typesOnly = ''(import|export)[[:space:]]+type[[:space:]]+([{][^}]*[}]|[*A-Za-z][^"';{}=()]*)[[:space:]]+from[[:space:]]*"[^"]*"'';
  importsOf =
    file:
    let
      text = textOf typesOnly (builtins.readFile file);
      imported = map (m: builtins.elemAt m 1) (
        groupsOf ''(from|import)[[:space:]]*\(?[[:space:]]*"(\.[^"]*)"'' text
      );
      threads = map (m: "./${builtins.head m}.ts") (groupsOf ''beside\("([a-z-]+)"\)'' text);
    in
    builtins.filter (path: lib.pathIsRegularFile path && !builtins.elem path without) (
      map (path: dirOf file + "/${path}") (imported ++ threads)
    );
in
map (x: x.key) (
  builtins.genericClosure {
    startSet = map (key: { inherit key; }) entries;
    operator = x: map (key: { inherit key; }) (importsOf x.key);
  }
)
