# node_modules, built by nix from package-lock.json, and the machinery every
# other module uses to run an npm script against it.
#
# npm resolves; nix installs. `npm install <pkg>' only rewrites package.json
# and package-lock.json (.npmrc sets package-lock-only), and nixpkgs'
# importNpmLock fetches every locked package by the integrity hash already in
# the lock -- so there is no npmDepsHash to keep in step, and a lock change
# is the whole of a dependency change. The devshell links the result into
# ./node_modules (devshell.nix); direnv rebuilds it when the lock moves.
#
# Packages for another platform are dropped before fetching. The lock lists
# every prebuilt binary of esbuild, rolldown, lightningcss, Tailwind's oxide
# and sharp -- some 70 optional packages for win32, freebsd, musl, s390x, ...
# -- and importNpmLock would otherwise download all of them, several hundred
# megabytes, for npm to skip at install time. Without `resolved' an entry is
# not fetched, and npm skips an optional package for another platform without
# needing it.
#
# `nodejs' is a per-system option so the builds, the checks and the devshell
# run one Node.js; `npmTask' runs an npm command over some of the project's
# files in the sandbox with node_modules linked in, the shape shared by every
# build and check that needs Node.js. Its output references nothing (D74): a
# built file that names a store path (a bundler's module comment, say) fails
# the build. `fileSets' names those files by who reads them: each derivation
# copies only what it reads, so a change reruns only the derivations that read
# it.
{
  perSystem =
    {
      config,
      lib,
      pkgs,
      ...
    }:
    let
      inherit (pkgs.stdenv) hostPlatform;

      package = lib.importJSON ../package.json;
      # The framework train's version (D82), for the derivations' names: the root's own `version'
      # is no package's.
      inherit (package.paidia) version;
      lock = lib.importJSON ../package-lock.json;

      # npm's names for this platform, as package-lock.json's os/cpu/libc
      # fields spell them.
      npmPlatform = {
        os =
          {
            linux = "linux";
            darwin = "darwin";
          }
          .${hostPlatform.parsed.kernel.name};
        cpu =
          {
            x86_64 = "x64";
            aarch64 = "arm64";
          }
          .${hostPlatform.parsed.cpu.name};
        libc = if hostPlatform.isMusl then "musl" else "glibc";
      };

      # npm's rule for one field: a `!name' entry excludes, and a list with any
      # positive entries admits only those.
      admits =
        field: module:
        let
          spec = module.${field} or [ ];
          value = npmPlatform.${field};
          denied = map (lib.removePrefix "!") (builtins.filter (lib.hasPrefix "!") spec);
          allowed = builtins.filter (e: !lib.hasPrefix "!" e) spec;
        in
        !(builtins.elem value denied) && (allowed == [ ] || builtins.elem value allowed);

      foreign =
        module:
        (module.optional or false)
        && !(builtins.all (field: admits field module) [
          "os"
          "cpu"
          "libc"
        ]);

      # A lock without the packages for another platform.
      forPlatform =
        lock:
        lock
        // {
          packages = lib.mapAttrs (
            _: module:
            if foreign module then
              removeAttrs module [
                "resolved"
                "integrity"
              ]
            else
              module
          ) lock.packages;
        };
      packageLock = forPlatform lock;

      # The files each derivation reads, so that a change reruns only what
      # reads it (nix.dev, "Working with local files").
      fileSets = rec {
        # What every npm script reads besides its own files.
        npm = lib.fileset.unions [
          ../package.json
          ../package-lock.json
          ../tsconfig.json
          ../tsconfig.angular.json
        ];
        # The TypeScript sources of the framework, without their tests and
        # the golden files those compare against, and the two licence texts,
        # which the elements' build puts beside them (docs/plan.md D235).
        packages = lib.fileset.unions [
          (lib.fileset.difference ../packages (
            lib.fileset.unions [
              (lib.fileset.fileFilter (f: lib.hasSuffix ".test.ts" f.name) ../packages)
              ../packages/headers/golden
            ]
          ))
          ../LICENSE-MIT
          ../LICENSE-APACHE
        ];
        sources = lib.fileset.unions [
          npm
          packages
        ];
        repositoryTools = lib.fileset.unions (import ./_lib/repository-tools.nix);
        # What the elements and the npm packages that a site installs are built from: not the
        # remote either (D71), which none of them holds.
        site = lib.fileset.difference packages (lib.fileset.union ../packages/remote repositoryTools);
      };
    in
    {
      options = {
        nodejs = lib.mkOption {
          type = lib.types.package;
          default = (import ./_lib/nodejs.nix pkgs).nodejs;
          defaultText = lib.literalMD "the one of `modules/_lib/nodejs.nix`";
          description = "The Node.js that installs node_modules and runs every npm script.";
        };

        fileSets = lib.mkOption {
          type = lib.types.lazyAttrsOf lib.types.raw;
          readOnly = true;
          default = fileSets;
          defaultText = lib.literalMD "the file sets of `modules/node-modules.nix`";
          description = ''
            The repository's files by who reads them, as `lib.fileset` values:
            `npm`, `packages` and `sources`.
          '';
        };

        npmLockForPlatform = lib.mkOption {
          type = lib.types.functionTo lib.types.raw;
          readOnly = true;
          default = forPlatform;
          defaultText = lib.literalMD "the filter of `modules/node-modules.nix`";
          description = "A parsed package-lock.json without its packages for another platform.";
        };

        npmTask = lib.mkOption {
          type = lib.types.functionTo lib.types.package;
          readOnly = true;
          description = ''
            `{ name, script, sources ? fileSets.sources, files ? [ ], installPhase ? "touch $out", nativeBuildInputs ? [ ], env ? { } }`
            to a derivation that runs `script` in a copy of `sources` plus `files` (paths or
            filesets), with node_modules linked from `packages.node-modules`.
          '';
        };
      };

      config = {
        packages.node-modules = pkgs.importNpmLock.buildNodeModules {
          inherit package packageLock;
          inherit (config) nodejs;
          derivationArgs = {
            inherit version;
            # No package's install script runs, as .npmrc has it. nixpkgs' hook ends with an
            # `npm rebuild', which would run them; esbuild's only makes its command start faster.
            npmRebuildFlags = [ "--ignore-scripts" ];
          };
        };

        npmTask =
          {
            name,
            script,
            sources ? fileSets.sources,
            files ? [ ],
            installPhase ? "touch $out",
            nativeBuildInputs ? [ ],
            env ? { },
          }:
          pkgs.stdenvNoCC.mkDerivation {
            pname = "${package.name}-${name}";
            inherit version;
            src = lib.fileset.toSource {
              root = ../.;
              fileset = lib.fileset.unions ([ sources ] ++ files);
            };

            # importNpmLock's hook links each entry of node_modules from the
            # store into a real ./node_modules, which Vite and Astro can then
            # write their caches into.
            nativeBuildInputs = [
              config.nodejs
              pkgs.importNpmLock.hooks.linkNodeModulesHook
            ]
            ++ nativeBuildInputs;
            npmDeps = config.packages.node-modules;

            allowedReferences = [ ];

            env = {
              ASTRO_TELEMETRY_DISABLED = "1";
            }
            // env;

            buildPhase = ''
              runHook preBuild
              ${script}
              runHook postBuild
            '';

            installPhase = ''
              runHook preInstall
              ${installPhase}
              runHook postInstall
            '';
          };
      };
    };
}
