# The λ-calculus, the TypeScript template (templates/typescript): a small
# language of its own, on packages/worker's serve(), with every kind of
# output a package can give (docs/plan.md §6, step 5).
#
#   packages.lambda-template             the package, built by lib.mkLanguage
#   checks.lambda-template-conformance   the conformance kit on it
{ config, lib, ... }:
let
  inherit (config.flake.lib) mkLanguage checkLanguage;
in
{
  perSystem =
    {
      config,
      pkgs,
      ...
    }:
    let
      dir = ../../templates/typescript;
      workers = config.npmTask {
        name = "lambda-template-workers";
        sources = lib.fileset.unions [
          config.fileSets.npm
          ../../packages/protocol
          ../../packages/worker
          (lib.fileset.difference dir (lib.fileset.fileFilter (f: lib.hasSuffix ".test.ts" f.name) dir))
        ];
        script = "node templates/typescript/build.ts dist";
        installPhase = "cp -r dist $out";
      };
      lambda-template = mkLanguage pkgs {
        id = "lambda-template";
        src = workers;
        source = lib.importJSON (dir + "/source.json");
        nodeModules = config.packages.node-modules;
      };
    in
    {
      packages.lambda-template = lambda-template;
      checks.lambda-template-conformance = checkLanguage pkgs lambda-template {
        invalid.text = "\\x x";
        diagnostic.text = "\\x x";
        hover = {
          text = "(\\x. x) y";
          line = 0;
          character = 8;
          contains = "y";
        };
        completion = {
          text = "id = \\x. x;\nid";
          line = 1;
          character = 0;
          label = "id";
        };
      };
    };
}
