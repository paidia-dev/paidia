# A consuming site, built the way one would build it (docs/plan.md D35):
# tests/consumer is an Astro site with Solid, whose package-lock.json names
# the npm packages `@paidia/core', `@paidia/astro' and `@paidia/solid' as
# `file:.paidia-core', `file:.paidia-astro' and `file:.paidia-solid' (D148). Its
# node_modules come from nixpkgs' importNpmLock, with those entries taken from
# the tarballs `npmTarballs' (`packageSourceOverrides', `lib.npmOverrides'). The check
# builds the site with the Astro integration and the echo fixture's playgrounds,
# then looks at the output.
#
#   packages.consumer-site  the built site, after `astro check'; tests/consumer.spec.ts runs it in
#                           three browsers (E2E_CONSUMER, modules/dev/e2e.nix)
#   checks.consumer         the island's static shell, the Markdown fence as
#                           <paidia-playground>, a precompute fence's outputs
#                           computed at build time, those of the Astro component
#                           with its args, the CSP meta element, no
#                           style attribute and no inline script on the Markdown
#                           page, the playgrounds directory at /paidia/,
#                           its header rules in _headers
#   checks.consumer-start   the configuration and the page of docs/frameworks.md ("Astro and the
#                           Markdown plugins"), built as they stand, as `.md` and as `.mdx`, and for
#                           a host with no headers; then that `mistakes: "error"` fails a site whose
#                           collection Astro rendered before (D214)
#   checks.consumer-course  the configuration and the page of docs/course.md, for its two hosts
#   checks.consumer-playgrounds-site
#                           `lib.checkSite` on the output (D68)
#
#   packages.frameworks-site, checks.frameworks (D87, D89)
#                           the wrappers on server-rendered, hydrated pages, each under its
#                           own strict policy: tests/consumers/vite (React, Preact, Vue,
#                           Svelte and Solid; packages.frameworks-vite-site) and tests/consumers/angular
#                           (packages.angular-site: Angular's build, which prerenders), joined
#                           in one directory; the locks are made like the Astro site's;
#                           tests/frameworks.spec.ts runs them (E2E_FRAMEWORKS); the Vite site
#                           also has /ext/, a third party's control, feature and item view on a
#                           strict page (tests/ext.spec.ts, D124), and /bundle/, /two-copies/ and
#                           /tag-and-wrapper/, the pages of one kernel (tests/dist.spec.ts, D135)
#
# To change a site's dependencies, or to take a new build of the npm packages into its lock, in
# tests/consumer (or tests/consumers/<name>):
#
#   1. link each package the lock names, and those they depend on, to `.paidia-<name>':
#      `nix build .#npm-core --out-link .paidia-core', and so for `npm-protocol', `npm-worker'
#      and the site's framework packages (`npm-react', `npm-astro', …);
#   2. run `npm install --install-links=false': it reads the linked packages again (a plain
#      `npm install' keeps the lock's entries);
#   3. run `npm install --install-links=true': it writes each entry back as a copy named
#      `file:.paidia-<name>', which `packageSourceOverrides' replaces. The `.npmrc' sets
#      `package-lock-only', so both write the lock alone;
#   4. remove the links, and check with `npm ls --package-lock-only --install-links=true': the
#      lock holds one `node_modules/@paidia/core' and no `/nix/store' path.
{ self, ... }:
{
  perSystem =
    {
      config,
      lib,
      pkgs,
      ...
    }:
    let
      root = ../../tests/consumer;
      lockFiles = lib.fileset.toSource {
        inherit root;
        fileset = lib.fileset.unions [
          (root + "/package.json")
          (root + "/package-lock.json")
        ];
      };
      site = lib.fileset.toSource {
        inherit root;
        fileset = lib.fileset.unions [
          (root + "/package.json")
          (root + "/tsconfig.json")
          (root + "/astro.config.ts")
          (root + "/src")
        ];
      };
      nodeModules = self.lib.mkNodeModules pkgs { npmRoot = lockFiles; };

      frameworksRoot = ../../tests/consumers/vite;
      frameworksModules = self.lib.mkNodeModules pkgs {
        npmRoot = lib.fileset.toSource {
          root = frameworksRoot;
          fileset = lib.fileset.unions [
            (frameworksRoot + "/package.json")
            (frameworksRoot + "/package-lock.json")
          ];
        };
      };
      frameworksSite = lib.fileset.toSource {
        root = frameworksRoot;
        fileset = lib.fileset.unions [
          (frameworksRoot + "/package.json")
          (frameworksRoot + "/tsconfig.json")
          (frameworksRoot + "/tsconfig.svelte.json")
          (frameworksRoot + "/build.ts")
          (frameworksRoot + "/src")
        ];
      };
      angularRoot = ../../tests/consumers/angular;
      angularModules = self.lib.mkNodeModules pkgs {
        npmRoot = lib.fileset.toSource {
          root = angularRoot;
          fileset = lib.fileset.unions [
            (angularRoot + "/package.json")
            (angularRoot + "/package-lock.json")
          ];
        };
      };
      angularSource = lib.fileset.toSource {
        root = angularRoot;
        fileset = lib.fileset.unions [
          (angularRoot + "/package.json")
          (angularRoot + "/angular.json")
          (angularRoot + "/tsconfig.json")
          (angularRoot + "/tsconfig.app.json")
          (angularRoot + "/src")
        ];
      };
      playgrounds = self.lib.mkPlaygrounds pkgs {
        packages = [ config.packages.echo ];
      };
      # With the hostile package of the escape tables, which tests/dist.spec.ts runs on bundled
      # pages, and the package that asks the reader for a line, which the Angular page answers.
      frameworksPlaygrounds = self.lib.mkPlaygrounds pkgs {
        packages = [
          config.packages.echo
          (self.lib.mkLanguage pkgs {
            id = "escape";
            src = ../../tests/packages/escape;
            source = lib.importJSON ../../tests/packages/escape/source.json;
          })
          (self.lib.mkLanguage pkgs {
            id = "degrade";
            src = ../../tests/packages/degrade;
            source = lib.importJSON ../../tests/packages/degrade/source.json;
          })
        ];
      };
    in
    {
      packages.consumer-site =
        pkgs.runCommand "consumer-site" { nativeBuildInputs = [ config.nodejs ]; }
          ''
            cp -r ${site} site
            chmod -R u+w site
            cd site
            # A real directory with one link per entry: Astro writes its caches into it.
            mkdir node_modules
            ln -s ${nodeModules}/node_modules/* node_modules/
            export HOME=$TMPDIR ASTRO_TELEMETRY_DISABLED=1
            # The integration's types must fit Astro's, as a site's typecheck sees them.
            PLAYGROUNDS_DIR=${playgrounds} node node_modules/astro/bin/astro.mjs check
            PLAYGROUNDS_DIR=${playgrounds} node node_modules/astro/bin/astro.mjs build
            cp -r dist $out
          '';

      # The site, as Cloudflare would serve it: the frames' policies, the meta policy's sources.
      checks.consumer-playgrounds-site = self.lib.checkSite pkgs {
        site = config.packages.consumer-site;
        base = "/paidia/";
      };

      checks.consumer-start =
        pkgs.runCommand "check-consumer-start" { nativeBuildInputs = [ config.nodejs ]; }
          ''
            cp ${lockFiles}/package.json .
            mkdir -p node_modules src/pages
            ln -s ${nodeModules}/node_modules/* node_modules/
            ln -s ${playgrounds} playgrounds
            export HOME=$TMPDIR ASTRO_TELEMETRY_DISABLED=1
            # Each block from its first line to its end; only the language is another, the echo fixture's.
            docs=${../../docs/frameworks.md}
            sed -n '/^\/\/ astro\.config\.ts$/,/^```$/p' $docs | sed '$d' > astro.config.ts
            sed -n '/^# Doubling$/,/^````$/p' $docs | sed '$d; s/^```python/```echo/' > src/pages/index.md
            cp src/pages/index.md src/pages/other.mdx
            astro() { node node_modules/astro/bin/astro.mjs build 2>&1 | tee log; }
            build() {
              astro
              grep -q "added to security.csp, for the playgrounds: frame-src 'self'" log
              grep -q '<paidia-playground' dist/index.html
              grep -q '<paidia-playground' dist/other/index.html
            }
            build
            [ -f dist/_headers ]
            rm -r dist
            sed -i 's|base: "/paidia/"|&, host: "none"|' astro.config.ts
            build
            [ ! -e dist/_headers ]
            # Astro keeps a collection's rendered entries from one build to the next.
            mkdir src/content
            printf '```echo playground reodonly\necho 1\n```\n' > src/content/a.md
            cat > src/content.config.ts <<'END'
            import { defineCollection } from "astro:content";
            import { glob } from "astro/loaders";
            export const collections = {
              notes: defineCollection({ loader: glob({ pattern: "*.md", base: "src/content" }) }),
            };
            END
            build
            grep -q 'a.md: "reodonly" is no word' log
            sed -i 's|host: "none"|&, mistakes: "error"|' astro.config.ts
            if astro; then echo "a mistake in a rendered entry passed" >&2; exit 1; fi
            grep -q 'a.md: "reodonly" is no word' log
            touch $out
          '';

      checks.consumer-course =
        pkgs.runCommand "check-consumer-course" { nativeBuildInputs = [ config.nodejs ]; }
          ''
            mkdir -p node_modules src/pages
            ln -s ${nodeModules}/node_modules/* node_modules/
            ln -s ${playgrounds} playgrounds
            echo '{ "type": "module" }' > package.json
            export HOME=$TMPDIR ASTRO_TELEMETRY_DISABLED=1
            docs=${../../docs/course.md}
            sed -n '/^\/\/ astro\.config\.mjs$/,/^```$/p' $docs | sed '$d' > astro.config.mjs
            # The page's languages are the echo fixture, whose test is a text that the program must hold.
            sed -n '/^# Functions$/,/^````$/p' $docs | sed '$d
              s/^```\(python\|javascript\) /```echo /
              /^```echo tests$/,/^```$/{/^```/!d}
              /^```echo tests$/a return x + x' > src/pages/index.md
            build() { node node_modules/astro/bin/astro.mjs build 2>&1 | tee log; }
            build
            grep -q 'verified for cloudflare' log
            [ -f dist/_headers ]
            [ "$(grep -o '<paidia-playground' dist/index.html | wc -l)" = 4 ]
            grep -q '<paidia-tabs label="Language" sync="language"' dist/index.html
            grep -q '<template data-outputs>' dist/index.html
            grep -q '<template data-solution>' dist/index.html
            # A course below the top of a host that sends no headers.
            rm -r dist
            sed -i 's|host: "cloudflare"|host: "none"|; s|^export default defineConfig({|&\n  base: "/course",|' astro.config.mjs
            build
            grep -q 'verified for none' log
            [ ! -e dist/_headers ]
            grep -q 'src="/course/paidia/element/define.js"' dist/index.html
            # A solution that fails its test fails the build.
            sed -i 's/^return x + x$/return x + 1/' src/pages/index.md
            if build; then echo "a solution that fails its test passed" >&2; exit 1; fi
            grep -q 'its solution: check: fails 1 of 1 checks' log
            touch $out
          '';

      checks.consumer = pkgs.runCommand "check-consumer" { } ''
        site=${config.packages.consumer-site}
        fail() { echo "consumer: $*" >&2; exit 1; }
        grep -q '<paidia-playground' $site/index.html || fail "no playground element in the island's page"
        grep -q 'island' $site/index.html || fail "the island's code is not in the page"
        grep -q '<paidia-playground' $site/fence/index.html || fail "the fence did not become <paidia-playground>"
        grep -q '<template data-outputs>' $site/fence/index.html || fail "the precompute fence got no outputs at build time"
        grep -q 'content-security-policy' $site/index.html || fail "no CSP meta element"
        grep -q 'ECHO THREE' $site/settings/index.html || fail "the output of the Astro component is not of its args"
        grep -q 'file lib.echo: 3' $site/settings/index.html || fail "the output of the Astro component is not of its files"
        [ -f $site/paidia/index.json ] || fail "no playgrounds directory at /paidia/"
        grep -q 'frame-ancestors' $site/_headers || fail "no header rules in _headers"
        # The island's page has Astro's hashed inline script and style; the Markdown page has none.
        if grep -l ' style=' $site/index.html $site/fence/index.html; then
          fail "a style attribute, which the policy refuses"
        fi
        if grep -l '<script>\|<style' $site/fence/index.html; then
          fail "an inline script or style element on the Markdown page"
        fi
        touch $out
      '';

      # The React, Preact, Vue and Svelte wrappers (D87, D89), as a project uses them: a Vite build
      # whose pages Node renders on the server. Next.js is not used: see D87 for why.
      packages.frameworks-vite-site =
        pkgs.runCommand "frameworks-vite-site" { nativeBuildInputs = [ config.nodejs ]; }
          ''
            cp -r ${frameworksSite} site
            chmod -R u+w site
            cd site
            mkdir node_modules
            ln -s ${frameworksModules}/node_modules/* node_modules/
            export HOME=$TMPDIR
            # The languages for a bundle that a page takes from a disk (src/offline).
            node node_modules/@paidia/core/dist/build/cli.js pack --module .paidia-pack ${frameworksPlaygrounds}
            # The wrappers' types, as a site's type check sees them (Vue's templates and Svelte's
            # components have their own checkers).
            node node_modules/vue-tsc/bin/vue-tsc.js -p tsconfig.json
            node node_modules/svelte-check/bin/svelte-check --tsconfig tsconfig.svelte.json --fail-on-warnings
            PLAYGROUNDS_DIR=${frameworksPlaygrounds} node build.ts $out
          '';

      # Angular (D89): its own build, which compiles the templates ahead of time and prerenders
      # the page with its server renderer; the elements are used bare, with the package's signals.
      packages.angular-site = pkgs.runCommand "angular-site" { nativeBuildInputs = [ config.nodejs ]; } ''
        cp -r ${angularSource} site
        chmod -R u+w site
        cd site
        mkdir node_modules
        ln -s ${angularModules}/node_modules/* node_modules/
        export HOME=$TMPDIR CI=1 NG_CLI_ANALYTICS=false
        node node_modules/@angular/cli/bin/ng.js build site --stats-json
        cp -r dist/browser $out
        # What each chunk is made of, for the size configuration (tests/configurations.spec.ts).
        cp dist/browser-stats.json $out/stats.json
      '';

      # The same Angular page with a site's item view (D124), a project of its own in the same
      # source: the size configuration measures the page above, which registers nothing.
      packages.angular-views-site =
        pkgs.runCommand "angular-views-site" { nativeBuildInputs = [ config.nodejs ]; }
          ''
            cp -r ${angularSource} site
            chmod -R u+w site
            cd site
            mkdir node_modules
            ln -s ${angularModules}/node_modules/* node_modules/
            export HOME=$TMPDIR CI=1 NG_CLI_ANALYTICS=false
            node node_modules/@angular/cli/bin/ng.js build site-views
            cp -r dist-views/browser $out
          '';

      # Every wrapper's page in one directory, served by tests/frameworks.spec.ts (E2E_FRAMEWORKS):
      # /react/, /preact/, /vue/, /svelte/, /solid/, /angular/ and /ext/, each with a twin
      # /<name>-views/ that has a site's item view, and the playgrounds at /paidia/.
      packages.frameworks-site = pkgs.runCommand "frameworks-site" { } ''
        cp -r ${config.packages.frameworks-vite-site} $out
        chmod -R u+w $out
        cp -r ${config.packages.angular-site} $out/angular
        cp -r ${config.packages.angular-views-site} $out/angular-views
      '';

      checks.frameworks = pkgs.runCommand "check-frameworks" { } ''
        site=${config.packages.frameworks-site}
        fail() { echo "frameworks: $*" >&2; exit 1; }
        for page in react preact vue svelte solid angular react-views preact-views vue-views svelte-views solid-views angular-views; do
          html=$site/$page/index.html
          grep -q '<paidia-playground ' $html || fail "$page: no element in the server's HTML"
          grep -q 'language-echo' $html || fail "$page: the code is not in the server's HTML"
          grep -qi 'content-security-policy' $html || fail "$page: no policy"
          if grep -q ' style=' $html; then fail "$page: a style attribute, which the policy refuses"; fi
          # The setup and the examples are properties the wrapper sets, never markup of its own. The
          # one template allowed is the file that the page svelte-views itself writes as a child.
          own=0
          if [ $page = svelte-views ]; then own=1; fi
          all=$(grep -o '<template' $html | wc -l || true)
          named=$(grep -o '<template data-file="lib.echo">' $html | wc -l || true)
          if [ "$all" -ne $own ] || [ "$named" -ne $own ]; then fail "$page: a template child"; fi
          if [ $page = solid ] || [ $page = solid-views ]; then
            # Solid's server rendering leaves its hydration script to the page, admitted by hash.
            grep -q "script-src 'self' 'sha256-" $html || fail "$page: the hydration script has no hash"
          elif grep -q '<script>' $html; then
            fail "$page: an inline script, which the policy refuses"
          fi
        done
        [ -f $site/paidia/index.json ] || fail "no playgrounds directory"
        # A site's bundler made these scripts: none may name what would give a frame the page's origin.
        [ -f $site/assets/bundle-client.js ] || fail "no scripts in assets/"
        if grep -rl --include='*.js' 'allow-same-origin' $site; then
          fail "a script names allow-same-origin"
        fi
        touch $out
      '';
    };
}
