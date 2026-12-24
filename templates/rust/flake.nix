# SPDX-License-Identifier: 0BSD
#
#   nix build           the language package, as `npm run build' writes it to dist/
#   nix build .#cli     the crate as a command-line tool, `lambda check|run <file>'
#   nix flake check     `cargo test', and the conformance kit on the package, with the options of
#                       kit.json
#   nix develop         Rust, wasm-bindgen, Node.js and the `paidia' command
#
# Pinned: the Rust toolchain by its version (rust-overlay), every crate by Cargo.lock's checksum
# (crane), and wasm-bindgen, whose version in nixpkgs has to be Cargo.toml's: build.ts says so if
# it is another.
{
  description = "The λ-calculus as a language package for Paidia, in Rust built to WebAssembly";

  inputs = {
    paidia.url = "github:paidia-dev/paidia";
    nixpkgs.follows = "paidia/nixpkgs";
    rust-overlay = {
      url = "github:oxalica/rust-overlay";
      inputs.nixpkgs.follows = "nixpkgs";
    };
    crane.url = "github:ipetkov/crane";
  };

  outputs =
    {
      nixpkgs,
      paidia,
      rust-overlay,
      crane,
      ...
    }:
    let
      inherit (nixpkgs) lib;
      eachSystem =
        f:
        lib.genAttrs [
          "x86_64-linux"
          "aarch64-linux"
          "aarch64-darwin"
        ] (system: f (outputsFor nixpkgs.legacyPackages.${system}));

      outputsFor =
        pkgs:
        let
          toolchain = (rust-overlay.lib.mkRustBin { } pkgs).stable."1.100.1".minimal.override {
            targets = [ "wasm32-unknown-unknown" ];
          };
          craneLib = (crane.mkLib pkgs).overrideToolchain toolchain;

          crate = lib.fileset.unions [
            ./Cargo.toml
            ./Cargo.lock
            ./source.json
            ./src
          ];
          sources =
            fileset:
            lib.fileset.toSource {
              root = ./.;
              inherit fileset;
            };
          cargoVendorDir = craneLib.vendorCargoDeps { src = sources crate; };
          common = {
            src = sources crate;
            inherit cargoVendorDir;
            strictDeps = true;
            # The binary names no store path (its panic messages name source files).
            CARGO_BUILD_RUSTFLAGS = paidia.lib.rustRemapFlags { inherit toolchain cargoVendorDir; };
          };
          native = common // {
            cargoArtifacts = craneLib.buildDepsOnly common;
          };
          wasm = common // {
            doCheck = false;
            CARGO_BUILD_TARGET = "wasm32-unknown-unknown";
          };

          tools = [
            pkgs.nodejs_24
            pkgs.wasm-bindgen-cli
          ];
          build = craneLib.mkCargoDerivation (
            wasm
            // {
              src = sources (
                lib.fileset.unions [
                  crate
                  ./build.ts
                  ./examples
                  ./glue.js
                  ./lambda-template.tmLanguage.json
                ]
              );
              cargoArtifacts = craneLib.buildDepsOnly wasm;
              nativeBuildInputs = tools;
              allowedReferences = [ ];
              doInstallCargoArtifacts = false;
              buildPhaseCargoCommand = "node build.ts build";
              installPhaseCommand = "cp -r build $out";
            }
          );
          language = paidia.lib.mkLanguage pkgs {
            src = build;
            source = lib.importJSON ./source.json;
          };
        in
        {
          packages = {
            default = language;
            inherit build;
            cli = craneLib.buildPackage (
              native
              // {
                pname = "lambda-cli";
                cargoExtraArgs = "--bin lambda";
                doCheck = false;
              }
            );
          };
          checks = {
            default = paidia.lib.checkLanguage pkgs language (lib.importJSON ./kit.json);
            tests = craneLib.cargoTest native;
          };
          devShells.default = pkgs.mkShell {
            packages = tools ++ [
              toolchain
              paidia.packages.${pkgs.stdenv.hostPlatform.system}.paidia
            ];
          };
        };
    in
    lib.genAttrs [ "packages" "checks" "devShells" ] (kind: eachSystem (outputs: outputs.${kind}));
}
