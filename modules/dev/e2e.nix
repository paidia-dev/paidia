# The browser tests (tests/*.spec.ts, on the echo fixture, the test packages and the
# TypeScript and Rust templates; the native one runs on a remote only, D99) in Chromium (every
# test) and Firefox and WebKit (the tests tagged `@cross-browser`) from nixpkgs (playwright.nix).
#
# One preparation, many runs (docs/plan.md D146): what a preparation script builds is one
# derivation, and each run of Playwright over it is a check of its own. Each check has its own
# sandbox and so its own loopback: the fixed ports of tests/sites.ts never meet, and the runs go
# side by side (the gate's `--max-jobs`). Each run keeps one worker, so a spec behaves as it does
# in a single run.
#
#   e2e-prepared       tests/prepare.ts: the frames, the test packages, the built template
#                      packages and the harness page, which playwright.config.ts serves twice
#                      (full headers, none), and one build per switch lowered (`<out>-network`,
#                      `<out>-renderers`, D119; `<out>-autorun`, D123, served once;
#                      `<out>-markup`, D122), beside a CORS server (tests/cors-server.ts) that
#                      the listed origin points at (D105)
#   checks.e2e-<browser>-<i>   Chromium, and the `@cross-browser` tests in Firefox and in WebKit, each
#                      browser split by Playwright's `--shard=<i>/<n>` (by file), each part with the
#                      share of the tests that `shards` gives it
#   checks.e2e-sites   the specs that serve a consuming site, in three browsers: those that
#                      name `E2E_CONSUMER` or `E2E_FRAMEWORKS` (modules/dev/consumer.nix). The
#                      other runs wait for no site's build, and a change only the sites read
#                      reruns these alone
#   checks.e2e-remote  the specs that import packages/remote (engines on a remote, D93), in
#                      three browsers: the only runs that read the remote and the command line
#   checks.e2e-docs    tests/recipes.spec.ts: the recipes of three pages of docs/, as they stand there,
#                      in Chromium, and the `@cross-browser` ones in Firefox and in WebKit: the one run
#                      that a change to a document reruns
#   embed-prepared, checks.embed
#                      the one-script embed from two local origins, as a page uses a CDN
#                      (docs/plan.md D88): tests/embed-prepare.ts builds the elements, the
#                      embed, the frames and two languages as npm packages;
#                      tests/embed*.spec.ts run the hash chain, the tampered files and the
#                      escape tests for each frame form, and the loader under Trusted Types
#                      (D122; tests/trusted-types.spec.ts runs in the e2e checks)
#   configurations-prepared, checks.configurations-<browser>
#                      the tested configurations (D108), one browser each: each page works, the
#                      files it fetches in each phase equal tests/golden/configurations/, the
#                      code's box does not move; the log holds the bytes of each page's script.
#                      tests/configurations-prepare.ts builds the pages, with the built
#                      templates and the wrappers' site
#   packages.e2e-packages
#                      the built template packages the tests use, one directory each
#                      (PLAYGROUND_PACKAGES for the preparations)
#
# The groups are read from the specs, so a new spec lands in the right run: a spec that names
# `E2E_CONSUMER` or `E2E_FRAMEWORKS` goes to e2e-sites, one that imports the remote to e2e-remote
# (elsewhere it fails without its sources). A spec that misses its input skips, naming the
# variable; every run fails on such a skip (tests/missing-inputs.ts), so a spec that reads a site
# through a helper fails in the shards instead of passing unnoticed.
#
# Each check's sources are what it reads. A change to docs/ reruns e2e-docs at most; one to
# packages/remote only e2e-remote. A change to a file of packages/build that no preparation
# imports (cli.ts, verify.ts, …) reruns e2e-remote, which runs the `paidia`
# command, and e2e-sites and configurations-*, whose sites install @paidia/core, which holds
# what the command is made of. One to a tool of the repository (`fileSets.repositoryTools`,
# npm-check.ts, …) reruns none of them. `shards` is chosen from measured times, so that no run is much
# longer than the others: where the build logs say that one is, move a share. A share that is off, or that
# Playwright no longer reads, costs time and no test: each test is in exactly one part whatever the shares.
#
# The dev shell's `e2e' runs every spec of playwright.config.ts against .cache/e2e (a file,
# `--project` or `--shard=<i>/<n>` narrows it); it builds the template packages and the sites
# first (a minute, once), unless PLAYGROUND_PACKAGES, E2E_CONSUMER and E2E_FRAMEWORKS are set,
# and serves on the first ten free ports from 4310 unless E2E_PORT is set. `embed' and
# `configurations' run theirs against .cache/embed and .cache/configurations.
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
      inherit (lib) fileset;

      # Each browser's parts, in the order of the files' names, by their shares of its tests. The first files
      # hold the longest tests.
      shards = {
        chromium = [
          8
          6
          11
        ];
        firefox = [
          3
          5
        ];
        webkit = [
          3
          5
        ];
      };
      browsers = [
        "chromium"
        "firefox"
        "webkit"
      ];

      # The built packages the specs of the templates need.
      e2ePackages = pkgs.linkFarm "e2e-packages" (
        map
          (name: {
            inherit name;
            path = config.packages.${name};
          })
          [
            "lambda-template"
            "lambda-template-rust"
          ]
      );

      tests = ../../tests;
      # The sources of the sites (modules/dev/consumer.nix): a run reads the built site.
      siteSources = fileset.unions [
        ../../tests/consumer
        ../../tests/consumers
      ];
      specs = fileset.difference (fileset.fileFilter (
        f: lib.hasSuffix ".spec.ts" f.name
      ) tests) siteSources;
      specFiles = fileset.toList specs;
      reads = text: file: lib.hasInfix text (builtins.readFile file);
      # The `testMatch` of playwright.embed.config.ts and playwright.configurations.config.ts.
      embedSpecs = builtins.filter (f: lib.hasPrefix "embed" (baseNameOf f)) specFiles;
      configurationsSpecs = [ ../../tests/configurations.spec.ts ];
      e2eSpecs = builtins.filter (f: !builtins.elem f (embedSpecs ++ configurationsSpecs)) specFiles;
      docsSpecs = [ ../../tests/recipes.spec.ts ];
      siteSpecs = builtins.filter (f: reads "E2E_CONSUMER" f || reads "E2E_FRAMEWORKS" f) e2eSpecs;
      remoteSpecs = builtins.filter (
        f: reads "packages/remote/" f && !builtins.elem f siteSpecs
      ) e2eSpecs;
      browserSpecs = builtins.filter (
        f: !builtins.elem f (siteSpecs ++ remoteSpecs ++ docsSpecs)
      ) e2eSpecs;

      # tests/ without the specs, the sites' sources, the other preparations and the goldens of
      # other checks.
      testSupport = fileset.difference tests (
        fileset.unions [
          specs
          siteSources
          ../../tests/golden/sandbox-default
          ../../tests/golden/configurations
          ../../tests/sandbox-default.ts
          ../../tests/embed-prepare.ts
          ../../tests/configurations-prepare.ts
          ../../tests/configurations-headless.ts
          # The examples of a document, for e2e-docs alone.
          ../../tests/examples.ts
        ]
      );
      helpers = fileset.toList (
        fileset.intersection testSupport (fileset.fileFilter (f: lib.hasSuffix ".ts" f.name) tests)
      );
      importClosure = import ../_lib/import-closure.nix { inherit lib; };
      # The files of packages/build that `files' import, through others too.
      buildOf = files: fileset.intersection ../../packages/build (fileset.unions (importClosure files));

      # What a preparation reads, and every run besides its specs and its configuration: the
      # framework without the remote and without the Node tools no test runs (of
      # packages/build, what the tests import), and `testSupport`.
      support = fileset.unions [
        fileSets.npm
        (fileset.difference fileSets.packages (
          fileset.unions [
            ../../packages/remote
            ../../packages/build
          ]
        ))
        # The shipped catalogues the translation tests serve and read (tests/i18n.spec.ts).
        ../../locales
        (buildOf (helpers ++ builtins.filter (f: !builtins.elem f remoteSpecs) specFiles))
        testSupport
      ];

      # A preparation: `script` writes into ./prepared, which is the output.
      prepare =
        {
          name,
          files ? [ ],
          script,
          env ? { },
        }:
        config.npmTask {
          inherit name env;
          sources = fileset.unions ([ support ] ++ files);
          script = ''
            export HOME=$TMPDIR
            ${script}
          '';
          installPhase = "cp -r prepared $out";
        };

      embedFiles = [
        ../../tests/embed-prepare.ts
        ../../tests/embed-pack
        (buildOf [ ../../tests/embed-prepare.ts ])
      ];
      e2ePrepared = prepare {
        name = "e2e-prepared";
        script = "node tests/prepare.ts $PWD/prepared/e2e";
        env.PLAYGROUND_PACKAGES = e2ePackages;
      };
      embedPrepared = prepare {
        name = "embed-prepared";
        files = embedFiles;
        script = "node tests/embed-prepare.ts $PWD/prepared";
      };
      configurationsPrepared = prepare {
        name = "configurations-prepared";
        # It runs tests/embed-prepare.ts for its embed's pages.
        files = embedFiles ++ [
          ../../tests/configurations-prepare.ts
          ../../tests/configurations-headless.ts
        ];
        script = "node tests/configurations-prepare.ts $PWD/prepared";
        env.PLAYGROUND_PACKAGES = e2ePackages;
      };

      # One check that runs Playwright: each preparation of `prepared` copied to
      # $TMPDIR/<name>, where the specs may write, `variables` exported as paths under $TMPDIR,
      # then each of `runs` as `playwright test <args>` over the specs in `files`. A failed
      # test prints its error context.
      playwright =
        {
          name,
          files,
          prepared,
          variables,
          runs,
          env ? { },
        }:
        config.npmTask {
          inherit name;
          sources = fileset.unions ([ support ] ++ files);
          script = ''
            export HOME=$TMPDIR
            ${
              lib.concatStrings (
                lib.mapAttrsToList (dir: drv: ''
                  cp -r --no-preserve=mode ${drv} "$TMPDIR/${dir}"
                '') prepared
              )
            }${
              lib.concatStrings (
                lib.mapAttrsToList (variable: path: ''
                  export ${variable}="$TMPDIR/${path}"
                '') variables
              )
            }
            # A test skipped for an input the run does not give fails it (tests/missing-inputs.ts).
            run() {
              npm run e2e -- "$@" --reporter=line,./tests/missing-inputs.ts || {
                for f in test-results/*/error-context.md; do
                  [ -e "$f" ] && { echo "== $f"; cat "$f"; }
                done
                exit 1
              }
            }
            ${lib.concatMapStrings (args: "run ${args}\n") runs}
          '';
          env = config.playwrightEnv // env;
        };

      # A check that runs playwright.config.ts over tests/prepare.ts's directories (`E2E_DIR`
      # names the first; the others are beside it).
      e2eRun =
        {
          name,
          files,
          args ? "",
          env ? { },
        }:
        playwright {
          inherit name env;
          files = files ++ [ ../../playwright.config.ts ];
          prepared.e2e = e2ePrepared;
          variables.E2E_DIR = "e2e/e2e";
          runs = [ args ];
        };

      sharded = lib.concatMap (
        browser:
        let
          shares = shards.${browser};
          count = lib.length shares;
        in
        map (
          i:
          let
            name = "e2e-${browser}-${toString i}";
          in
          lib.nameValuePair name (e2eRun {
            inherit name;
            files = browserSpecs;
            args = "--project ${browser} --shard=${toString i}/${toString count}";
            # Playwright splits by the number of tests; this gives each part its share of them.
            env.PWTEST_SHARD_WEIGHTS = lib.concatMapStringsSep ":" toString shares;
          })
        ) (lib.range 1 count)
      ) browsers;

      configurations = map (
        browser:
        let
          name = "configurations-${browser}";
        in
        lib.nameValuePair name (playwright {
          inherit name;
          files = configurationsSpecs ++ [
            ../../tests/golden/configurations
            ../../playwright.configurations.config.ts
          ];
          prepared.configurations = configurationsPrepared;
          variables.E2E_CONFIGURATIONS = "configurations";
          runs = [ "-c playwright.configurations.config.ts --project ${browser}" ];
          env.E2E_FRAMEWORKS = config.packages.frameworks-site;
        })
      ) browsers;
    in
    {
      packages.e2e-packages = e2ePackages;

      checks = {
        e2e-sites = e2eRun {
          name = "e2e-sites";
          files = siteSpecs;
          env = {
            E2E_CONSUMER = config.packages.consumer-site;
            E2E_FRAMEWORKS = config.packages.frameworks-site;
          };
        };
        e2e-docs = e2eRun {
          name = "e2e-docs";
          files = docsSpecs ++ [
            ../../tests/examples.ts
            ../../docs/examples.md
            ../../docs/playgrounds.md
            ../../docs/styling.md
          ];
        };
        # The remote's engine runs the `paidia` command: packages/build but for the repository's tools.
        e2e-remote = e2eRun {
          name = "e2e-remote";
          files = remoteSpecs ++ [ (fileset.difference fileSets.packages fileSets.repositoryTools) ];
        };

        embed = playwright {
          name = "embed";
          files = embedSpecs ++ [ ../../playwright.embed.config.ts ];
          prepared.embed = embedPrepared;
          variables.E2E_EMBED = "embed";
          runs = [ "-c playwright.embed.config.ts" ];
        };
      }
      // lib.listToAttrs (sharded ++ configurations);

      devshells.default.commands = [
        {
          category = "verify";
          name = "embed";
          help = "The one-script embed in Chromium, Firefox and WebKit (tests/embed.spec.ts)";
          command = ''
            cd "$PRJ_ROOT"
            node tests/embed-prepare.ts .cache/embed && E2E_EMBED=$PWD/.cache/embed exec playwright test -c playwright.embed.config.ts "$@"
          '';
        }
        {
          category = "verify";
          name = "e2e";
          help = "Playwright: Chromium runs every test, Firefox and WebKit the @cross-browser ones (a file, --project or --shard=i/n narrows them)";
          command = ''
            cd "$PRJ_ROOT"
            # A build that fails stops the run: the specs that need it would otherwise skip.
            [ -n "''${PLAYGROUND_PACKAGES:-}" ] || PLAYGROUND_PACKAGES=$(nix build --no-link --print-out-paths ".#e2e-packages") || exit 1
            export PLAYGROUND_PACKAGES
            [ -n "''${E2E_CONSUMER:-}" ] || E2E_CONSUMER=$(nix build --no-link --print-out-paths ".#consumer-site") || exit 1
            export E2E_CONSUMER
            [ -n "''${E2E_FRAMEWORKS:-}" ] || E2E_FRAMEWORKS=$(nix build --no-link --print-out-paths ".#frameworks-site") || exit 1
            export E2E_FRAMEWORKS
            # Ten free ports, so that runs in several workspaces never share servers.
            if [ -z "''${E2E_PORT:-}" ]; then
              for ((base = 4310; base < 5000; base += 10)); do
                for ((p = base; p < base + 10; p++)); do
                  if (exec 3<>"/dev/tcp/127.0.0.1/$p") 2>/dev/null; then continue 2; fi
                done
                E2E_PORT=$base
                break
              done
              export E2E_PORT
            fi
            echo "e2e: servers on ports $E2E_PORT to $((E2E_PORT + 9))"
            node tests/prepare.ts .cache/e2e && exec playwright test "$@"
          '';
        }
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
