# What a project that uses this flake needs (docs/plan.md D70; a root module):
#
#   lib.mkLanguageModule { id; package; }
#       The flake-parts module a language project exports (its
#       `flakeModules.default'): a site that imports it, and this flake's
#       module, gets the language as `paidia.languages.<id>'. `package' is
#       a package, `pkgs: package', or `{ <system> = package; }'.
#   lib.checkFlakeModule pkgs { module; id; }
#       A derivation that evaluates a site importing `module', and runs the
#       conformance kit on the package it gets as language `id'. The check a
#       language project adds, so that a module that stops working fails
#       there and not on a site.
#   lib.npmOverrides pkgs
#       `{ packageSourceOverrides; env; }' for nixpkgs' `importNpmLock':
#       each npm package `@paidia/<name>' (D148: `core', the framework
#       packages, `protocol', `worker', `data', `remote') as the tarball `npm
#       pack' makes of `packages.npm-<name>' (`npmTarballs', npm.nix), which the
#       install unpacks; `env' is empty, for the caller to pass on. A site's
#       lock names each package it installs `file:.paidia-<name>'
#       (docs/guide.md); an entry the lock lacks is ignored.
#   lib.npmWorkerOverrides pkgs
#       The scoped packages alone (D82): `@paidia/protocol' and
#       `/worker' (from `packages.npm-protocol' and `npm-worker'), the node_modules
#       a language's workers are built with, so that a change to the element,
#       a wrapper or the stylesheet leaves the language package as it
#       was (and its place in a binary cache). Anything else that imports the
#       framework (the conformance kit, a site) uses `npmOverrides', which
#       installs them too, for the core's own imports.
#   lib.mkNodeModules pkgs { npmRoot; core ? true; }
#       node_modules for a site or a language, built with those: `npmRoot' holds
#       its package.json and package-lock.json. `core = false' installs
#       `@paidia/protocol' and `/worker' alone of the framework, as
#       `npmWorkerOverrides' does, from a lock that also names
#       `@paidia/core' (for its command, `paidia').
{
  inputs,
  lib,
  withSystem,
  ...
}:
let
  self = inputs.self;

  # `{ packageSourceOverrides; env; }' for some of the tarballs by id.
  overridesOf = tarballs: {
    packageSourceOverrides = lib.mapAttrs' (
      id: lib.nameValuePair "node_modules/@paidia/${id}"
    ) tarballs;
    env = { };
  };

  npmOverrides =
    pkgs: withSystem pkgs.stdenv.hostPlatform.system ({ config, ... }: overridesOf config.npmTarballs);
  # The scoped protocol and worker packages alone (D82).
  npmWorkerOverrides =
    pkgs:
    withSystem pkgs.stdenv.hostPlatform.system (
      { config, ... }:
      overridesOf {
        inherit (config.npmTarballs) protocol worker;
      }
    );

  mkNodeModules =
    pkgs:
    {
      npmRoot,
      core ? true,
    }:
    let
      overrides = (if core then npmOverrides else npmWorkerOverrides) pkgs;
      file = name: lib.importJSON (npmRoot + "/${name}");
      # The packages of the framework that `core = false' leaves out. npm leaves out what only they need.
      leftOut =
        name: lib.hasPrefix "@paidia/" name && !overrides.packageSourceOverrides ? "node_modules/${name}";
      without =
        manifest:
        manifest
        // lib.mapAttrs (_: lib.filterAttrs (name: _: !leftOut name)) (
          lib.intersectAttrs {
            dependencies = null;
            devDependencies = null;
          } manifest
        );
      lock = file "package-lock.json";
      npm =
        if core then
          { inherit npmRoot; }
        else
          {
            package = without (file "package.json");
            packageLock = lock // {
              packages =
                lib.filterAttrs (path: _: !leftOut (lib.removePrefix "node_modules/" path)) lock.packages
                // {
                  "" = without lock.packages."";
                };
            };
          };
    in
    # buildNodeModules takes no packageSourceOverrides: its npmDeps is
    # replaced by an importNpmLock that has them.
    pkgs.importNpmLock.buildNodeModules (
      npm
      // {
        inherit (import ./_lib/nodejs.nix pkgs) nodejs;
        derivationArgs = {
          npmDeps = pkgs.importNpmLock (npm // { inherit (overrides) packageSourceOverrides; });
          inherit (overrides) env;
        };
      }
    );

  mkLanguageModule =
    { id, package }:
    {
      key = "paidia/language/${id}";
      imports = [ self.flakeModules.default ];
      perSystem =
        { pkgs, system, ... }:
        {
          paidia.languages.${id}.package =
            if lib.isFunction package then
              package pkgs
            else if lib.isDerivation package then
              package
            else
              package.${system};
        };
    };

  checkFlakeModule =
    pkgs:
    { module, id }:
    let
      system = pkgs.stdenv.hostPlatform.system;
      site =
        inputs.flake-parts.lib.mkFlake
          {
            inputs = {
              inherit (inputs) nixpkgs flake-parts;
              self = {
                outPath = ./.;
                inputs = { };
              };
            };
          }
          {
            debug = true;
            systems = [ system ];
            imports = [ module ];
            perSystem._module.args.pkgs = pkgs;
          };
      package =
        site.allSystems.${system}.paidia.languagePackages.${id}
          or (throw "paidia: a site importing the module gets no language ${id}");
    in
    self.lib.checkLanguage pkgs package { };
in
{
  config.flake.lib = {
    inherit
      npmOverrides
      npmWorkerOverrides
      mkNodeModules
      mkLanguageModule
      checkFlakeModule
      ;
  };
}
