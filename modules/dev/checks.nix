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
#   lint        biome lint, from biome.json
#   deadnix     no unused nix bindings or arguments
#   packages    every package of the flake builds: `nix flake check' only evaluates
#               `packages'
#   doc-paths   every path in backticks in AGENTS.md, README.md, CONTRIBUTING.md, SECURITY.md,
#               docs/*.md and .claude/rules/*.md is a tracked one, or is in the
#               list of packages/build/doc-paths.ts, and every relative link there
#               leads to a tracked file and to a heading of it (D144)
#   reuse       reuse lint: REUSE 3.3 compliance (REUSE.toml, LICENSES/)
#   dependency-licences   every package a published npm package depends on, through
#               the lock, is under a licence of the list for what ships, the remote's
#               also the GPL-compatible ones, and every package their code imports is
#               declared (packages/build/dependency-licences.ts)
#   lock-sources   every npm and Cargo lock of the repository takes each package from
#               its registry, under its own name and with a hash (packages/build/lock-sources.ts)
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
#   host-configs   `nginx -t', `caddy validate' and `httpd -t' on the blocks of docs/hosts.md as
#               the page prints them, and on the files packages/headers renders for the three
#               (its golden files), each inside the smallest server block (D102); the page's deploy
#               steps, where the rules must come before the index; and the rows of
#               packages/headers/golden/literal/ served by each on loopback: each sends every
#               value as it is, under a base with a `%` escape (D75); and the rendered files
#               served beside a site's own headers: at a path of each rule the rule's
#               headers, once, and none of the site's that the rule takes away (D190); and by
#               each on a site that runs PHP, a package's `.php' file as the file it is, by Apache at
#               a second address of the folder too, by Caddy however its address is spelled; and by
#               Caddy with the guide's lines, no file to a reader that the site keeps out, on a site
#               whose parts are `handle's and whose matcher has a path, and the files of a directory
#               that lies elsewhere (D218)
#   workflows   actionlint (with shellcheck) and zizmor (offline, the pedantic persona) over
#               .github/workflows/: no finding, or one suppressed in place with its reason (D102)
#
# Elsewhere: claude-hooks (claude-hooks.nix), the browser tests (e2e-*, embed and
# configurations-*, e2e.nix),
# consumer and frameworks (consumer.nix), npm (npm.nix), remote-vm
# (remote-vm.nix, needs kvm), playgrounds, playgrounds-nested, flake-module,
# flake-module-names and flake-module-merge (playgrounds.nix),
# echo-conformance (language-lib.nix), and the templates' own
# (modules/templates/templates.nix). The languages' checks, D1's among them (no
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
        # The framework's own texts, which the elements' build puts beside them (D235).
        ../../LICENSE-MIT
        ../../LICENSE-APACHE
        # It names public names too (D150).
        ../../README.md
        # The documents: generated ones that tests hold equal to their source, the sed lines of
        # migrating.md (D102), and the pages tests read for each exported name, subpath and
        # option (D150). The index beside them is packed with the core.
        ../../docs
        ../../llms.txt
        ../../tests
        # The change fragments, which a test parses with the release notes' parser (D102).
        ../../changes
        # The templates: the grammars, which the highlighter's token-equality test reads (D112), the
        # one that runs on a remote only, for the exercise harness's test (D99), and the versions in
        # their npm locks (D212).
        ../../templates
        # The lint rules, which a test runs on files of its own (D132).
        ../../biome-plugins
        ../../biome.json
        ../../vitest.config.ts
        ../../playwright.config.ts
        # It is packed with the worker library, and a test reads its links (D150).
        ../../.claude/skills/new-language/SKILL.md
        # The release workflow, which a test holds to the table of npm packages (D148).
        ../../.github/workflows/release.yml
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
            node packages/element/build.ts dist/cdn graph.json
            node packages/build/npm-mapped.ts dist/cdn
            cp -r packages/themes/css dist/themes
            node packages/element/embed-build.ts dist frames
            node packages/element/sizes.ts dist/cdn --check graph.json
          '';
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
          config.npmTarballs.protocol
          config.npmTarballs.worker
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
        # licence of .claude/rules/licences.md's list for what ships, and what their code
        # imports is declared (docs/plan.md D73).
        dependency-licences = config.npmTask {
          name = "dependency-licences";
          sources = lib.fileset.unions [
            fileSets.npm
            ../../packages/build/dependency-licences.ts
            ../../packages/build/npm-common.ts
            ../../packages/element/syntax-tree.ts
          ];
          script = "node packages/build/dependency-licences.ts ${config.packages.npm-tarballs} package-lock.json";
        };

        # Every lock, found by name: where each entry fetches from (docs/plan.md D102).
        lock-sources = pkgs.runCommand "check-lock-sources" { nativeBuildInputs = [ config.nodejs ]; } ''
          node ${../../packages/build/lock-sources.ts} ${
            lib.fileset.toSource {
              root = ../../.;
              fileset = lib.fileset.fileFilter (
                f:
                lib.any (name: lib.hasSuffix name f.name) [
                  "package-lock.json"
                  "npm-shrinkwrap.json"
                  "Cargo.lock"
                ]
              ) ../../.;
            }
          }
          touch $out
        '';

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

        # What docs/hosts.md tells an operator to paste, and what `paidia headers' writes, is
        # configuration each server accepts (docs/plan.md D102).
        host-configs =
          pkgs.runCommand "check-host-configs"
            {
              nativeBuildInputs = [
                pkgs.apacheHttpd
                pkgs.caddy
                pkgs.curl
                pkgs.nginx
                pkgs.rsync
              ];
            }
            ''
              src=${
                lib.fileset.toSource {
                  root = ../../.;
                  fileset = lib.fileset.unions [
                    ../../docs/hosts.md
                    ../../packages/headers/golden
                  ];
                }
              }
              export HOME=$TMPDIR XDG_DATA_HOME=$TMPDIR XDG_CONFIG_HOME=$TMPDIR
              # The block <n> of <count> of a language in docs/hosts.md, for a site in $PWD/site.
              fence() {
                [ "$(grep -c '^```'"$1"'$' $src/docs/hosts.md)" = "$3" ] || { echo "docs/hosts.md: not $3 $1 blocks" >&2; exit 1; }
                awk -v lang="$1" -v want="$2" '$0 == "```" lang { n++; on = n == want; next } $0 == "```" { on = 0 } on' \
                  $src/docs/hosts.md | sed "s,/srv/site,$PWD/site,g" > "$4"
                [ -s "$4" ]
              }
              golden=$src/packages/headers/golden
              mkdir -p site/paidia/headers
              cp $golden/nginx.conf $golden/Caddyfile site/paidia/headers/
              fence nginx 1 2 site-block.conf
              fence nginx 2 2 proxy.conf
              fence caddyfile 1 4 site-block.caddy
              fence caddyfile 2 4 closed.caddy
              fence caddyfile 3 4 elsewhere.caddy
              fence caddyfile 4 4 proxy.caddy
              fence apache 1 1 site-block.httpd
              # The steps of "Deploying", for a first and a second version: at the reload the new rules
              # and hashed files are live, and no index that needs them before.
              awk '/^## / { on = $0 == "## Deploying" } $0 == "```" { code = 0 } on && code; $0 == "```sh" { code = 1 }' \
                $src/docs/hosts.md | sed "s,example.org:/srv/site,$PWD/deployed," > deploy.sh
              ssh() {
                for file in headers/nginx.conf frame/$version.html; do cmp {dist,deployed}/paidia/$file || return 1; done
                ! cmp -s {dist,deployed}/paidia/index.json && touch reloaded-$version
              }
              mkdir deployed
              for version in one two; do
                rm -rf dist && mkdir -p dist/paidia/{frame,headers}
                printf '/headers/nginx.conf\n/index.json\n' > dist/paidia/fixed-names.txt
                for file in index.json headers/nginx.conf frame/$version.html; do echo $version > dist/paidia/$file; done
                . ./deploy.sh
                [ -e reloaded-$version ]
                cmp {dist,deployed}/paidia/index.json
              done
              [ -e deployed/paidia/frame/one.html ]
              mkdir -p nginx/logs
              for part in proxy.conf $golden/nginx.conf $golden/nginx-precompressed.conf; do
                printf 'pid %s/nginx.pid;\nerror_log stderr;\nevents {}\nhttp {\n  access_log off;\n  client_body_temp_path %s/t;\n  proxy_temp_path %s/t;\n  fastcgi_temp_path %s/t;\n  uwsgi_temp_path %s/t;\n  scgi_temp_path %s/t;\n  server {\n    listen 8080;\n    root %s;\n    include %s;\n  }\n}\n' \
                  "$PWD" "$PWD" "$PWD" "$PWD" "$PWD" "$PWD" "$PWD" "$(realpath "$part")" > nginx.conf
                nginx -t -p "$PWD/nginx" -c "$PWD/nginx.conf"
              done
              sed "/^  server {/,/^  }/d; \$d" nginx.conf > site.nginx
              { cat site.nginx site-block.conf; echo '}'; } > nginx.conf
              nginx -t -p "$PWD/nginx" -c "$PWD/nginx.conf"
              caddy validate --config site-block.caddy --adapter caddyfile
              for part in proxy.caddy $golden/Caddyfile $golden/Caddyfile-precompressed; do
                { echo ':8080 {'; cat "$part"; echo '}'; } > Caddyfile
                caddy validate --config Caddyfile --adapter caddyfile
              done
              # The literal rows: what each server sends at a path the rule covers.
              lit=$src/packages/headers/golden/literal
              mkdir -p www/café/lit t && echo x > www/café/lit/x
              # The rendered files beside a site's own headers, one of each kind a rule sets or detaches.
              printf 'add_header %s always;\n' "Content-Security-Policy \"default-src 'self'\"" \
                'Cross-Origin-Resource-Policy same-site' 'Cross-Origin-Embedder-Policy require-corp' \
                'Document-Isolation-Policy isolate-and-require-corp' 'Cache-Control no-store' > site.conf
              # As a site sets up PHP, with no PHP behind it (Caddy and Apache: below).
              echo 'location ~ \.php$ { return 503; }' >> site.conf
              printf 'header {\n\t%s\n\t%s\n\t%s\n\t%s\n\t%s\n}\n' "Content-Security-Policy \"default-src 'self'\"" \
                'Cross-Origin-Resource-Policy same-site' 'Cross-Origin-Embedder-Policy require-corp' \
                'Document-Isolation-Policy isolate-and-require-corp' 'Cache-Control no-store' > site.caddy
              printf 'pid %s/nginx.pid;\nerror_log stderr;\ndaemon off;\nevents {}\nhttp {\n  access_log off;\n  client_body_temp_path %s/t;\n  proxy_temp_path %s/t;\n  fastcgi_temp_path %s/t;\n  uwsgi_temp_path %s/t;\n  scgi_temp_path %s/t;\n  server {\n    listen 127.0.0.1:8081;\n    root %s/www;\n    include %s/nginx.conf;\n  }\n  server {\n    listen 127.0.0.1:8083;\n    root %s/www;\n    include %s/site.conf;\n    include %s/nginx.conf;\n  }\n}\n' \
                "$PWD" "$PWD" "$PWD" "$PWD" "$PWD" "$PWD" "$PWD" "$lit" "$PWD" "$PWD" "$golden" > literal.conf
              nginx -T -p "$PWD/nginx" -c "$PWD/literal.conf" > /dev/null
              nginx -p "$PWD/nginx" -c "$PWD/literal.conf" & nginx=$!
              printf '{\n\tadmin off\n\tauto_https off\n}\nhttp://127.0.0.1:8082 {\n\troot * %s/www\n\timport %s/Caddyfile\n\tfile_server\n}\nhttp://127.0.0.1:8084 {\n\troot * %s/www\n\timport %s/site.caddy\n\tphp_fastcgi 127.0.0.1:9\n\timport %s/Caddyfile\n\tfile_server\n}\n' \
                "$PWD" "$lit" "$PWD" "$PWD" "$golden" > Literal.caddy
              # The guide's lines for a site that keeps readers out (8087 this reader, 8088 not), and for a
              # directory that is not under the site's root (8089), also of a site that keeps this reader out
              # by the folder's path (8090). The first two sites have what Caddy asks after the rule: a
              # matcher with a shorter path, and a `handle' for each part, the last for all paths.
              sed 's,^@denied \(.*\)$,@denied {\n\tpath /*\n\t\1\n},' closed.caddy > closed-path.caddy
              ! cmp -s closed.caddy closed-path.caddy
              sed 's,10\.0\.0\.0/8,127.0.0.0/8,' closed-path.caddy > open.caddy
              ! cmp -s closed-path.caddy open.caddy
              mkdir www/public && echo x > www/public/x
              sed "s,/srv/playgrounds/headers/Caddyfile,$golden/Caddyfile,; s,/srv/playgrounds,$PWD/www/paidia," \
                elsewhere.caddy > elsewhere-here.caddy
              grep -q "$PWD/www/paidia" elsewhere-here.caddy
              sed 's,# First what keeps readers out.*,abort /paidia/*,' elsewhere-here.caddy > elsewhere-closed.caddy
              ! cmp -s elsewhere-here.caddy elsewhere-closed.caddy
              printf 'http://127.0.0.1:%s {\n\troot * %s\n\thandle /public/* {\n\t\tfile_server\n\t}\n\thandle {\n\t\trespond 403\n\t}\n\timport %s\n}\n' \
                8087 "$PWD/www" "$PWD/closed-path.caddy" 8088 "$PWD/www" "$PWD/open.caddy" >> Literal.caddy
              printf 'http://127.0.0.1:%s {\n\troot * %s\n\timport %s\n\tfile_server\n}\n' \
                8089 "$PWD/t" "$PWD/elsewhere-here.caddy" 8090 "$PWD/t" "$PWD/elsewhere-closed.caddy" >> Literal.caddy
              caddy adapt --config Literal.caddy --adapter caddyfile > /dev/null
              caddy run --config Literal.caddy --adapter caddyfile 2> caddy.log & caddy=$!
              # Apache reads the files as each directory's .htaccess, under the block of docs/hosts.md
              # (8085 the literal rows, 8086 beside a site's headers in both of its tables, where the
              # folder has a second address, /~me/).
              cp -r www www-literal
              cp $lit/htaccess www-literal/.htaccess
              mkdir www/paidia && cp $golden/htaccess www/paidia/.htaccess
              {
                printf 'ServerRoot "%s"\nServerName localhost\nPidFile %s/httpd.pid\nDefaultRuntimeDir %s\nErrorLog /dev/stderr\n' \
                  ${pkgs.apacheHttpd} "$PWD" "$PWD"
                for module in mpm_event unixd authz_core headers filter deflate proxy proxy_fcgi alias; do
                  echo "LoadModule ''${module}_module modules/mod_$module.so"
                done
                sed "s,$PWD/site,$PWD/www-literal," site-block.httpd
                sed "s,$PWD/site,$PWD/www," site-block.httpd
                printf 'Listen 127.0.0.1:8085\n<VirtualHost 127.0.0.1:8085>\nDocumentRoot %s/www-literal\n</VirtualHost>\n' "$PWD"
                printf 'Listen 127.0.0.1:8086\n<VirtualHost 127.0.0.1:8086>\nDocumentRoot %s/www\n' "$PWD"
                printf 'Header %s\n' 'set Cross-Origin-Resource-Policy same-site' \
                  'always set Cross-Origin-Embedder-Policy require-corp' \
                  'set Document-Isolation-Policy isolate-and-require-corp' 'set Cache-Control no-store'
                printf 'Alias "/~me" "%s/www"\n' "$PWD"
                printf '<FilesMatch "\\.php$">\n<If "-f %%{REQUEST_FILENAME}">\n  SetHandler "proxy:fcgi://127.0.0.1:9"\n</If>\n</FilesMatch>\n'
                echo '</VirtualHost>'
              } > httpd.conf
              httpd -t -f "$PWD/httpd.conf"
              httpd -DFOREGROUND -f "$PWD/httpd.conf" & httpd=$!
              for port in 8081 8082 8085; do
                curl -sSf -I --retry 20 --retry-connrefused --retry-delay 1 \
                  "http://127.0.0.1:$port/caf%C3%A9/lit/x" | tr -d '\r' > "sent-$port"
              done
              fail=0
              grep '^/' $golden/_headers > patterns
              while IFS= read -r pattern; do
                path=''${pattern/\*/x}
                mkdir -p "www$(dirname "$path")" && echo x > "www$path"
                awk -v p="$pattern" '/^\// { on = $0 == p; next } on { print substr($0, 3) }' $golden/_headers > rule
                # The neutral values stand in for a detach on Netlify; these servers send neither.
                grep -vx -e '!.*' -e 'Cross-Origin-Embedder-Policy: unsafe-none' -e 'Document-Isolation-Policy: none' \
                  rule | sort > want
                sed 's/^! //; s/:.*//; s/$/: /' rule | sort -u > names
                for port in 8083 8084 8086; do
                  curl -sSf -I "http://127.0.0.1:$port$path" | tr -d '\r' | grep -iFf names | sort > sent
                  diff want sent || { echo "port $port at $path does not send the rule's headers alone" >&2; fail=1; }
                done
              done < patterns
              [ -s patterns ]
              # A site that runs PHP hands its own file to PHP, and sends a package's file of such a
              # name as it is: nginx and Caddy by the rules, Apache by its .htaccess, also at the folder's
              # second address.
              echo '<?php echo "ran";' > www/site.php
              for at in 8083 8084 8086 8086/~me; do
                curl -s -o /dev/null -w '%{http_code}\n' "http://127.0.0.1:$at/site.php" | grep -qx '50[23]'
                for path in /paidia/packages/echo.0123456789ab/examples/hello.php /paidia/blobs/0123.php; do
                  mkdir -p "www$(dirname "$path")" && cp www/site.php "www$path"
                  curl -sS "http://127.0.0.1:$at$path" | cmp - www/site.php ||
                    { echo "$at does not send $path as the file it is" >&2; fail=1; }
                done
              done
              # However the address is spelled, Caddy's rule matches it.
              for path in /paidia%2fblobs/0123.php /%70aidia/blobs/0123%2ephp //paidia/blobs/0123.php \
                /x/%2e%2e/paidia/blobs/0123.php /index.php/../paidia/blobs/0123.php; do
                curl -sS --path-as-is "http://127.0.0.1:8084$path" | cmp - www/site.php ||
                  { echo "Caddy does not send $path as the file it is" >&2; fail=1; }
              done
              for port in 8087 8090; do
                code=0
                curl -s -o /dev/null http://127.0.0.1:$port/paidia/blobs/0123.php || code=$?
                [ "$code" = 52 ] ||
                  { echo "port $port: Caddy sends the directory to a reader that the site keeps out" >&2; fail=1; }
              done
              curl -sS http://127.0.0.1:8087/public/x | cmp - www/public/x ||
                { echo "Caddy with the guide's lines closes a part that the site leaves open" >&2; fail=1; }
              for port in 8088 8089; do
                curl -sS -D sent http://127.0.0.1:$port/paidia/blobs/0123.php | cmp - www/site.php &&
                  grep -qi '^X-Content-Type-Options: nosniff' sent ||
                  { echo "port $port does not send the directory's file with its rule's headers" >&2; fail=1; }
              done
              # A file that is missing, as for a moment in a deploy: no browser is told to keep the answer.
              for port in 8083 8084 8086; do
                for path in /paidia/blobs/gone /paidia/chunks/gone.js; do
                  curl -s -I "http://127.0.0.1:$port$path" | tr -d '\r' > gone
                  grep -q '^HTTP/[0-9.]* 404' gone && ! grep -i '^Cache-Control:.*\(immutable\|max-age=[1-9]\)' gone ||
                    { echo "port $port tells a browser to keep that $path is missing" >&2; fail=1; }
                done
              done
              kill $nginx $caddy $httpd
              for port in 8081 8082 8085; do
                while IFS= read -r line; do
                  grep -Fxq -- "$line" "sent-$port" || { echo "port $port does not send: $line" >&2; fail=1; }
                done < $lit/expected
              done
              [ $fail = 0 ]
              touch $out
            '';

        # The release workflow holds the OIDC token that publishes (docs/plan.md D102).
        workflows =
          pkgs.runCommand "check-workflows"
            {
              nativeBuildInputs = [
                pkgs.actionlint
                pkgs.shellcheck
                pkgs.zizmor
              ];
            }
            ''
              cd ${
                lib.fileset.toSource {
                  root = ../../.;
                  fileset = ../../.github/workflows;
                }
              }
              actionlint .github/workflows/*.yml
              zizmor --offline --persona=pedantic .github/workflows
              touch $out
            '';

        deadnix = pkgs.runCommand "check-deadnix" { nativeBuildInputs = [ pkgs.deadnix ]; } ''
          cd ${nixSources}
          deadnix --fail .
          touch $out
        '';
      };
    };
}
