# SPDX-License-Identifier: 0BSD
#
#   nix build          the language package, as `npm run build' writes it to dist/
#   nix flake check    the conformance kit on it, with the options of kit.json
#   nix develop        Node.js and the `paidia' command
{
  description = "The λ-calculus as a language package for Paidia, in TypeScript";

  inputs = {
    paidia.url = "github:paidia-dev/paidia";
    nixpkgs.follows = "paidia/nixpkgs";
  };

  outputs =
    { nixpkgs, paidia, ... }:
    let
      inherit (nixpkgs) lib;
      eachSystem =
        f:
        lib.genAttrs [
          "x86_64-linux"
          "aarch64-linux"
          "aarch64-darwin"
        ] (system: f nixpkgs.legacyPackages.${system});

      language =
        pkgs:
        let
          # package-lock.json's packages. Without the framework's core, which only the `paidia'
          # command is taken from: a new version of it then leaves the workers as they are.
          nodeModules = paidia.lib.mkNodeModules pkgs {
            npmRoot = lib.fileset.toSource {
              root = ./.;
              fileset = lib.fileset.unions [
                ./package.json
                ./package-lock.json
              ];
            };
            core = false;
          };
          build =
            pkgs.runCommand "lambda-template-build"
              {
                src = lib.fileset.toSource {
                  root = ./.;
                  fileset = lib.fileset.unions [
                    ./build.ts
                    ./examples
                    ./lambda-template.tmLanguage.json
                    ./package.json
                    ./source.json
                    ./src
                    ./tsconfig.json
                  ];
                };
                nativeBuildInputs = [ pkgs.nodejs_24 ];
                # The package is static files: none may name a store path.
                allowedReferences = [ ];
              }
              ''
                cp -r $src/. .
                ln -s ${nodeModules}/node_modules node_modules
                node node_modules/typescript/bin/tsc
                node build.ts $out
              '';
        in
        paidia.lib.mkLanguage pkgs {
          src = build;
          source = lib.importJSON ./source.json;
        };
    in
    {
      packages = eachSystem (pkgs: {
        default = language pkgs;
      });
      checks = eachSystem (pkgs: {
        default = paidia.lib.checkLanguage pkgs (language pkgs) (lib.importJSON ./kit.json);
      });
      devShells = eachSystem (pkgs: {
        default = pkgs.mkShellNoCC {
          packages = [
            pkgs.nodejs_24
            paidia.packages.${pkgs.stdenv.hostPlatform.system}.paidia
          ];
        };
      });
    };
}
