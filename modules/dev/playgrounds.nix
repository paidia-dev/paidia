# Checks of what the root modules offer other flakes (modules/playgrounds.nix,
# consumer-lib.nix, engine-lib.nix; docs/plan.md D17, D19, D70, D72), on the
# echo fixture and the templates: the framework has no language of its own.
#
#   packages.echo           the conformance kit's echo language, as a demo
#   checks.playgrounds      a directory of echo and the TypeScript template
#                           assembles, and index.json lists each package
#   checks.playgrounds-nested   echo under a nested base, precompressed
#   checks.playgrounds-compact  with `compact' the flake module stores a package's files compressed,
#                           and a remote's engines of `languagePackages' are the site's builds (D257)
#   checks.sandbox-default  the default build's frame documents and header
#                           files are the goldens (tests/golden/sandbox-default),
#                           and no bundle names `allow-same-origin` (D105)
#   checks.playgrounds-sandbox       mkPlaygrounds { sandbox, connect } builds the frames
#                           for a network list, records the sandbox in index.json and
#                           the servers in headers.json
#   checks.playgrounds-sandbox-site  that build passes `paidia verify` (host none)
#   checks.nix-settings     mkPlaygrounds, checkSite and the flake module take what the
#                           command takes, by the same names, and a switch each of the
#                           sandbox (tests/nix-settings.ts, D217)
#   checks.playgrounds-settings   messages, titles and embedPage reach the directory, and
#                           what checkSite takes reaches `paidia verify'; with and
#                           without embedPage the directory has its licence texts (D235)
#   checks.playgrounds-remote-only   a directory of the native template, whose
#                           workers run only on a remote, passes `paidia verify`
#                           (host none): such a package has its place (D162)
#   checks.flake-module     a consumer flake that enables languages through
#                           flakeModules.default and `paidia.engines'
#                           gets the same packages, locks only nixpkgs and
#                           flake-parts (the root's two inputs), and `engine',
#                           `id' and `aliases' name languages
#   checks.flake-module-own-language   a flake that builds a language and shows it, in one
#                           `perSystem'
#   checks.flake-module-merge   two modules' engine arguments merge
#   checks.rename-package   a renamed package keeps its files (copies) and its
#                           `languageId', and has the new id and aliases
#   checks.partition-pins   the partition's nixpkgs and flake-parts are the
#                           root's revisions (nix/inputs/flake.lock)
#   checks.all-systems-eval every system's packages, checks and dev shell
#                           evaluate to a derivation path, so that nothing
#                           reads a build's output at evaluation time on the
#                           wrong system (D4)
{
  inputs,
  lib,
  self,
  ...
}:
let
  rootLock = lib.importJSON ../../flake.lock;
  partitionLock = lib.importJSON ../../nix/inputs/flake.lock;
