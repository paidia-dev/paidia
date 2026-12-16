# What `nix flake check' covers beyond the `treefmt' check treefmt-nix adds
# on its own and `playwright-version' (playwright.nix). Each check is also a
# target of its own: `nix build --no-link .#checks.x86_64-linux.<name>'.
#
#   unit        vitest: the logic under packages/ (*.test.ts), and what
#               biome.json lets a package import (biome-plugins/imports.test.ts)
#   typecheck   tsc --noEmit: strict TypeScript over the repository
#   element-size   every module of the elements that an `import()' loads named by
#               a row of packages/element/modules.ts, every row built, and the
#               needs of each module a tested page fetches borne out by the
#               build and the golden lists of those pages; its log holds the
#               sizes (brotli), which fail nothing (D131)
#   configurations   the tested configurations (docs/plan.md D108) in Chromium,
#               Firefox and WebKit: each page works, the files it fetches in each
#               phase equal tests/golden/configurations/, the code's box does
#               not move; its log holds the bytes of each page's script
#   lint        biome lint, from biome.json
#   deadnix     no unused nix bindings or arguments
#   packages    every package of the flake builds: `nix flake check' only evaluates
#               `packages'
#   doc-paths   every path in backticks in AGENTS.md, README.md, CONTRIBUTING.md,
#               docs/*.md and .claude/rules/*.md is a tracked one, or is in the
#               list of packages/build/doc-paths.ts (D144)
#   reuse       reuse lint: REUSE 3.3 compliance (REUSE.toml, LICENSES/)
#   dependency-licences   every package a published npm package depends on, through
#               the lock, is under a licence of the list for what ships, the remote's
#               also the GPL-compatible ones, and every package their code imports is
#               declared (packages/build/dependency-licences.ts)
#   license-headers   the SPDX header of the protocol layer, the pure data and the
#               worker library (MIT OR Apache-2.0) and of the 0BSD set on every
#               source file of each, and no GPL
#               header on any file outside packages/remote
#   language-inputs   a package from `lib.mkLanguage' (the echo fixture, the TypeScript
#               and the Rust template) and the scoped npm packages depend on no framework
#               file but the protocol layer, the worker library and the builder
#               (D77): evaluation and a read of derivation files, no build. The native
#               template is left out: it runs on a remote only, and its derivation also
#               names the worker files that remote starts (D99)
#   remote-license   the AGPL's SPDX header on every file of packages/remote,
#               and its LICENSE
#
# The dev shell's `configurations' runs the same against .cache/configurations.
#
# Elsewhere: claude-hooks (claude-hooks.nix), e2e and embed (e2e.nix),
# consumer and frameworks (consumer.nix), npm (npm.nix), remote-vm
# (remote-vm.nix, needs kvm), playgrounds, playgrounds-nested, flake-module,
# flake-module-names and flake-module-merge (playgrounds.nix),
# echo-conformance (language-lib.nix), and the templates' own
# (modules/templates/<id>.nix). The languages' checks, D1's among them (no
# language name in the core, the frame or the remote), are in the languages
# repository (docs/plan.md D72).
{ config, ... }:
let
  flakeLib = config.flake.lib;
