# The npm packages (docs/plan.md D35, D82): the framework compiled for a site's
# own npm build, and the protocol layer, the worker library and the remote
# as packages of their own. A site installs `paidia' from the store
# through nixpkgs' importNpmLock (`packageSourceOverrides'); the registry gets
# the tarballs.
#
#   packages.npm            `paidia' (GPL-3.0-or-later AND
#                           (MIT OR Apache-2.0)): JavaScript and types from
#                           `tsc -p tsconfig.npm.json', the Solid components as
#                           JSX, the elements built by packages/element/build.ts
#                           into `cdn/element/' (the one physical copy; the
#                           exports point into it) with their types from
#                           tsconfig.npm-element.json in `element/', package.json
#                           from packages/build/npm.ts. Its `protocol/' and
#                           `worker/' re-export the two scoped packages below
#   packages.npm-protocol   `@paidia/protocol' (MIT OR Apache-2.0)
#   packages.npm-worker     `@paidia/worker' (MIT OR Apache-2.0)
#   packages.npm-remote     `@paidia/remote' (AGPL-3.0-or-later), for
#                           operators; nothing a site installs depends on it
#   packages.cdn            `cdn/' of packages.npm alone, to self-host
#   packages.npm-tarballs   every package as an `npm pack' tarball, with SHA512SUMS
#   packages.npm-workers    the old shape of the workers' part (D77): the
#                           package name `paidia' with only
#                           `protocol/' and `worker/', which node_modules of a
#                           language project installs (`lib.npmWorkersOverrides'),
#                           so that a change to the element, the Solid
#                           components or the stylesheet leaves every language
#                           package as it was. Kept until the languages import
#                           the scoped packages; its sources are those two
#                           directories and nothing else (checks.language-inputs
#                           holds the line)
#   checks.npm              publint on each package and are-the-types-wrong on
#                           each tarball (the esm-only profile: the packages
#                           are ESM alone), two `npm pack' runs with equal
#                           bytes, and packages/build/npm-check.ts: golden file
#                           lists, licences, `reuse lint' per tarball, no store
#                           path, size budgets, a consumer that imports every export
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
        ../LICENSE
        ../LICENSES
      ];

      sources = lib.fileset.unions (
        [
          config.fileSets.npm
          config.fileSets.packages
          ../locales
          ../tsconfig.npm.json
          ../tsconfig.npm-element.json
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

      # The workers' part in its old shape (D77).
      workersSources = lib.fileset.unions [
        config.fileSets.npm
        layer
        ../packages/build/npm-workers.ts
        ../tsconfig.npm.json
        ../tsconfig.npm-workers.json
        ../LICENSES/MIT.txt
        ../LICENSES/Apache-2.0.txt
      ];

      build = ''
        tsc -p tsconfig.npm.json --outDir dist
        node packages/element/build.ts dist/cdn/element
        tsc -p tsconfig.npm-element.json
        node packages/build/npm.ts dist
        node packages/element/embed-build.ts dist ${config.packages.frame}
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
          installPhase = "cp -r dist $out";
        };

        npm-protocol = scoped "protocol" "tsconfig.npm-workers.json";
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

        npm-workers = config.npmTask {
          name = "npm-workers";
          sources = workersSources;
          script = ''
            tsc -p tsconfig.npm-workers.json --outDir dist
            node packages/build/npm-workers.ts dist
          '';
          installPhase = "cp -r dist $out";
        };
      };

      checks.npm = config.npmTask {
        name = "npm-lint";
        sources = lib.fileset.unions [
          config.fileSets.npm
          ../packages/build/npm-check.ts
          ../packages/build/npm-common.ts
          ../packages/build/npm-budget.json
          ../packages/build/npm-golden
        ];
        nativeBuildInputs = [ pkgs.reuse ];
        script = ''
          export HOME=$TMPDIR
          ${lib.concatMapStringsSep "\n" (p: "publint ${p} --strict") (lib.attrValues packages)}
          for t in ${config.packages.npm-tarballs}/*.tgz; do
            case $t in
              */paidia-[0-9]*) extra="--exclude-entrypoints ./solid/playground.css ./static.css ./custom-elements.json ./html-custom-data.json ./web-types.json ./types/solid ./types/vue ./types/svelte ./astro/Playground.astro ./embed" ;;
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
