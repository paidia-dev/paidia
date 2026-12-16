# The npm packages (docs/plan.md D35, D82): the framework compiled for a site's
# own npm build, and the protocol layer, the pure data, the worker library and the
# remote as packages of their own. A site installs `paidia' from the store
# through nixpkgs' importNpmLock (`packageSourceOverrides'); the registry gets
# the tarballs.
#
#   packages.npm            `paidia' (MIT OR Apache-2.0), two trees (D135): `dist/' for a
#                           bundler (packages/build/npm-dist.ts, one file for each source,
#                           with declarations from `tsc -p tsconfig.npm.json' and the Angular
#                           components partially compiled by
#                           `ngc -p tsconfig.npm-angular.json', D127), and `cdn/' for a page
#                           that loads the files as they are (packages/element/build.ts).
#                           package.json from packages/build/npm.ts. It depends on the
#                           protocol and the worker packages below
#   packages.npm-protocol   `@paidia/protocol' (MIT OR Apache-2.0)
#   packages.npm-data       `@paidia/data' (MIT OR Apache-2.0), for a program that reads
#                           snapshots or checks a catalogue; `paidia/data' has the same names
#   packages.npm-worker     `@paidia/worker' (MIT OR Apache-2.0)
#   packages.npm-remote     `@paidia/remote' (AGPL-3.0-or-later), for
#                           operators; nothing a site installs depends on it
#   packages.cdn            `cdn/' of packages.npm alone, to self-host
#   packages.npm-tarballs   every package as an `npm pack' tarball, with SHA512SUMS
#   checks.npm              publint on each package and are-the-types-wrong on
#                           each tarball (the esm-only profile: the packages
#                           are ESM alone), two `npm pack' runs with equal
#                           bytes, and packages/build/npm-check.ts: golden file
#                           lists, licences, `reuse lint' per tarball, no store
#                           path, size budgets, a consumer that imports every export,
#                           no export that names the kernel
{
  perSystem =
    {
      config,
      lib,
      pkgs,
      ...
    }:
    let
      tests = lib.fileset.fileFilter (f: lib.hasSuffix ".test.ts" f.name) ../packages;
      # Not the tests, the protocol's fixtures and schema writer, which the
      # tsconfigs leave out of the packages too.
      layer =
        lib.fileset.difference
          (lib.fileset.unions [
            ../packages/protocol
            ../packages/worker
          ])
          (
            lib.fileset.unions [
              tests
              ../packages/protocol/fixtures.ts
              ../packages/protocol/write-schemas.ts
            ]
          );
      licenseTexts = [
        ../LICENSE-MIT
        ../LICENSE-APACHE
        ../LICENSES
      ];

      sources = lib.fileset.unions (
        [
          config.fileSets.npm
          # Not the remote (packages.npm-remote): `paidia' holds none of it, so a change there
          # rebuilds no site that installs `paidia'.
          (lib.fileset.difference config.fileSets.packages ../packages/remote)
          ../locales
          ../tsconfig.npm.json
          ../tsconfig.angular.json
          ../tsconfig.npm-angular.json
        ]
        ++ licenseTexts
      );

      # What each scoped package reads (packages/build/npm-scoped.ts). The protocol
      # and worker packages are in every language's workers' node_modules (D77), so
      # they read no file of the remote: a change there rebuilds no language.
      layerSources = lib.fileset.unions [
        config.fileSets.npm
        layer
        ../schemas
        ../packages/build/npm-common.ts
        ../packages/build/npm-scoped.ts
        ../tsconfig.npm.json
        ../tsconfig.npm-workers.json
        ../LICENSES
      ];
      scopedSources = {
        protocol = layerSources;
        worker = layerSources;
        data = lib.fileset.unions [
          layerSources
          (lib.fileset.difference ../packages/data tests)
          ../tsconfig.npm-data.json
        ];
        remote = lib.fileset.unions [
          layerSources
          (lib.fileset.difference ../packages/remote (
            lib.fileset.unions [
              tests
              ../packages/remote/fixtures
              ../packages/remote/vm
            ]
          ))
          ../tsconfig.npm-remote.json
        ];
      };

      build = ''
        tsc -p tsconfig.npm.json --emitDeclarationOnly --outDir pkg/dist
        node packages/build/npm-dist.ts pkg
        ngc -p tsconfig.npm-angular.json --outDir ngc
        cp -r ngc/adapters/angular pkg/dist/adapters/angular
        node packages/element/build.ts pkg/cdn/element
        node packages/build/npm.ts pkg
        node packages/element/embed-build.ts pkg ${config.packages.frame}
      '';

      scoped =
        id: tsconfig:
        config.npmTask {
          name = "npm-${id}";
          sources = scopedSources.${id};
          script = ''
            tsc -p ${tsconfig} --outDir tsc
            node packages/build/npm-scoped.ts ${id} tsc pkg
          '';
          installPhase = "cp -r pkg $out";
        };

      # The packages by their output name, the order npm-check.ts reads them in.
      packages = {
        npm = config.packages.npm;
        npm-protocol = config.packages.npm-protocol;
        npm-data = config.packages.npm-data;
        npm-worker = config.packages.npm-worker;
        npm-remote = config.packages.npm-remote;
      };
      packEach = lib.concatStringsSep "\n" (
        lib.mapAttrsToList (
          _: p: ''npm pack --ignore-scripts --pack-destination "$1" ${p} > /dev/null''
        ) packages
      );
    in
    {
      packages = {
        npm = config.npmTask {
          name = "npm";
          inherit sources;
          script = build;
          installPhase = "cp -r pkg $out";
        };

        npm-protocol = scoped "protocol" "tsconfig.npm-workers.json";
        npm-data = scoped "data" "tsconfig.npm-data.json";
        npm-worker = scoped "worker" "tsconfig.npm-workers.json";
        npm-remote = scoped "remote" "tsconfig.npm-remote.json";

        cdn = pkgs.runCommand "paidia-cdn" { } ''
          cp -r ${config.packages.npm}/cdn $out
        '';

        npm-tarballs =
          pkgs.runCommand "paidia-tarballs"
            {
              nativeBuildInputs = [ config.nodejs ];
            }
            ''
              export HOME=$TMPDIR
              mkdir $out
              set -- $out
              ${packEach}
              (cd $out && sha512sum *.tgz > SHA512SUMS)
            '';
      };

      checks.npm = config.npmTask {
        name = "npm-lint";
        # npm-check.ts, its golden lists and budgets.
        sources = lib.fileset.unions [
          config.fileSets.npm
          config.fileSets.packages
        ];
        nativeBuildInputs = [ pkgs.reuse ];
        script = ''
          export HOME=$TMPDIR
          ${lib.concatMapStringsSep "\n" (p: "publint ${p} --strict") (lib.attrValues packages)}
          for t in ${config.packages.npm-tarballs}/*.tgz; do
            case $t in
              */paidia-[0-9]*) extra="--exclude-entrypoints ./static.css ./custom-elements.json ./html-custom-data.json ./web-types.json ./types/solid ./types/vue ./types/svelte ./svelte ./angular ./astro/Playground.astro ./embed" ;;
              *) extra="" ;;
            esac
            attw "$t" --profile esm-only $extra
          done
          # Packing is deterministic: two runs, one set of bytes.
          mkdir again
          set -- again
          ${packEach}
          for t in again/*.tgz; do
            cmp "$t" ${config.packages.npm-tarballs}/"$(basename "$t")"
          done
          node packages/build/npm-check.ts ${config.packages.npm-tarballs} node_modules
        '';
      };
    };
}