in
{
  perSystem =
    {
      config,
      lib,
      pkgs,
      ...
    }:
    let
      inherit (config) fileSets;

      nixSources = lib.fileset.toSource {
        root = ../../.;
        fileset = lib.fileset.fileFilter (file: file.hasExt "nix") ../../.;
      };

      # Biome enables a rule domain when package.json depends on its library,
      # so the manifest comes along; otherwise every kind of file it lints.
      biomeSources = lib.fileset.toSource {
        root = ../../.;
        fileset = lib.fileset.unions [
          ../../biome.json
          ../../biome-plugins
          ../../package.json
          (lib.fileset.fileFilter (
            f:
            lib.any f.hasExt [
              "ts"
              "tsx"
              "js"
              "mjs"
              "cjs"
              "astro"
              "svelte"
              "vue"
              "html"
              "css"
              "json"
              "jsonc"
            ]
          ) ../../.)
        ];
      };

      # Everything TypeScript reads: the sources with their tests, the JSON
      # Schemas a test holds equal to the protocol's, and the message catalogues.
      typescriptSources = lib.fileset.unions [
        fileSets.npm
        ../../packages
        ../../schemas
        ../../locales
        # Generated documents that tests hold equal to their source.
        ../../docs/elements.md
        ../../docs/styling.md
        ../../docs/modules.md
        ../../docs/plan.md
        ../../docs/protocol.md
        ../../docs/decisions
        ../../tests
        # The templates' grammars, which the highlighter's token-equality test reads (D112).
        (lib.fileset.fileFilter (f: lib.hasSuffix ".tmLanguage.json" f.name) ../../templates)
        # A package that runs on a remote only, for the exercise harness's test (D99).
        ../../templates/native
        # The lint rules, which a test runs on files of its own (D132).
        ../../biome-plugins
        ../../biome.json
        ../../vitest.config.ts
        ../../playwright.config.ts
      ];
    in
    {
      checks = {
        packages = pkgs.linkFarm "packages" config.packages;

        unit = config.npmTask {
          name = "unit";
          script = ''
            export HOME=$TMPDIR
            npm test
          '';
          sources = typescriptSources;
          nativeBuildInputs = [ pkgs.biome ];
        };

        typecheck = config.npmTask {
          name = "typecheck";
          script = "npm run typecheck";
          sources = typescriptSources;
        };

        # The built elements against packages/element/modules.ts (docs/plan.md
        # D108). The size report it prints reads the golden lists, and gives each
        # number's change against docs/sizes.md when that file exists (D131).
        element-size = config.npmTask {
          name = "element-size";
          sources = lib.fileset.unions [
            fileSets.npm
            fileSets.packages
            ../../tests/golden/configurations
            (lib.fileset.maybeMissing ../../docs/sizes.md)
          ];
          script = ''
            node packages/frame/build.ts frames
            node packages/element/build.ts dist/cdn/element graph.json
            cp -r packages/themes/css dist/themes
            node packages/element/embed-build.ts dist frames
            node packages/element/sizes.ts dist/cdn/element --check graph.json
          '';
        };

        # The pages of CONFIGURATIONS (packages/element/modules.ts) in three
        # browsers; tests/configurations-prepare.ts builds them, with the built
        # templates and the wrappers' site.
        configurations = config.npmTask {
          name = "configurations";
          sources = lib.fileset.unions [
            fileSets.npm
            fileSets.packages
            ../../packages/conformance/fixtures
            ../../tests
            ../../playwright.configurations.config.ts
          ];
          script = ''
            export HOME=$TMPDIR
            node tests/configurations-prepare.ts $TMPDIR/configurations
            E2E_CONFIGURATIONS=$TMPDIR/configurations npx playwright test -c playwright.configurations.config.ts --reporter=line || {
              for f in test-results/*/error-context.md; do
                [ -e "$f" ] && { echo "== $f"; cat "$f"; }
              done
              exit 1
            }
          '';
          env = config.playwrightEnv // {
            PLAYGROUND_PACKAGES = config.packages.e2e-packages;
            E2E_FRAMEWORKS = config.packages.frameworks-site;
          };
        };

        lint = pkgs.runCommand "check-lint" { nativeBuildInputs = [ pkgs.biome ]; } ''
          cd ${biomeSources}
          biome lint --error-on-warnings
          touch $out
        '';

        # The paths the documents name (docs/plan.md D144). The script takes a
        # directory of the tracked files, which the source tree is.
        doc-paths = config.npmTask {
          name = "doc-paths";
          sources = lib.fileset.unions [
            fileSets.npm
            ../../packages/build/doc-paths.ts
          ];
          script = "node packages/build/doc-paths.ts ${
            lib.fileset.toSource {
              root = ../../.;
              fileset = ../../.;
            }
          }";
        };

        # The protocol layer, the worker library and the builder are all a
        # language package depends on of this repository (D77): so a change to
        # the UI leaves the languages' derivations, and their binary-cache
        # entries, as they were.
        language-inputs = flakeLib.checkLanguageInputs pkgs [
          config.packages.echo
          config.packages.lambda-template
          config.packages.lambda-template-rust
          config.packages.npm-protocol
          config.packages.npm-worker
        ];

        # REUSE 3.3 compliance of the tracked files (docs/plan.md D73).
        reuse = pkgs.runCommand "check-reuse" { nativeBuildInputs = [ pkgs.reuse ]; } ''
          cd ${
            lib.fileset.toSource {
              root = ../../.;
              fileset = ../../.;
            }
          }
          reuse lint
          touch $out
        '';

        # What the published npm packages depend on, read from the lock, is under a
        # licence of AGENTS.md rule 7's list for what ships, and what their code
        # imports is declared (docs/plan.md D73).
        dependency-licences = config.npmTask {
          name = "dependency-licences";
          sources = lib.fileset.unions [
            fileSets.npm
            ../../packages/build/dependency-licences.ts
            ../../packages/build/npm-common.ts
          ];
          script = "node packages/build/dependency-licences.ts ${config.packages.npm-tarballs} package-lock.json";
        };

        # The protocol layer, the pure data, the worker library and the 0BSD set carry
        # their licence in a header, and no file outside the remote has a GPL one
        # (docs/plan.md D73). The mapping of the other files is REUSE.toml's.
        license-headers =
          let
            sources = lib.fileset.toSource {
              root = ../../.;
              fileset = lib.fileset.unions [
                ../../packages
                ../../templates
                ../../tests
                ../../docs
                ../../modules
              ];
            };
          in
          pkgs.runCommand "check-license-headers" { } ''
            cd ${sources}
            fail=0
            # REUSE-IgnoreStart
            for f in $(find packages/protocol packages/data packages/worker -name '*.ts'); do
              head -n 1 "$f" | grep -qx '// SPDX-License-Identifier: MIT OR Apache-2.0' \
                || { echo "$f: no MIT OR Apache-2.0 header"; fail=1; }
            done
            for f in $(find packages/conformance/fixtures/echo templates \
                \( -name '*.ts' -o -name '*.js' -o -name '*.rs' \) -not -path '*/target/*'); do
              head -n 1 "$f" | grep -qx '// SPDX-License-Identifier: 0BSD' \
                || { echo "$f: no 0BSD header"; fail=1; }
            done
            head -n 1 templates/rust/Cargo.toml | grep -qx '# SPDX-License-Identifier: 0BSD' \
              || { echo "templates/rust/Cargo.toml: no 0BSD header"; fail=1; }
            head -n 1 packages/element/loader.ts | grep -qx '// SPDX-License-Identifier: MIT OR Apache-2.0' \
              || { echo "packages/element/loader.ts: no MIT OR Apache-2.0 header"; fail=1; }
            # A GPL header, or a GPL licence value in a manifest, outside the remote (the AGPL's
            # own marks are checked below).
            for f in $(grep -rIE '(License-Identifier:|"license":) *"?[^"]*GPL' . \
                --exclude-dir=node_modules --exclude-dir=remote --exclude=checks.nix --exclude=plan.md --exclude=package-lock.json \
                | grep -v AGPL | cut -d: -f1 | sort -u); do
              echo "$f: a GPL licence outside packages/remote"; fail=1
            done
            # REUSE-IgnoreEnd
            [ $fail = 0 ] && touch $out
          '';

        # The AGPL's own marks on `packages/remote` (docs/plan.md D71).
        remote-license =
          let
            sources = lib.fileset.toSource {
              root = ../../.;
              fileset = ../../packages/remote;
            };
          in
          pkgs.runCommand "check-remote-license" { } ''
            cd ${sources}
            fail=0
            # REUSE-IgnoreStart
            for f in $(find packages/remote -name '*.ts'); do
              head -n 2 "$f" | grep -qx '// SPDX-License-Identifier: AGPL-3.0-or-later' \
                || { echo "$f: no SPDX header"; fail=1; }
            done
            # REUSE-IgnoreEnd
            grep -q 'GNU AFFERO GENERAL PUBLIC LICENSE' packages/remote/LICENSE \
              || { echo "packages/remote/LICENSE is not the AGPL"; fail=1; }
            [ $fail = 0 ] && touch $out
          '';

        deadnix = pkgs.runCommand "check-deadnix" { nativeBuildInputs = [ pkgs.deadnix ]; } ''
          cd ${nixSources}
          deadnix --fail .
          touch $out
        '';
      };

      devshells.default.commands = [
        {
          category = "verify";
          name = "configurations";
          help = "The tested configurations in Chromium, Firefox and WebKit (UPDATE_GOLDEN=1 rewrites the lists)";
          command = ''
            cd "$PRJ_ROOT"
            : "''${PLAYGROUND_PACKAGES:=$(nix build --no-link --print-out-paths ".#e2e-packages")}"
            export PLAYGROUND_PACKAGES
            : "''${E2E_FRAMEWORKS:=$(nix build --no-link --print-out-paths ".#frameworks-site")}"
            export E2E_FRAMEWORKS
            node tests/configurations-prepare.ts .cache/configurations && E2E_CONFIGURATIONS=$PWD/.cache/configurations exec playwright test -c playwright.configurations.config.ts "$@"
          '';
        }
      ];
    };
}