in
{
  perSystem =
    {
      config,
      pkgs,
      system,
      ...
    }:
    let
      importClosure = import ../_lib/import-closure.nix { inherit lib; };
      echoDir = ../../packages/conformance/fixtures/echo;
      echo = self.lib.mkLanguage pkgs {
        src = echoDir;
        source = lib.importJSON (echoDir + "/source.json");
      };

      # Engines for the consumer checks: the registry a language repository
      # fills, here with the fixture and the template.
      engines = {
        echo = self.lib.mkEngine "echo" (_: _: echo);
        lambda = self.lib.mkEngine "lambda" (_: _: config.packages.lambda-template);
      };

      # A consumer flake of this one: its own inputs are those of the root.
      consumer =
        modules:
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
            imports = [ self.flakeModules.default ] ++ modules;
            perSystem._module.args.pkgs = pkgs;
            perSystem.paidia = { inherit engines; };
          };

      # What the root's lock holds: a consumer that makes nixpkgs and
      # flake-parts follow adds only this flake's node to its own.
      rootNodes = lib.attrNames (removeAttrs rootLock.nodes [ "root" ]);

      directory = self.lib.mkPlaygrounds pkgs {
        packages = [
          echo
          config.packages.lambda-template
        ];
      };
    in
    {
      packages.echo = echo;

      checks.playgrounds = self.lib.checkPlaygrounds pkgs directory;

      # A directory built for `sandbox` (D105): index.json records it, the frames made for the
      # list are there, `element/sandbox.js` configures the same values, and `verify` passes.
      checks.playgrounds-sandbox =
        let
          lowered = self.lib.mkPlaygrounds pkgs {
            packages = [ echo ];
            connect = [ "wss://run.example.org" ];
            sandbox = {
              network = [ "https://api.example.org" ];
              renderers = "package";
            };
          };
        in
        pkgs.runCommand "check-playgrounds-sandbox" { nativeBuildInputs = [ pkgs.jq ]; } ''
          jq -e '.sandbox.network == ["https://api.example.org"] and .sandbox.renderers == "package" and (.sandbox.frames | keys) == ["eval","plain","wasm"]' ${lowered}/index.json
          grep -qF 'configure({ sandbox: {"network":["https://api.example.org"],"renderers":"package"} });' ${lowered}/element/sandbox.js
          jq -e '.page["connect-src"] == ["\u0027self\u0027", "wss://run.example.org"]' ${lowered}/headers.json
          # The default directory records nothing and has no such script.
          jq -e 'has("sandbox") | not' ${directory}/index.json
          [ ! -e ${directory}/element/sandbox.js ]
          touch $out
        '';
      checks.nix-settings =
        let
          tools = lib.fileset.toSource {
            root = ../../.;
            fileset = lib.fileset.unions (
              [ ../../package.json ] ++ importClosure [ ../../tests/nix-settings.ts ]
            );
          };
          inherit ((consumer [ ]).allSystems.${system}) paidia;
          names = pkgs.writeText "names.json" (
            builtins.toJSON {
              mkPlaygrounds = lib.attrNames (lib.functionArgs (self.lib.mkPlaygrounds pkgs));
              checkSite = lib.attrNames (lib.functionArgs (self.lib.checkSite pkgs));
              module = lib.attrNames paidia;
              sandbox = lib.attrNames paidia.sandbox;
            }
          );
        in
        pkgs.runCommand "check-nix-settings" { nativeBuildInputs = [ config.nodejs ]; } ''
          node ${tools}/tests/nix-settings.ts ${names}
          touch $out
        '';
      checks.playgrounds-settings =
        let
          texts = pkgs.writeTextDir "de.json" (builtins.toJSON { run = "Los"; });
          titles = pkgs.writeTextDir "echo/de.json" (builtins.toJSON { name = "Hall"; });
          made = self.lib.mkPlaygrounds pkgs {
            base = "/";
            packages = [ echo ];
            messages = texts;
            inherit titles;
            embedPage = true;
          };
          # The header file of a site that lets another origin frame it.
          site = pkgs.runCommand "site" { nativeBuildInputs = [ config.packages.paidia ]; } ''
            cp -r ${made} $out
            chmod u+w $out
            paidia headers ${made} --base / --host netlify --embed-ancestors https://example.org > $out/_headers
          '';
          vercel = pkgs.runCommand "vercel.json" { nativeBuildInputs = [ config.packages.paidia ]; } ''
            paidia headers ${made} --base / --host vercel --into $out
          '';
        in
        pkgs.runCommand "check-playgrounds-settings"
          {
            nativeBuildInputs = [ config.packages.paidia ];
            site = self.lib.checkSite pkgs {
              inherit site;
              base = "/";
              host = "netlify";
              embedAncestors = "https://example.org";
            };
            onVercel = self.lib.checkSite pkgs {
              site = made;
              base = "/";
              host = "vercel";
              hostFile = vercel;
            };
          }
          ''
            grep -q '"run":"Los"' ${made}/blobs/*.js
            grep -rq Hall ${made}/packages/titles
            [ -s ${made}/embed/page.js ]
            # The licence texts (D235), from `packages.cdn' and from `packages.element'.
            for built in ${made} ${directory}; do
              grep -q '^## @codemirror/view ' $built/licenses.md
              cmp ${../../LICENSE-MIT} $built/LICENSE-MIT.txt
              cmp ${../../LICENSE-APACHE} $built/LICENSE-APACHE.txt
              grep -q '^Echo (echo ' $built/licenses.txt
              grep -qxF "Paidia $(paidia --version)" $built/licenses.txt
              grep -qxF "  \"version\": \"$(paidia --version)\"," $built/index.json
              grep -qF 'Copyright (c) 2011 Ethan Schoonover' $built/element/themes/solarized.css
            done
            touch $out
          '';
      checks.playgrounds-remote-only = self.lib.checkSite pkgs {
        site = self.lib.mkPlaygrounds pkgs { packages = [ config.packages.native-template ]; };
        base = "/";
        host = "none";
      };
      checks.playgrounds-sandbox-site = self.lib.checkSite pkgs {
        site = self.lib.mkPlaygrounds pkgs {
          packages = [ echo ];
          sandbox.network = [ "https://api.example.org" ];
        };
        base = "/";
        host = "none";
      };

      # The default sandbox is the author's to change (AGENTS.md rule 5): this fails on
      # any difference in what the default build ships, until its goldens are updated
      # with `node tests/sandbox-default.ts <dir> --update` and approved.
      checks.sandbox-default =
        let
          tools = lib.fileset.toSource {
            root = ../../.;
            fileset = lib.fileset.unions (
              [
                ../../package.json
                ../../tests/golden/sandbox-default
              ]
              ++ importClosure [ ../../tests/sandbox-default.ts ]
            );
          };
        in
        pkgs.runCommand "check-sandbox-default" { nativeBuildInputs = [ config.nodejs ]; } ''
          node ${tools}/tests/sandbox-default.ts ${directory}
          touch $out
        '';

      checks.flake-module =
        let
          site = consumer [
            {
              perSystem.paidia.languages = {
                echo.enable = true;
                lambda-template = {
                  engine = "lambda";
                  id = "lambda-template";
                  name = "λ-calculus (template)";
                };
              };
              # The defaults spelled out are the defaults (D134).
              perSystem.paidia.sandbox = {
                renderers = "built-in";
                autorun = "marked";
                markup = "html";
              };
            }
          ];
          # A consumer's lock: its root, this flake's node (`paidia') and
          # the two inputs that follow, never the partition's.
          expectedNodes = [
            "flake-parts"
            "nixpkgs"
          ];
        in
        assert lib.assertMsg (lib.sort lib.lessThan rootNodes == expectedNodes)
          "the root flake.lock holds ${toString rootNodes}, not only nixpkgs and flake-parts: a consumer's lock grows";
        assert lib.assertMsg (
          lib.attrNames rootLock.nodes.root.inputs == expectedNodes
        ) "the root flake has inputs beyond nixpkgs and flake-parts";
        pkgs.runCommand "check-flake-module" { nativeBuildInputs = [ pkgs.jq ]; } ''
          ids() { jq -S '[.packages[].id] | sort' "$1/index.json"; }
          diff <(ids ${site.allSystems.${system}.packages.playgrounds}) <(ids ${directory})
          jq -e 'has("sandbox") | not' ${site.allSystems.${system}.packages.playgrounds}/index.json
          touch $out
        '';

      # A language by `engine', `id' and `aliases', and an entry with a package:
      # evaluated, not built (the packages are named by their ids).
      checks.flake-module-names =
        let
          site = consumer [
            {
              perSystem.paidia.languages = {
                echo.enable = true;
                echo-two = {
                  engine = "echo";
                  aliases = [ "e2" ];
                };
                shout = {
                  engine = "echo";
                  name = "Shout";
                };
                theirs = {
                  package = echo;
                  id = "theirs";
                };
              };
            }
          ];
          made = site.allSystems.${system}.paidia.languagePackages;
        in
        assert lib.assertMsg (
          lib.attrNames made == [
            "echo"
            "echo-two"
            "shout"
            "theirs"
          ]
        ) "languages: ${toString (lib.attrNames made)}";
        assert lib.assertMsg (made.echo.name == "playground-echo") "echo: ${made.echo.name}";
        assert lib.assertMsg (
          made.echo-two.name == "playground-echo-two"
        ) "echo-two: ${made.echo-two.name}";
        assert lib.assertMsg (made.shout.name == "playground-shout") "shout: ${made.shout.name}";
        assert lib.assertMsg (made.theirs.name == "playground-theirs") "theirs: ${made.theirs.name}";
        pkgs.runCommand "check-flake-module-names" { } "touch $out";

      # A language built in the flake that shows it: `package' is one of the flake's own
      # `config.packages', whose names the module adds to. With every language switched off, building
      # the directory is an error, and the flake's other packages stay as they are.
      checks.flake-module-own-language =
        let
          site =
            language:
            (consumer [
              {
                perSystem =
                  { config, ... }:
                  {
                    packages.tally = echo;
                    paidia.languages.tally = {
                      package = config.packages.tally;
                    }
                    // language;
                  };
              }
            ]).allSystems.${system}.packages;
          builds = packages: (builtins.tryEval packages.playgrounds.drvPath).success;
          off = site { enable = false; };
        in
        assert lib.assertMsg (builds (site { })) "a flake's own language is not in its playgrounds";
        assert lib.assertMsg (off.tally == echo) "a language switched off takes its package along";
        assert lib.assertMsg (!builds off) "a directory of no language was built";
        pkgs.runCommand "check-flake-module-own-language" { } "touch $out";

      # A language the registry does not know is an error that names the engine.
      checks.flake-module-unknown =
        let
          site = consumer [ { perSystem.paidia.languages.nope.enable = true; } ];
          tried = builtins.tryEval (builtins.deepSeq site.allSystems.${system}.paidia.languagePackages true);
        in
        assert lib.assertMsg (!tried.success) "an unknown engine built a package";
        pkgs.runCommand "check-flake-module-unknown" { } "touch $out";

      # Two modules add to one engine's collections: their values merge.
      checks.flake-module-merge =
        let
          site = consumer [
            {
              perSystem.paidia.languages = {
                echo.libraries = [ "a" ];
                echo.sources.x = "x.txt";
                other.engine = "echo";
                other.libraries = [ "lens" ];
              };
            }
            {
              perSystem.paidia.languages = {
                echo.libraries = [ "b" ];
                echo.sources.y = "y.txt";
                other.libraries = set: [ set.optics ];
                echo.language = "GHC2021";
              };
            }
          ];
          merged = site.allSystems.${system}.paidia.languages;
          got = {
            libraries = lib.sort lib.lessThan merged.echo.libraries;
            inherit (merged.echo) sources;
            # A list and a function of a package set.
            chosen = lib.sort lib.lessThan (merged.other.libraries { optics = "optics"; });
            inherit (merged.echo) language;
          };
          want = {
            libraries = [
              "a"
              "b"
            ];
            sources = {
              x = "x.txt";
              y = "y.txt";
            };
            chosen = [
              "lens"
              "optics"
            ];
            language = "GHC2021";
          };
        in
        assert lib.assertMsg (got == want) "merged engine arguments: ${builtins.toJSON got}";
        pkgs.runCommand "check-flake-module-merge" { } "touch $out";

      checks.playgrounds-nested =
        let
          nested = self.lib.mkPlaygrounds pkgs {
            base = "/chat/paidia/";
            precompress = true;
            packages = [ echo ];
          };
        in
        pkgs.runCommand "check-playgrounds-nested"
          {
            nativeBuildInputs = [
              pkgs.jq
              pkgs.brotli
              pkgs.gzip
            ];
          }
          ''
            dir=${nested}
            path=$(jq -r '.packages[0].path' "$dir/index.json")
            # The index says the base the header files were rendered for.
            [ "$(jq -r '.headers.base' "$dir/index.json")" = /chat/paidia/ ]
            # Every rule is under the nested base; each frame policy has its own, over its directory.
            for policy in $(jq -r '.frames | keys[]' "$dir/index.json"); do
              grep -qx "/chat/paidia/frame/$policy/\*" "$dir/headers/_headers"
            done
            for f in $(jq -r '.frames[]' "$dir/index.json"); do
              [ -s "$dir/$f.br" ] && [ -s "$dir/$f.gz" ] || { echo "no $f.br or $f.gz" >&2; exit 1; }
            done
            grep -qx "/chat/paidia/blobs/\*" "$dir/headers/_headers"
            grep -qx "/chat/paidia/packages/\*" "$dir/headers/_headers"
            grep -q "location ^~ /chat/paidia/packages/" "$dir/headers/nginx.conf"
            grep -q "gzip_static on;" "$dir/headers/nginx.conf"
            grep -q "precompressed br gzip" "$dir/headers/Caddyfile"
            # Caddy deletes after it sets, so a `-Name` would remove what the block sets.
            grep -qP '^	>Content-Security-Policy "' "$dir/headers/Caddyfile"
            ! grep -qP '^	-' "$dir/headers/Caddyfile"
            ! grep -v '^\(/chat/paidia/\|  \|#\|$\)' "$dir/headers/_headers"
            # A sibling decodes to its file; the headers have none.
            for f in index.json headers.json element/define.js "$path"manifest.json $(cd "$dir" && echo blobs/*.js); do
              brotli -dc "$dir/$f.br" | cmp - "$dir/$f"
              gzip -dc "$dir/$f.gz" | cmp - "$dir/$f"
            done
            [ -z "$(find "$dir/headers" -name '*.br' -o -name '*.gz')" ]
            touch $out
          '';

      checks.playgrounds-compact =
        let
          made =
            (consumer [
              {
                perSystem.paidia = {
                  compact = true;
                  languages.echo.enable = true;
                  languages.rust.package = config.packages.lambda-template-rust;
                };
              }
            ]).allSystems.${system};
          engines = self.lib.mkRemoteEngines pkgs (lib.attrValues made.paidia.languagePackages);
          dir = made.packages.playgrounds;
        in
        pkgs.runCommand "check-playgrounds-compact"
          {
            nativeBuildInputs = [ pkgs.jq ];
            verified = made.checks.playgrounds;
          }
          ''
            jq -e '[.workers[].variants[].files[] | select(.path | endswith(".wasm")) | .encoding] | length > 0 and all(. != null)' \
              ${dir}/packages/lambda-template-rust.*/manifest.json
            for engine in $(jq -r '.packages[] | "\(.id).\(.hash)"' ${dir}/index.json); do
              [ -d ${engines}/$engine ] || { echo "no engine $engine" >&2; exit 1; }
            done
            touch $out
          '';

      checks.rename-package =
        let
          renamed = self.lib.renamePackage pkgs echo {
            id = "echo-two";
            name = "Echo two";
            aliases = [ "e2" ];
          };
        in
        pkgs.runCommand "check-rename-package" { nativeBuildInputs = [ pkgs.jq ]; } ''
          dir=${renamed}
          jq -e '.id == "echo-two" and .name == "Echo two" and .aliases == ["e2"] and .languageId == "echo"' \
            "$dir/manifest.json"
          # The files are the original's, copied (a link would reference it, D74);
          # only the manifest is new.
          [ ! -L "$dir/manifest.json" ]
          cmp "$dir/server.js" ${echo}/server.js
          [ ! -L "$dir/server.js" ]
          touch $out
        '';

      # The partition's inputs that the root also has are at the root's revisions.
      checks.partition-pins =
        let
          pinned =
            name:
            rootLock.nodes.${name}.locked == partitionLock.nodes.${name}.locked
            || throw "nix/inputs/flake.lock has ${name} at another revision than flake.lock: nix flake update --flake ./nix/inputs ${name}, or nix flake lock --update-input in the root";
        in
        assert lib.all pinned [
          "nixpkgs"
          "flake-parts"
        ];
        pkgs.runCommand "check-partition-pins" { } "touch $out";

      checks.all-systems-eval =
        let
          systems = lib.attrNames self.packages;
          paths = lib.concatMap (
            s:
            lib.concatMap
              (
                output:
                lib.mapAttrsToList (_: drv: drv.drvPath) (
                  # Not itself: its text would hold its own path.
                  lib.filterAttrs (n: _: n != "all-systems-eval") (self.${output}.${s} or { })
                )
              )
              [
                "packages"
                "checks"
                "devShells"
              ]
          ) systems;
        in
        pkgs.writeText "all-systems-eval" (
          lib.concatMapStringsSep "\n" builtins.unsafeDiscardStringContext paths
        );
    };
}
