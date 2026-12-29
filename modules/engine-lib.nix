# What every language's engine has in common (docs/plan.md D70, B11):
#
#   lib.renamePackage pkgs package { id; name ? null; aliases ? [ ]; }
#       The same package under another id: its files, copied (a link would
#       reference the original, D74), and a new manifest.json with the new
#       `id', `name' and `aliases'. The manifest's `languageId' keeps
#       the id the language server knows the language by (the package's own
#       id, unless it already names another), so that the server, the
#       grammar's scope and every tool see the same language under any name.
#   lib.compactPackage pkgs package
#       The same package with its worker files stored compressed, whatever their extension
#       (docs/plan.md D257): the form that a site built with `compact' has of it, so the one a
#       remote's engines for that site are made of (`lib.mkRemoteEngines'). `mkPlaygrounds' and
#       the flake module make it themselves. A derivation for each package, so that a change to one
#       compresses no other again. A package that has this form is given back; a built
#       directory, as from npm, stays as it is, and `paidia site' stores its files anew.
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
  nodejsOf = import ./_lib/nodejs.nix;

  # What compresses, and what it imports: a change elsewhere in the framework compresses nothing again.
  compactor = lib.fileset.toSource {
    root = ../.;
    fileset = lib.fileset.unions (
      import ./_lib/import-closure.nix { inherit lib; } [ ../packages/build/compact.ts ]
    );
  };

  compactPackage =
    pkgs: package:
    if package.compact or false then
      package
    else
      pkgs.runCommand "${package.name or "playground"}-compact"
        {
          nativeBuildInputs = [ (nodejsOf pkgs).nodejs ];
          passthru = {
            compact = true;
          }
          // lib.optionalAttrs (package ? native) { inherit (package) native; };
        }
        ''
          if [ -e ${package}/manifest.json ]; then
            node ${compactor}/packages/build/compact.ts ${package} $out
          else
            ln -s ${package} $out
          fi
        '';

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
  config.flake.lib = { inherit compactPackage renamePackage mkEngine; };
}
