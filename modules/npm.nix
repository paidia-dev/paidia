# The npm packages (docs/plan.md D35, D82, D148): the framework compiled for a site's
# own npm build, one package for the core and one per framework, and the protocol layer,
# the pure data, the worker library and the remote as packages of their own. The table
# of the twelve is PACKAGES in packages/build/npm-common.ts; each row's output is here
# (npm-check.ts fails for a row with no tarball, and for a tarball with no row). The
# registry gets `packages.npm-tarballs'. What the store installs through nixpkgs' importNpmLock
# (`lib.npmOverrides', consumer-lib.nix) is the same without the documents that the core and the
# worker package carry (packages/build/npm-docs.ts): a change to a page builds no language and
# no site again.
#
#   packages.npm-core       `@paidia/core' (MIT OR Apache-2.0), two trees (D135): `dist/' for a
#                           bundler (packages/build/npm-dist.ts, one file for each source,
#                           with declarations from `tsc -p tsconfig.npm.json'), and `cdn/' for a
#                           page that loads the files as they are (packages/element/build.ts).
#                           package.json from packages/build/npm.ts. It depends on the protocol
#                           and the worker packages below; no framework is a peer. `docs/' and
#                           `llms.txt' are the pages for a site's author and their index
#   packages.npm-react, -preact, -vue, -svelte, -solid, -angular, -astro
#                           `@paidia/<framework>' (MIT OR Apache-2.0), each with its framework
#                           and `@paidia/core' as peers (packages/build/npm-framework.ts): the
#                           wrappers and the Astro integration, moved out of the same build's
#                           `dist/'; the Angular components partially compiled by
#                           `ngc -p tsconfig.npm-angular.json' (D127)
#   packages.npm-protocol   `@paidia/protocol' (MIT OR Apache-2.0)
#   packages.npm-data       `@paidia/data' (MIT OR Apache-2.0), for a program that reads
#                           snapshots or checks a catalogue; `@paidia/core/data' has the same names
#   packages.npm-worker     `@paidia/worker' (MIT OR Apache-2.0), with the skill `new-language'
#   packages.npm-remote     `@paidia/remote' (AGPL-3.0-or-later), for
#                           operators; nothing a site installs depends on it
#   packages.cdn            `cdn/' of packages.npm-core alone, to self-host
#   npmTarballs             (an option) what the store installs: each package without its
#                           documents as an `npm pack' tarball, by id, packed
#                           from a copy: npm's packer can wait forever on a file with more
#                           than one hard link, as `nix-store --optimise' leaves store files
#   packages.npm-tarballs   the twelve tarballs, with SHA512SUMS
#   checks.npm              publint on each package and are-the-types-wrong on
#                           each tarball (the esm-only profile: the packages
#                           are ESM alone), a second `npm pack' run, of each package as
#                           `nix-store --optimise' leaves it, with equal
#                           bytes, and packages/build/npm-check.ts: golden file
#                           lists, licences, `reuse lint' per tarball, no store
#                           path, size budgets, each package's boundaries, a consumer
#                           that imports every export, no export that names the kernel
#                           or is a pattern; with the name and the version of its train,
#                           the licence, the repository and `publishConfig' npm reads, this is
#                           the publish dry run (D102: `npm publish --dry-run' asks the registry)
#   checks.api-diff         the public surface of the tarballs (each package's export map and the
#                           names of its `.d.ts', the elements, the theme tokens, the catalogue's
#                           keys, the attribute tables) against packages/build/api-golden/
#                           (packages/build/api-surface.ts, D102)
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
          # A change to the remote (packages.npm-remote), or to a tool of the repository, rebuilds no
          # site that installs the core.
          config.fileSets.site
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
              ../packages/remote/docs-gen.ts
              ../packages/remote/fixtures
              ../packages/remote/vm
            ]
          ))
          # What it shares with the core, copied into its `shared/`.
          ../packages/build/cli-table.ts
          (lib.fileset.difference ../packages/headers tests)
          ../packages/sandbox/frame/draws-output.ts
          ../packages/sandbox/network/policy.ts
          (lib.fileset.difference ../packages/serve tests)
          ../tsconfig.npm-remote.json
        ];
      };

      # The framework packages, by their ids in PACKAGES.
      frameworks = [
        "react"
        "preact"
        "vue"
        "svelte"
        "solid"
        "angular"
        "astro"
      ];

      # One build writes the core and the framework packages: `out/core', `out/<framework>'.
      # The framework packages' directories leave the core's `dist/' before npm.ts writes it.
      build = ''
        tsc -p tsconfig.npm.json --emitDeclarationOnly --outDir pkg/dist
        node packages/build/npm-dist.ts pkg
        ngc -p tsconfig.npm-angular.json --outDir ngc
        cp -r ngc/adapters/angular pkg/dist/adapters/angular
        node packages/element/build.ts pkg/cdn
        node packages/build/npm-mapped.ts pkg/cdn
        ${lib.concatMapStringsSep "\n" (
          id: "node packages/build/npm-framework.ts ${id} pkg out/${id}"
        ) frameworks}
        node packages/build/npm.ts pkg
        node packages/element/embed-build.ts pkg ${config.packages.frame}
        mv pkg out/core
      '';
      npmBuild = config.npmTask {
        name = "npm-build";
        inherit sources;
        script = build;
        installPhase = "cp -r out $out";
      };
      fromBuild = id: pkgs.runCommand "paidia-npm-${id}" { } "cp -r ${npmBuild}/${id} $out";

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

      # The core and the worker package as the build writes them, and with their documents.
      withoutDocuments = {
        npm-core = fromBuild "core";
        npm-worker = scoped "worker" "tsconfig.npm-workers.json";
      };
      withDocuments =
        id: pages:
        config.npmTask {
          name = "npm-${id}-documents";
          sources = lib.fileset.unions (
            [
              config.fileSets.npm
              ../packages/build/doc-paths.ts
              ../packages/build/npm-common.ts
              ../packages/build/npm-docs.ts
            ]
            ++ pages
          );
          script = ''
            cp -r ${withoutDocuments."npm-${id}"} pkg
            chmod -R u+w pkg
            node packages/build/npm-docs.ts ${id} pkg
          '';
          installPhase = "cp -r pkg $out";
        };

      # The packages by their output name, in the order of PACKAGES.
      packages = {
        npm-core = config.packages.npm-core;
      }
      // lib.genAttrs (map (id: "npm-${id}") frameworks) (name: config.packages.${name})
      // {
        npm-protocol = config.packages.npm-protocol;
        npm-worker = config.packages.npm-worker;
        npm-data = config.packages.npm-data;
        npm-remote = config.packages.npm-remote;
      };
      # `pack <dir> <dest>': `npm pack' of a package directory into `dest', printing the
      # tarball's file name. npm packs a copy: its packer (node-tar 7.5) can wait forever on a
      # file with more than one hard link, as `nix-store --optimise' leaves store files, and npm
      # then fails with "Exit handler never called!". `cp -r' makes a copy without links.
      pack = ''
        pack() {
          local copy
          copy=$(mktemp -d)
          cp -r "$1" "$copy/package"
          npm pack --ignore-scripts --pack-destination "$2" "$copy/package"
        }
      '';
      # The file name `npm pack' gives `@paidia/<id>', at its train's version (D82; PACKAGES in
      # packages/build/npm-common.ts holds the trains). The tarball's build fails if npm names it
      # otherwise.
      repo = lib.importJSON ../package.json;
      tarballName =
        id:
        let
          version =
            if
              lib.elem id [
                "protocol"
                "worker"
              ]
            then
              repo.paidia.protocolVersion
            else
              repo.paidia.version;
        in
        "paidia-${id}-${version}.tgz";
      tarball =
        id: dir:
        pkgs.runCommand (tarballName id) { nativeBuildInputs = [ config.nodejs ]; } ''
          export HOME=$TMPDIR
          ${pack}
          packed=$(pack ${dir} .)
          if [ "$packed" != ${tarballName id} ]; then
            echo "npm packs @paidia/${id} as $packed, not ${tarballName id}" >&2
            exit 1
          fi
          mv "$packed" $out
        '';
      # The entry points are-the-types-wrong leaves out, by package, each for a reason: a sheet
      # or editor data has no types (the theme presets too); the embed is a page's script, loaded
      # by its URL; Svelte's components are source its compiler reads; the Angular components
      # need Angular's linker; a `types' export is types alone; an Astro component is Astro's to
      # compile.
      themes = lib.filter (lib.hasSuffix ".css") (
        lib.attrNames (builtins.readDir ../packages/themes/css)
      );
      attwExclude = {
        core = lib.concatStringsSep " " (
          [
            "./static.css"
            "./custom-elements.json"
            "./html-custom-data.json"
            "./web-types.json"
            "./embed"
          ]
          ++ map (t: "./themes/${t}") themes
        );
        svelte = ". ./types";
        vue = "./types";
        solid = "./types";
        angular = ".";
        astro = "./Playground.astro";
      };
    in
    {
      options.npmTarballs = lib.mkOption {
        type = lib.types.lazyAttrsOf lib.types.package;
        readOnly = true;
        default = lib.mapAttrs' (
          name: dir:
          let
            id = lib.removePrefix "npm-" name;
          in
          lib.nameValuePair id (tarball id dir)
        ) (packages // withoutDocuments);
        defaultText = lib.literalMD "each of `packages.npm-<id>`, without its documents, packed";
        description = ''
          Each npm package by its id (`core`, `react`, …, `remote`) as the tarball `npm pack`
          writes, named as npm names it: what `lib.npmOverrides` installs. It is the file of
          `packages.npm-tarballs`, but for the documents that the core and the worker package
          carry there.
        '';
      };

      config = {
        packages = {
          npm-core = withDocuments "core" [
            ../llms.txt
            # The pages of docs/ but those that no site's author reads.
            (lib.fileset.difference (lib.fileset.fileFilter (f: lib.hasSuffix ".md" f.name) ../docs) (
              lib.fileset.unions [
                ../docs/architecture.md
                ../docs/decisions
                ../docs/guide.md
                ../docs/migrating.md
                ../docs/modules.md
                ../docs/plan.md
                ../docs/protocol.md
                ../docs/sizes.md
              ]
            ))
          ];
          npm-protocol = scoped "protocol" "tsconfig.npm-workers.json";
          npm-data = scoped "data" "tsconfig.npm-data.json";
          npm-worker = withDocuments "worker" [ ../.claude/skills/new-language/SKILL.md ];
          npm-remote = scoped "remote" "tsconfig.npm-remote.json";

          cdn = pkgs.runCommand "paidia-cdn" { } ''
            cp -r ${withoutDocuments.npm-core}/cdn $out
          '';

          npm-tarballs = pkgs.runCommand "paidia-tarballs" { } ''
            mkdir $out
            ${lib.concatMapStrings (t: "cp ${t} $out/${t.name}\n") (
              lib.mapAttrsToList (name: tarball (lib.removePrefix "npm-" name)) packages
            )}
            (cd $out && sha512sum *.tgz > SHA512SUMS)
          '';
        }
        // lib.genAttrs (map (id: "npm-${id}") frameworks) (name: fromBuild (lib.removePrefix "npm-" name));

        # A removed or changed name fails, as an added one does: the baseline moves on purpose
        # (`node packages/build/api-surface.ts <tarballs> --update`).
        checks.api-diff = config.npmTask {
          name = "api-diff";
          sources = lib.fileset.unions [
            config.fileSets.npm
            config.fileSets.packages
            ../locales/en.json
            ../packages/build/api-golden
          ];
          script = "node packages/build/api-surface.ts ${config.packages.npm-tarballs}";
        };

        checks.npm = config.npmTask {
          name = "npm-lint";
          # npm-check.ts, its golden lists and budgets.
          sources = lib.fileset.unions [
            config.fileSets.npm
            config.fileSets.packages
          ];
          nativeBuildInputs = [
            pkgs.reuse
            pkgs.util-linux
          ];
          script = ''
            export HOME=$TMPDIR
            ${lib.concatMapStringsSep "\n" (p: "publint ${p} --strict") (lib.attrValues packages)}
            for t in ${config.packages.npm-tarballs}/*.tgz; do
              case $t in
                ${lib.concatStrings (
                  lib.mapAttrsToList (id: e: ''
                    */paidia-${id}-[0-9]*) extra="--exclude-entrypoints ${e}" ;;
                  '') attwExclude
                )}
                *) extra="" ;;
              esac
              attw "$t" --profile esm-only $extra
            done
            # Packing is deterministic, also of a package as `nix-store --optimise' leaves it:
            # files of equal content share an inode, and every file has a second link (the
            # store's `.links/'). The second run packs such a copy of each package.
            ${pack}
            mkdir again
            ${lib.concatStrings (
              lib.mapAttrsToList (name: p: ''
                cp -r ${p} ${name}
                chmod -R u+w ${name}
                hardlink --ignore-time ${name} > /dev/null
                cp -al ${name} ${name}.links
                [ -z "$(find ${name} -type f -links 1)" ]
                pack ${name} again > /dev/null
              '') packages
            )}
            for t in again/*.tgz; do
              cmp "$t" ${config.packages.npm-tarballs}/"$(basename "$t")"
            done
            node packages/build/npm-check.ts ${config.packages.npm-tarballs} node_modules
          '';
        };
      };
    };
}
