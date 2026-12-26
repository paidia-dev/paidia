# SPDX-License-Identifier: 0BSD
#
#   nix build          the language package: no browser variant, one worker that declares `remote'.
#                      What the remote runs (the commands, the tool's closure) is beside it, in
#                      `passthru.native', and never in it
#   nix build .#engines   what a remote is given to run it (`paidia serve --engines', docs/remote.md)
#   nix flake check    the conformance kit on it, every worker through a remote on loopback
#
# To wrap a tool of your own, replace `tool' and the arguments of the two steps.
{
  description = "The λ-calculus as a language package for Paidia, run by a command-line tool on a remote";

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
          # `lambda check|run <file>', the Rust template's command-line tool. It prints its errors as
          # `file:line:col: error: message', as a compiler does.
          tool = paidia.packages.${pkgs.stdenv.hostPlatform.system}.lambda-template-rust-cli;
        in
        paidia.lib.mkLanguage pkgs {
          src = lib.fileset.toSource {
            root = ./.;
            fileset = lib.fileset.unions [
              ./examples
              ./native-template.tmLanguage.json
            ];
          };
          source = lib.importJSON ./source.json;
          remote.exec = {
            # The reader's code is saved as main.lam in the jail's working directory.
            exec = {
              file = "main.lam";
              steps = [
                {
                  name = "build";
                  # The checker: its `main.lam:3:4: error: …` lines become diagnostics on the code.
                  argv = [
                    "${tool}/bin/lambda"
                    "check"
                    "{file}"
                  ];
                  # It counts a column in UTF-16 units; most compilers count bytes (`diagnostics = true').
                  diagnostics.unit = "utf-16";
                }
                {
                  name = "run";
                  argv = [
                    "${tool}/bin/lambda"
                    "run"
                    "{file}"
                  ];
                }
              ];
            };
            # What the jail may read, besides Node.js and the framework's worker files.
            closure = [ tool ];
            limits = {
              memoryMiB = 256;
              cpuSeconds = 20;
            };
          };
        };
    in
    {
      packages = eachSystem (pkgs: {
        default = language pkgs;
        engines = paidia.lib.mkRemoteEngines pkgs [ (language pkgs) ];
      });
      checks = eachSystem (pkgs: {
        default = paidia.lib.checkLanguageRemote pkgs (language pkgs) { };
      });
    };
}
