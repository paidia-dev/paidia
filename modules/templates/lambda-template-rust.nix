# The λ-calculus in Rust, the Rust template (templates/rust, docs/plan.md §6
# step 5): the same language and outputs as the TypeScript template, as a
# Rust crate built to WebAssembly. A language in Rust starts from a copy of
# templates/rust and of this file.
#
#   packages.lambda-template-rust        the package, built by lib.mkLanguage
#   packages.lambda-template-rust-wasm   lambda.wasm, the crate built by crane for
#                                        wasm32-unknown-unknown, with crates.txt (every
#                                        linked crate and its licence) and
#                                        crates.NOTICE.txt (their licence texts)
#   packages.lambda-template-rust-worker server.js (wasm-bindgen's glue, then glue.js)
#                                        and lambda_bg.wasm
#   packages.lambda-template-rust-cli    `bin/lambda`, the same crate as a native command-line tool
#                                        (src/bin/lambda.rs: `lambda check|run <file>`), the tool of
#                                        the native template (modules/templates/native-template.nix)
#   checks.lambda-template-rust-tests    `cargo test`, natively
#   checks.lambda-template-rust-conformance
#                                        the conformance kit on the package
#
# Pinned: rust-overlay's stable toolchain, every crate by its Cargo.lock
# checksum, and wasm-bindgen at nixpkgs' wasm-bindgen-cli version (the build
# fails if they differ). The binary names no store path: rustc's source paths
# are remapped (lib.rustRemapFlags, D74), and each output allows no reference.
{
  config,
  inputs,
  lib,
  ...
}:
let
  inherit (config.flake.lib) mkLanguage checkLanguage rustRemapFlags;
  dir = ../../templates/rust;
in
{
  perSystem =
    { config, pkgs, ... }:
    let
      rustBin = inputs.rust-overlay.lib.mkRustBin { } pkgs;
      toolchain = rustBin.stable."1.100.1".minimal.override {
        targets = [ "wasm32-unknown-unknown" ];
      };
      craneLib = (inputs.crane.mkLib pkgs).overrideToolchain toolchain;

      src = lib.fileset.toSource {
        root = dir;
        fileset = lib.fileset.unions [
          (dir + "/Cargo.toml")
          (dir + "/Cargo.lock")
          (dir + "/source.json")
          (dir + "/src")
        ];
      };
      cargoVendorDir = craneLib.vendorCargoDeps { inherit src; };
      common = {
        inherit src cargoVendorDir;
        strictDeps = true;
        # No store path in the binary's panic locations (lib.rustRemapFlags, D74).
        CARGO_BUILD_RUSTFLAGS = rustRemapFlags { inherit toolchain cargoVendorDir; };
      };
      wasmArgs = common // {
        doCheck = false;
        CARGO_BUILD_TARGET = "wasm32-unknown-unknown";
      };

      bindgen =
        let
          lock = builtins.fromTOML (builtins.readFile (dir + "/Cargo.lock"));
        in
        (lib.findFirst (p: p.name == "wasm-bindgen") null lock.package).version;

      wasm = craneLib.mkCargoDerivation (
        wasmArgs
        // {
          allowedReferences = [ ];
          cargoArtifacts = craneLib.buildDepsOnly wasmArgs;
          nativeBuildInputs = [ pkgs.jq ];
          buildPhaseCargoCommand = "cargoWithProfile build --lib";
          doInstallCargoArtifacts = false;
          installPhaseCommand = ''
            mkdir $out
            cp target/wasm32-unknown-unknown/release/lambda.wasm $out/
            cargo metadata --format-version 1 --locked --offline \
              --filter-platform wasm32-unknown-unknown |
              jq -r '. as $m | ($m.resolve.nodes | map(.id)) as $ids
                | $m.packages | map(select(.id as $i | $ids | index($i)))
                | sort_by(.name, .version) | .[]
                | "\(.name) \(.version) \(.license // "unknown")"' > $out/crates.txt
            # Their licence and copyright texts (_crates/notices.sh).
            cargo metadata --format-version 1 --locked --offline \
              --filter-platform wasm32-unknown-unknown > metadata.json
            bash ${./_crates/notices.sh} metadata.json \
              ${pkgs.spdx-license-list-data.text}/text > $out/crates.NOTICE.txt
          '';
        }
      );

      # The crate's command-line tool, for the host: a checker and a runner, with
      # the shape of any compiler's messages (the native template runs it, D99).
      cli = craneLib.buildPackage (
        common
        // {
          pname = "lambda-cli";
          cargoArtifacts = craneLib.buildDepsOnly common;
          cargoExtraArgs = "--bin lambda";
          doCheck = false;
        }
      );

      worker =
        pkgs.runCommand "lambda-template-rust-worker"
          {
            nativeBuildInputs = [ pkgs.wasm-bindgen-cli ];
            allowedReferences = [ ];
          }
          ''
            [ "$(wasm-bindgen --version)" = "wasm-bindgen ${bindgen}" ] || {
              echo "wasm-bindgen-cli is $(wasm-bindgen --version), Cargo.lock has ${bindgen}" >&2
              exit 1
            }
            mkdir work $out
            wasm-bindgen --target no-modules --no-typescript --out-dir work ${wasm}/lambda.wasm
            cat work/lambda.js ${dir + "/glue.js"} > $out/server.js
            cp work/lambda_bg.wasm $out/
          '';

      lambda-template-rust = mkLanguage pkgs {
        id = "lambda-template-rust";
        src = pkgs.runCommand "lambda-template-rust-files" { allowedReferences = [ ]; } ''
          mkdir -p $out
          cp ${worker}/server.js ${worker}/lambda_bg.wasm $out/
          cp ${wasm}/crates.txt $out/lambda.crates.txt
          cp ${wasm}/crates.NOTICE.txt $out/lambda.THIRD-PARTY-NOTICES.txt
          cp ${dir + "/lambda-template.tmLanguage.json"} $out/lambda-template.tmLanguage.json
          cp -r ${dir + "/examples"} $out/examples
        '';
        source = lib.importJSON (dir + "/source.json");
        nodeModules = config.packages.node-modules;
      };
    in
    {
      packages = {
        inherit lambda-template-rust;
        lambda-template-rust-wasm = wasm;
        lambda-template-rust-worker = worker;
        lambda-template-rust-cli = cli;
      };
      checks = {
        lambda-template-rust-tests = craneLib.cargoTest (
          common
          // {
            cargoArtifacts = craneLib.buildDepsOnly common;
          }
        );
        lambda-template-rust-conformance = checkLanguage pkgs lambda-template-rust {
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
    };
}
