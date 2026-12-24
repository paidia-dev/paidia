# Playgrounds for a site, and the flake module other flakes use to get them
# (docs/plan.md D17, D19, D70, D72). A root module: it needs nixpkgs and
# flake-parts only. The framework builds no language of its own: the engines
# a site names come from `paidia.engines', which a language
# repository's flake module fills (the languages repository's does).
#
#   lib.mkPlaygrounds pkgs { packages, base ? null, precompress ? false, connect ? [ ], sandbox ? { } }
#       A directory with no base in it (D68): the frame documents, the
#       element, each package without its worker files, every worker file once
#       in blobs/, index.json and headers.json (`paidia site`). With a
#       `base' (where the site serves it) it also holds headers/{_headers,
#       nginx.conf,Caddyfile,htaccess} for that base; without, `paidia headers'
#       renders them. `precompress' adds `<file>.br' and `<file>.gz' beside each file
#       a host would compress, and headers that serve them from nginx and
#       Caddy. The directory references no store path (D74), so copying or
#       substituting it moves nothing else. `connect' lists the site's
#       own servers that its pages connect to, such as a remote
#       (`wss://run.example.org'), for their `connect-src'. `sandbox' is the page's
#       `configure({ sandbox })' (D105), as `{ network = [ origins ]; renderers =
#       "package"; autorun = "off"; markup = "text"; }', a default spelled out too
#       (a key left out or null is the default). For a value that is not the
#       default, and only then, the directory also holds the frames made for
#       the list and `element/sandbox.js', which a page loads in place of
#       `define.js' to configure the same values, and `index.json' records
#       them. They go to the build as one JSON object (D134).
#   lib.checkPlaygrounds pkgs directory
#       A derivation that fails unless the directory's index is version 2,
#       lists a manifest for each package and a blob for each file, and no id
#       or alias names two packages.
#   lib.checkSite pkgs { site, base, host ? "cloudflare" }
#       A derivation that fails unless a site that holds the directory at
#       `base' serves it as `host' would (`paidia verify`). `host'
#       is cloudflare, netlify, nginx, caddy, apache, or none (a host that sends no
#       headers, as GitHub Pages: the pages' and frames' meta policies are
#       checked instead, D75).
#   flakeModules.default
#       For dendritic consumers, per system:
#         paidia.engines.<id> = pkgs: { id ? ; name ? ; aliases ? ; libraries ? ; sources ? ; … }: package;
#         paidia.languages.<name> = { engine ? <name>; package ? ; enable ? ; …args };
#       `engines' is a registry that other modules fill: the languages
#       repository's flake module sets every language it builds, and a project
#       may add its own (`lib.mkEngine' makes one from a package function).
#       `engine' names an entry (several of one engine may differ in their
#       `libraries' and `id'; the id is the attribute's name unless `id'
#       says otherwise); `package' is a package from `lib.mkLanguage' or a
#       language project's flake. A language is on when `enable', `engine'
#       or `package' is set. The engines' collection arguments merge across
#       modules: `libraries', `modules', `sources' (lists concatenate,
#       attribute sets join by name), `packages' and `extensions' (lists; a
#       function of `pkgs.haskellPackages' becomes its list). So a project's
#       module can add its libraries beside a site's own.
#         paidia.base = null;      (or where the site serves them: also renders headers/)
#         paidia.precompress = false;
#         paidia.connect = [ ];
#         paidia.sandbox = { network = [ ]; renderers = null; autorun = null; markup = null; threads = null; canvas = null; };   (D105)
#         paidia.site = <a built site>;   (optional)
#         paidia.host = "cloudflare";
#       gives packages.playgrounds and checks.playgrounds, and with `site'
#       checks.playgrounds-site (`checkSite' at `base', "/paidia/" when
#       null); `paidia.languagePackages' is each language's package,
#       read only.
{
  inputs,
  lib,
  withSystem,
  ...
}:
let
  tools = lib.fileset.toSource {
    root = ../.;
    fileset =
      lib.fileset.difference
        (lib.fileset.unions [
          ../packages/protocol
          ../packages/data
          ../packages/build
          ../packages/headers
          ../packages/sandbox
          ../packages/conformance/findings.ts
          # The catalogues the framework ships, which `paidia site` writes into every directory.
          ../locales
          ../package.json
        ])
        (
          lib.fileset.unions [
            (lib.fileset.fileFilter (f: lib.hasSuffix ".test.ts" f.name) ../packages)
            ../packages/headers/golden
          ]
        );
  };

  build =
    pkgs:
    {
      base ? null,
      precompress ? false,
      connect ? [ ],
      sandbox ? { },
      packages,
    }:
    withSystem pkgs.stdenv.hostPlatform.system (
      { config, ... }:
      pkgs.runCommand "playgrounds"
        {
          nativeBuildInputs = [ pkgs.nodejs_24 ];
          # Static web files: a copy or a substitution moves the directory alone (D74).
          allowedReferences = [ ];
        }
        ''
          node ${tools}/packages/build/cli.ts site ${lib.optionalString precompress "--precompress"} \
            ${lib.optionalString (base != null) "--base ${lib.escapeShellArg base}"} \
            ${lib.concatMapStringsSep " " (origin: "--connect ${lib.escapeShellArg origin}") connect} \
            --sandbox ${lib.escapeShellArg (builtins.toJSON (lib.filterAttrs (_: v: v != null) sandbox))} \
            --frames ${config.packages.frame} --element ${config.packages.element} \
            $out ${lib.escapeShellArgs packages}
        ''
    );

  mkPlaygrounds = build;

  checkPlaygrounds =
    pkgs: directory:
    pkgs.runCommand "check-playgrounds" { nativeBuildInputs = [ pkgs.jq ]; } ''
      dir=${directory}
      for f in index.json headers.json element/define.js; do
        [ -s "$dir/$f" ] || { echo "missing $f" >&2; exit 1; }
      done
      jq -e '.paidia == 2 and .blobs == "blobs/"' "$dir/index.json" >/dev/null \
        || { echo "index.json is not version 2 with blobs/" >&2; exit 1; }
      [ "$(jq '.packages | length' "$dir/index.json")" -gt 0 ] || { echo "index.json lists no package" >&2; exit 1; }
      for f in $(jq -r '.frames[]' "$dir/index.json"); do
        [ -s "$dir/$f" ] || { echo "no frame document $f" >&2; exit 1; }
      done
      for path in $(jq -r '.packages[].path' "$dir/index.json"); do
        [ -s "$dir/$path/manifest.json" ] || { echo "no manifest at $path" >&2; exit 1; }
        # Each worker file and part is a blob named by its hash and its file's extension.
        for piece in $(jq -r '[.workers[].variants[].files[] | (.parts // [.])[] | .hash] | unique[]' "$dir/$path/manifest.json"); do
          ls "$dir"/blobs/"$piece"* >/dev/null 2>&1 || { echo "no blob $piece ($path)" >&2; exit 1; }
        done
      done
      # Every id and alias names one package.
      dupes=$(jq -r '[.packages[] | .id, .aliases[]] | group_by(.)[] | select(length > 1) | .[0]' "$dir/index.json")
      [ -z "$dupes" ] || { echo "names of two packages: $dupes" >&2; exit 1; }
      touch $out
    '';

  # `checkSite pkgs { site; base; host ? "cloudflare"; }': the site, as its host serves it.
  checkSite =
    pkgs:
    {
      site,
      base,
      host ? "cloudflare",
    }:
    pkgs.runCommand "check-site" { nativeBuildInputs = [ pkgs.nodejs_24 ]; } ''
      node ${tools}/packages/build/cli.ts verify ${site} --base ${lib.escapeShellArg base} --host ${host}
      touch $out
    '';

  self = inputs.self;

  # What a consumer's flake imports. A `key' so that a language project's
  # module (lib.mkLanguageModule) may import it beside the site's own import.
  flakeModule = {
    key = "paidia/flakeModules.default";
    imports = [ perSystemModule ];
  };

  perSystemModule =
    { flake-parts-lib, lib, ... }:
    {
      options.perSystem = flake-parts-lib.mkPerSystemOption (
        {
          config,
          pkgs,
          ...
        }:
        let
          cfg = config.paidia;
          enabled = lib.filterAttrs (_: l: l.enable) cfg.languages;
          identity = [
            "id"
            "name"
            "aliases"
          ];
          # The package of one entry: its own, or its engine's.
          packageOf =
            attr: l:
            let
              given = lib.getAttrs (lib.filter (n: l.${n} != null) identity) l;
              # An engine of another name than the entry is a second language by the engine's.
              engineName = if l.engine != null then l.engine else attr;
              # An engine's arguments: those set, its defaults for the rest.
              args =
                lib.filterAttrs (_: v: v != null) (
                  removeAttrs l [
                    "enable"
                    "engine"
                    "package"
                  ]
                )
                // lib.optionalAttrs (!(given ? id) && engineName != attr) { id = attr; };
            in
            if l.package != null then
              if given == { } then l.package else self.lib.renamePackage pkgs l.package ({ id = attr; } // given)
            else if cfg.engines ? ${engineName} then
              cfg.engines.${engineName} pkgs args
            else
              throw "paidia: no engine ${engineName} in paidia.engines (a language repository's flake module adds its engines)";
          languagePackages = lib.mapAttrs packageOf enabled;
          # Collections that several modules may add to.
          collection = lib.types.nullOr (
            lib.types.either (lib.types.listOf lib.types.raw) (lib.types.attrsOf lib.types.raw)
          );
          list = lib.types.nullOr (lib.types.listOf lib.types.raw);
          collectionOption =
            description:
            lib.mkOption {
              type = collection;
              default = null;
              inherit description;
            };
        in
        {
          options.paidia = {
            engines = lib.mkOption {
              type = lib.types.lazyAttrsOf lib.types.raw;
              default = { };
              description = "Engines by id, `pkgs: args: package`, that `languages.<name>.engine` names. A language repository's flake module sets them.";
            };
            base = lib.mkOption {
              type = lib.types.nullOr lib.types.str;
              default = null;
              description = "Where the site serves the playgrounds; set, the directory also holds the header files for it. The checks of `site` use \"/paidia/\" when it is null.";
            };
            site = lib.mkOption {
              type = lib.types.nullOr lib.types.package;
              default = null;
              description = "A built site that holds the directory at `base`: `checks.playgrounds-site` verifies it as `host` serves it.";
            };
            host = lib.mkOption {
              type = lib.types.enum [
                "cloudflare"
                "netlify"
                "nginx"
                "caddy"
                "apache"
                "none"
              ];
              default = "cloudflare";
              description = "The host that serves `site`. `none` is a host that sends no headers (GitHub Pages): `checks.playgrounds-site` then checks the pages' and frames' meta policies.";
            };
            precompress = lib.mkOption {
              type = lib.types.bool;
              default = false;
              description = "Write `<file>.br` and `<file>.gz` beside each file a host would compress, for nginx and Caddy.";
            };
            connect = lib.mkOption {
              type = lib.types.listOf lib.types.str;
              default = [ ];
              example = [ "wss://run.example.org" ];
              description = "Servers of the site's that its pages connect to, such as a remote, as origins: `headers.json` lists them for the pages' `connect-src`, and `checks.playgrounds-site` holds each page to it.";
            };
            sandbox = {
              network = lib.mkOption {
                type = lib.types.listOf lib.types.str;
                default = [ ];
                description = "Origins programs may reach (D105), exact: `https://api.example.org`, `wss://…`, `http://localhost` for development. The page's `configure({ sandbox: { network } })` must list the same; `element/sandbox.js` in the directory does it. A listed origin can send what programs send it and can supply code: list only hosts you trust to serve code.";
              };
              autorun = lib.mkOption {
                type = lib.types.nullOr (
                  lib.types.enum [
                    "marked"
                    "off"
                  ]
                );
                default = null;
                description = "`\"off\"` refuses every `autorun` mark (D109 row 4, D123), for a site that takes markup from strangers; `\"marked\"` or `null` (the default), a marked playground runs its own text. The page's `configure({ sandbox: { autorun } })` must say the same; `element/sandbox.js` does it.";
              };
              markup = lib.mkOption {
                type = lib.types.nullOr (
                  lib.types.enum [
                    "html"
                    "text"
                  ]
                );
                default = null;
                description = "`\"text\"` shows a server's Markdown as text for every package (D109 rows 13 and 29, D122); `\"html\"` or `null` (the default), it is made into nodes by the one sanitiser. The page's `configure({ sandbox: { markup } })` must say the same; `element/sandbox.js` does it.";
              };
              threads = lib.mkOption {
                type = lib.types.nullOr (
                  lib.types.enum [
                    "auto"
                    "off"
                  ]
                );
                default = null;
                description = "`\"off\"` isolates no frame (D109 row 31, D160): a package's variant that needs threads does not run, and its next one does; `\"auto\"` or `null` (the default), it runs where the browser and the host allow it. The page's `configure({ sandbox: { threads } })` must say the same; `element/sandbox.js` does it.";
              };
              canvas = lib.mkOption {
                type = lib.types.nullOr (
                  lib.types.enum [
                    "off"
                    "on"
                  ]
                );
                default = null;
                description = "`\"on\"` lets a running program of the site's own code draw on a canvas and read the keys and the pointer of a reader who gives it the focus (D203); `\"off\"` or `null` (the default), none does. The page's `configure({ sandbox: { canvas } })` must say the same; `element/sandbox.js` does it.";
              };
              renderers = lib.mkOption {
                type = lib.types.nullOr (
                  lib.types.either (lib.types.enum [
                    "built-in"
                    "package"
                  ]) (lib.types.listOf lib.types.str)
                );
                default = null;
                description = "Whose own renderers run (D109 row 12): `\"built-in\"` or `null` (the default), none; `\"package\"`, every package's; or a list of package ids. The page configures the same.";
              };
            };
            languages = lib.mkOption {
              type = lib.types.attrsOf (
                lib.types.submodule (
                  { config, ... }:
                  {
                    freeformType = lib.types.attrsOf lib.types.raw;
                    options = {
                      enable = lib.mkOption {
                        type = lib.types.bool;
                        default = config.engine != null || config.package != null;
                        defaultText = lib.literalMD "whether `engine` or `package` is set";
                        description = "Whether the language is in the directory.";
                      };
                      engine = lib.mkOption {
                        type = lib.types.nullOr lib.types.str;
                        default = null;
                        description = "The entry of `engines` to build it with, when its name is not the attribute's.";
                      };
                      package = lib.mkOption {
                        type = lib.types.nullOr lib.types.package;
                        default = null;
                        description = "A package of another language, made with `lib.mkLanguage` (or a language project's).";
                      };
                      id = lib.mkOption {
                        type = lib.types.nullOr lib.types.str;
                        default = null;
                        description = "The id of the package; by default the attribute's name when `engine` differs, else the engine's.";
                      };
                      name = lib.mkOption {
                        type = lib.types.nullOr lib.types.str;
                        default = null;
                        description = "The name readers see.";
                      };
                      aliases = lib.mkOption {
                        type = list;
                        default = null;
                        description = "Other names that select it (they replace the engine's own).";
                      };
                      libraries = collectionOption "Libraries to build in, as the engine takes them: a list, names, or a function of a package set.";
                      sources = collectionOption "The site's own code, by name: a file or a directory, for an engine that takes it.";
                      modules = collectionOption "The old name of `sources`, for an engine that took it.";
                      packages = lib.mkOption {
                        type = lib.types.nullOr (
                          lib.types.coercedTo (lib.types.functionTo (lib.types.listOf lib.types.raw)) (
                            f: f pkgs.haskellPackages
                          ) (lib.types.listOf lib.types.raw)
                        );
                        default = null;
                        description = "The old name of `libraries` for a Haskell engine: names, packages, or a function of `pkgs.haskellPackages`.";
                      };
                      extensions = lib.mkOption {
                        type = list;
                        default = null;
                        description = "Language extensions on by default, for an engine that takes them.";
                      };
                    };
                  }
                )
              );
              default = { };
              description = "Languages, by name: engines with their arguments, or packages.";
            };
            languagePackages = lib.mkOption {
              type = lib.types.attrsOf lib.types.package;
              readOnly = true;
              default = languagePackages;
              defaultText = lib.literalMD "each enabled language's package";
              description = "What the module made of `languages`, by name.";
            };
          };
          # What is defined depends on the languages' names alone, never on their values: an entry's
          # `package` may be one of this flake's own `config.packages`, whose names these are part of.
          config = lib.mkMerge [
            (lib.mkIf (cfg.languages != { }) {
              packages.playgrounds = mkPlaygrounds pkgs {
                packages =
                  if languagePackages == { } then
                    throw "paidia.languages: every language is switched off (${lib.concatStringsSep ", " (lib.attrNames cfg.languages)}), and a playgrounds directory needs one: enable one, or remove the entries"
                  else
                    lib.attrValues languagePackages;
                inherit (cfg)
                  base
                  precompress
                  connect
                  sandbox
                  ;
              };
              checks.playgrounds = checkPlaygrounds pkgs config.packages.playgrounds;
            })
            (lib.mkIf (cfg.languages != { } && cfg.site != null) {
              checks.playgrounds-site = checkSite pkgs {
                inherit (cfg) site host;
                base = if cfg.base == null then "/paidia/" else cfg.base;
              };
            })
          ];
        }
      );
    };
in
{
  imports = [ inputs.flake-parts.flakeModules.flakeModules ];

  config.flake = {
    lib = {
      inherit mkPlaygrounds checkPlaygrounds checkSite;
    };
    flakeModules.default = flakeModule;
  };
}
