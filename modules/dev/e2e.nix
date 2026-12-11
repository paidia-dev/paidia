# The browser tests (tests/*.spec.ts, on the echo fixture, the test packages and the
# TypeScript and Rust templates; the native one runs on a remote only, D99) in Chromium (every
# test) and Firefox and WebKit (the tests tagged `@cross-browser`) from nixpkgs (playwright.nix):
#
#   checks.e2e         tests/prepare.ts builds the frames, the test packages,
#                      the built template packages and the harness page;
#                      Playwright serves them twice (full headers, none),
#                      and one build per switch lowered (`<out>-network`,
#                      `<out>-renderers`, D119) twice more each (`<out>-autorun`, D123, once), beside a CORS
#                      server (tests/cors-server.ts) that the listed origin
#                      points at (D105), and
#                      checks that a package runs contained, that a hostile
#                      one cannot get out, the editor, the elements, and each
#                      template package.
#   checks.embed       The one-script embed from two local origins, as a page
#                      uses a CDN (docs/plan.md D88): tests/embed-prepare.ts builds
#                      the elements, the embed, the frames and two languages as
#                      npm packages; tests/embed.spec.ts runs the hash chain, the
#                      tampered files and the escape tests for each frame form.
#   checks.trusted-types  A page that enforces Trusted Types (docs/plan.md D122) runs
#                      the elements, the editor, Vim, a graph and a server's Markdown
#                      with no violation, and the loader makes its script elements
#                      under its policy: tests/trusted-types.spec.ts and the one
#                      test of tests/embed.spec.ts that names it, in three browsers
#                      (a browser without Trusted Types skips them, with its reason).
#   packages.e2e-packages
#                      The built template packages the tests use, one
#                      directory each (PLAYGROUND_PACKAGES for prepare.ts).
#
# The dev shell's `e2e' runs the same against .cache/e2e; it builds the
# template packages first (a minute, once), unless PLAYGROUND_PACKAGES is set,
# and serves on the first ten free ports from 4310 unless E2E_PORT is set.
{
  perSystem =
    {
      config,
      lib,
      pkgs,
      ...
    }:
    let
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
    in
    {
      packages.e2e-packages = e2ePackages;

      checks.e2e = config.npmTask {
        name = "e2e";
        sources = lib.fileset.unions [
          config.fileSets.npm
          config.fileSets.packages
          ../../packages/conformance/fixtures
          ../../tests
          ../../playwright.config.ts
        ];
        script = ''
          export HOME=$TMPDIR
          node tests/prepare.ts $TMPDIR/e2e
          E2E_DIR=$TMPDIR/e2e npm run e2e -- --reporter=line || {
            for f in test-results/*/error-context.md; do
              [ -e "$f" ] && { echo "== $f"; cat "$f"; }
            done
            exit 1
          }
        '';
        env = config.playwrightEnv // {
          PLAYGROUND_PACKAGES = config.packages.e2e-packages;
          E2E_CONSUMER = config.packages.consumer-site;
          E2E_FRAMEWORKS = config.packages.frameworks-site;
        };
      };

      checks.embed = config.npmTask {
        name = "embed";
        sources = lib.fileset.unions [
          config.fileSets.npm
          config.fileSets.packages
          ../../packages/conformance/fixtures
          ../../tests
          ../../playwright.embed.config.ts
        ];
        script = ''
          export HOME=$TMPDIR
          node tests/embed-prepare.ts $TMPDIR/embed
          E2E_EMBED=$TMPDIR/embed npx playwright test -c playwright.embed.config.ts --reporter=line
        '';
        env = config.playwrightEnv;
      };

      checks.trusted-types = config.npmTask {
        name = "trusted-types";
        sources = lib.fileset.unions [
          config.fileSets.npm
          config.fileSets.packages
          ../../packages/conformance/fixtures
          ../../tests
          ../../playwright.config.ts
          ../../playwright.embed.config.ts
        ];
        script = ''
          export HOME=$TMPDIR
          node tests/prepare.ts $TMPDIR/e2e
          E2E_DIR=$TMPDIR/e2e npx playwright test tests/trusted-types.spec.ts --reporter=line
          node tests/embed-prepare.ts $TMPDIR/embed
          E2E_EMBED=$TMPDIR/embed npx playwright test -c playwright.embed.config.ts \
            -g "enforces Trusted Types" --reporter=line
        '';
        env = config.playwrightEnv;
      };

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
          help = "Playwright: Chromium runs every test, Firefox and WebKit the @cross-browser ones (a file or --project narrows them)";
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
      ];
    };
}
