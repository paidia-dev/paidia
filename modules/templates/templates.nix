# The templates (templates/, docs/plan.md D32, D99, D212), built as a copy of each is: from its own flake,
# with this repository as its input `paidia'. Each is taken alone into the store first, so a path that
# leaves its directory fails the evaluation.
#
#   packages.lambda-template             templates/typescript
#   packages.lambda-template-rust        templates/rust
#   packages.lambda-template-rust-cli    its crate as a command-line tool, `lambda check|run <file>', which
#                                        the native template runs
#   packages.native-template             templates/native
#   checks.lambda-template-conformance, lambda-template-rust-conformance, native-template-conformance
#                                        the checks of their flakes: the conformance kit
#   checks.lambda-template-rust-tests    `cargo test'
#   checks.lambda-template-npm, lambda-template-rust-npm
#                                        the npm commands of its README, run in a copy, with the packed npm
#                                        packages where `npm install' puts them: the same package, file by file
{ inputs, self, ... }:
{
  perSystem =
    {
      config,
      lib,
      pkgs,
      system,
      ...
    }:
    let
      # A template by its directory: `dir', the copy, and the outputs of its flake for this system.
      template =
        name:
        let
          dir = builtins.path {
            path = ../../templates + "/${name}";
            name = "template-${name}";
          };
          flake = import (dir + "/flake.nix");
          outputs = flake.outputs (
            lib.mapAttrs (input: _: if input == "paidia" then self else inputs.${input}) flake.inputs
            // {
              self = outputs;
            }
          );
        in
        {
          inherit dir;
          packages = outputs.packages.${system};
          checks = outputs.checks.${system};
        };
      typescript = template "typescript";
      rust = template "rust";
      native = template "native";

      # A shell script that runs the README's npm commands in a copy of `template' and compares.
      npmCommands = template: ''
        cp -r ${template.dir} project
        chmod -R u+w project
        cd project
        ln -s ${self.lib.mkNodeModules pkgs { npmRoot = template.dir; }}/node_modules node_modules
        export HOME=$TMPDIR
        grep '^npm run' README.md > commands
        cat commands
        bash -euo pipefail commands
        diff -r dist ${template.packages.default}
        [ -e npm/package.json ]
      '';
    in
    {
      packages = {
        lambda-template = typescript.packages.default;
        lambda-template-rust = rust.packages.default;
        lambda-template-rust-cli = rust.packages.cli;
        native-template = native.packages.default;
      };

      checks = {
        lambda-template-conformance = typescript.checks.default;
        lambda-template-npm =
          pkgs.runCommand "check-lambda-template-npm" { nativeBuildInputs = [ config.nodejs ]; }
            ''
              ${npmCommands typescript}
              touch $out
            '';
        lambda-template-rust-conformance = rust.checks.default;
        lambda-template-rust-tests = rust.checks.tests;
        # In the build's environment, which has the crates and the Rust toolchain, without the target it
        # sets for every command: `cargo test' is for this machine.
        lambda-template-rust-npm = rust.packages.build.overrideAttrs {
          name = "check-lambda-template-rust-npm";
          buildPhase = ''
            unset CARGO_BUILD_TARGET
            ${npmCommands rust}
          '';
          installPhase = "touch $out";
        };
        native-template-conformance = native.checks.default;
      };
    };
}
