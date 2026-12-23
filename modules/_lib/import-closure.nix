# The files that `entries' import, themselves included, read from their
# relative imports (`from "./x.ts"', `import("./x.ts")', `import "./x.ts"'):
# a list that cannot rot, since it is the imports. A comment that quotes an
# import counts as one (the closure errs wide). Bare specifiers are not
# followed. A helper: `import ./_lib/import-closure.nix { inherit lib; } entries'
# gives a list of paths, for a fileset.
{ lib }:
entries:
let
  importsOf =
    file:
    let
      found = builtins.filter builtins.isList (
        builtins.split ''(from|import)[[:space:]]*\(?[[:space:]]*"(\.[^"]*)"'' (builtins.readFile file)
      );
      resolved = map (m: dirOf file + "/${builtins.elemAt m 1}") found;
    in
    builtins.filter lib.pathIsRegularFile resolved;
in
map (x: x.key) (
  builtins.genericClosure {
    startSet = map (key: { inherit key; }) entries;
    operator = x: map (key: { inherit key; }) (importsOf x.key);
  }
)
