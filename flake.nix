# Paidia: in-browser code playgrounds as a framework (language
# packages, a sandboxed engine frame, a framework-free core, a
# <paidia-playground> element and wrappers for the frameworks). The ready-made languages are the repository
# paidia-dev/languages (docs/plan.md D72). docs/plan.md has the
# architecture and its decisions.
#
# A flake in the dendritic pattern (flake-parts): every .nix file under
# modules/ is a flake-parts module and implements one concern (a path segment
# starting with `_' is skipped: helpers a module imports by hand).
#
# Two parts (D70). The modules directly in modules/ need only nixpkgs and
# flake-parts: `lib', `flakeModules.default', `nixosModules.default', the
# frame, the element, the npm package. A project that uses this flake to make
# a language, or to build a site, therefore locks those two inputs and nothing
# else. The rest is the partition `full': modules/templates (the λ-calculus in
# TypeScript and Rust, the templates for new languages) and modules/dev (dev
# shell, formatter, checks), with the inputs of nix/inputs/flake.nix and that
# directory's own lock. `packages', `checks', `devShells', `apps' and
# `formatter' come from it.
{
  description = "In-browser code playgrounds: a framework for language packages (a sandboxed frame, a core, a custom element and wrappers for the frameworks)";

  inputs = {
    # The project-hosted channel tarball, not `github:nixos/nixpkgs/...': the
    # same Hydra-tested revision, off GitHub's rate limits, still locked to a
    # revision (the Lockable HTTP Tarball Protocol).
    nixpkgs.url = "https://channels.nixos.org/nixpkgs-unstable/nixexprs.tar.zst";

    flake-parts = {
      url = "github:hercules-ci/flake-parts";
      inputs.nixpkgs-lib.follows = "nixpkgs";
    };
  };

  outputs =
    inputs:
    let
      inherit (inputs.nixpkgs) lib;
      # The modules of a directory: its .nix files at any depth, none below a
      # path segment that starts with `_'.
      modulesIn =
        dir:
        lib.filter (
          path:
          lib.hasSuffix ".nix" path && !lib.hasInfix "/_" (lib.removePrefix (toString dir) (toString path))
        ) (lib.filesystem.listFilesRecursive dir);
      # The files directly in modules/; a directory there belongs to the partition.
      rootModules = lib.mapAttrsToList (name: _: ./modules + "/${name}") (
        lib.filterAttrs (name: type: type == "regular" && lib.hasSuffix ".nix" name) (
          builtins.readDir ./modules
        )
      );
    in
    inputs.flake-parts.lib.mkFlake { inherit inputs; } {
      imports = [ inputs.flake-parts.flakeModules.partitions ] ++ rootModules;

      partitions.full = {
        extraInputsFlake = ./nix/inputs;
        module.imports = modulesIn ./modules/templates ++ modulesIn ./modules/dev;
      };

      partitionedAttrs = lib.genAttrs [
        "packages"
        "checks"
        "devShells"
        "apps"
        "formatter"
      ] (_: "full");
    };
}
