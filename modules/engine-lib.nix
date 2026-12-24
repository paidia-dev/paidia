# What every language's engine has in common (docs/plan.md D70, B11):
#
#   lib.renamePackage pkgs package { id; name ? null; aliases ? [ ]; }
#       The same package under another id: its files, copied (a link would
#       reference the original, D74), and a new manifest.json with the new
#       `id', `name' and `aliases'. The manifest's `languageId' keeps
#       the id the language server knows the language by (the package's own
#       id, unless it already names another), so that the server, the
#       grammar's scope and every tool see the same language under any name.
#   lib.mkEngine defaultId build pkgs args
#       An engine's frame, for the languages whose package needs no
#       identity of its own: `build pkgs args' makes the package from the
#       arguments it knows, and `id', `name' and `aliases' in `args' rename
#       it (renamePackage). An argument `build' does not take is an error.
#
# Every `engines.<id> pkgs { id ? ; name ? ; aliases ? ; libraries ? ; sources ? ; … }'
# of the languages repository takes the identity arguments; `libraries' (a
# package set's packages, the ones the language's tools link) and `sources'
# (the site's own code, by name) where the language has them.
{ lib, ... }:
let
  renamePackage =
    pkgs: package:
    {
      id,
      name ? null,
      aliases ? [ ],
    }:
    pkgs.runCommand "playground-${id}"
      {
        nativeBuildInputs = [ pkgs.jq ];
        allowedReferences = [ ];
        # What a site's native check reads (`passthru.native').
        passthru = lib.optionalAttrs (package ? native) { inherit (package) native; };
        env = {
          inherit id;
          newName = if name == null then "" else name;
          aliasesJson = builtins.toJSON aliases;
        };
      }
      ''
        cp -r --no-preserve=mode ${package}/. $out
        rm $out/manifest.json
        jq --arg id "$id" --arg name "$newName" --argjson aliases "$aliasesJson" '
          .languageId = (.languageId // .id)
          | .id = $id
          | .aliases = $aliases
          | if $name != "" then .name = $name else . end
        ' ${package}/manifest.json > $out/manifest.json
      '';

  identityArguments = [
    "id"
    "name"
    "aliases"
  ];

  mkEngine =
    defaultId: build: pkgs: args:
    let
      identity = lib.getAttrs (lib.filter (n: args ? ${n}) identityArguments) args;
      package = build pkgs (removeAttrs args identityArguments);
    in
    if identity == { } then package else renamePackage pkgs package ({ id = defaultId; } // identity);
in
{
  config.flake.lib = { inherit renamePackage mkEngine; };
}
