# The inputs of the partition `full' (flake.nix, docs/plan.md D70, D72):
# everything that only the templates, the development shell and the checks
# need. A flake that uses Paidia as an input reads these only when
# it evaluates one of the partition's outputs (`packages', `checks'), so its
# own lock stays at two nodes, nixpkgs and flake-parts, and these can move
# without touching it. The languages repository's inputs are its own.
#
# A `follows' in this file can only name another input of this file, so
# `nixpkgs' and `flake-parts' are here too. checks.partition-pins keeps this
# nixpkgs and flake-parts at the revisions of the root's. Update with `nix
# flake update --flake ./nix/inputs', and the root with `nix flake update'.
{
  description = "Inputs of the partition `full' of Paidia";

  inputs = {
    # The project-hosted channel tarball, as in the root.
    nixpkgs.url = "https://channels.nixos.org/nixpkgs-unstable/nixexprs.tar.zst";

    flake-parts = {
      url = "github:hercules-ci/flake-parts";
      inputs.nixpkgs-lib.follows = "nixpkgs";
    };

    devshell = {
      url = "github:numtide/devshell";
      inputs.nixpkgs.follows = "nixpkgs";
    };

    treefmt-nix = {
      url = "github:numtide/treefmt-nix";
      inputs.nixpkgs.follows = "nixpkgs";
    };

    # The Rust template's toolchain (templates/rust/flake.nix):
    # rust-overlay gives a pinned stable compiler with the wasm32 target (nixpkgs'
    # rustc has none at a fixed version). crane builds a Cargo workspace in two
    # steps, the locked dependencies and then the crate, so that an edit to the
    # crate does not rebuild its dependencies. Neither has a channel tarball;
    # the lock pins both.
    rust-overlay = {
      url = "github:oxalica/rust-overlay";
      inputs.nixpkgs.follows = "nixpkgs";
    };

    crane.url = "github:ipetkov/crane";
  };

  # Only the inputs are read.
  outputs = _: { };
}
