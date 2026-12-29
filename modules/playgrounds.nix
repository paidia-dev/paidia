# Playgrounds for a site, and the flake module other flakes use to get them
# (docs/plan.md D17, D19, D70, D72). A root module: it needs nixpkgs and
# flake-parts only. The framework builds no language of its own: the engines
# a site names come from `paidia.engines', which a language
# repository's flake module fills (the languages repository's does).
#
# What `paidia site' and `paidia verify' take as options, the functions here take by the same
# names (`--embed-page' is `embedPage'), and give to the command as one file of settings
# (docs/plan.md D217); tests/nix-settings.ts holds the names together.
#
#   lib.mkPlaygrounds pkgs { packages, base ? null, compact ? false, precompress ? false, connect ? [ ],
#                            messages ? null, titles ? null, embedPage ? false, sandbox ? { } }
#       A directory with no base in it (D68): the frame documents, the
#       element, each package without its worker files, every worker file once
#       in blobs/, index.json and headers.json (`paidia site`). With a
#       `base' (where the site serves it) it also holds headers/{_headers,
#       nginx.conf,Caddyfile,htaccess} for that base; without, `paidia headers'
#       renders them. `compact' stores the packages' files compressed (D257), for a host that
#       limits the size of a site, each package in a derivation of its own (`lib.compactPackage').
#       `precompress' adds `<file>.br' and `<file>.gz' beside each file
#       a host would compress, and headers that serve them from nginx and
#       Caddy. The directory references no store path (D74), so copying or
#       substituting it moves nothing else. `connect' lists the site's
#       own servers that its pages connect to, such as a remote
#       (`wss://run.example.org'), for their `connect-src'. `messages' and `titles' are
#       directories of the site's own texts, over the shipped catalogues and the
#       packages' titles. `embedPage' adds the framed embed's page, `embed/', and takes the
#       elements and the frames from `packages.cdn', which holds its script. `sandbox' is the page's
#       `configure({ sandbox })' (D105), as `{ network = [ origins ]; renderers =
#       "package"; autorun = "off"; markup = "text"; }', a default spelled out too
#       (a key left out or null is the default). For a value that is not the
#       default, and only then, the directory also holds the frames made for
#       the list and `element/sandbox.js', which a page loads in place of
#       `define.js' to configure the same values, and `index.json' records
#       them.
#   lib.checkPlaygrounds pkgs directory
#       A derivation that fails unless the directory is whole and unchanged
#       (`paidia verify <directory>`).
#   lib.checkSite pkgs { site, base, host ? "cloudflare", hostFile ? null, frameAncestors ? null,
#                        xFrameOptions ? null, embedAncestors ? null, threads ? null, page ? [ ] }
#       A derivation that fails unless a site that holds the directory at
#       `base' serves it as `host' would (`paidia verify`). `host'
#       is cloudflare, netlify, vercel, firebase, nginx, caddy, apache, or none (a host that sends no
#       headers, as GitHub Pages: the pages' and frames' meta policies are
#       checked instead, D75). For vercel and firebase `hostFile' is the site's own vercel.json
#       or firebase.json, which holds the directory's rules (D254). The others are what the site gave `paidia headers'
#       for its header file. `page' lists pages on which only a script makes the playgrounds, each
#       by its file's path in `site'.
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
#       modules: `libraries' and `sources' (lists concatenate, attribute sets
#       join by name, functions of a package set join what each gives, a list
#       beside them too) and `extensions' (lists). So a project's module can
#       add its libraries beside a site's own.
#         paidia.base = null;      (or where the site serves them: also renders headers/)
#         paidia.compact = false;   (`languagePackages' has that form too, for a remote's engines)
#         paidia.precompress = false;
#         paidia.connect = [ ];
#         paidia.messages = null; paidia.titles = null; paidia.embedPage = false;
#         paidia.sandbox = { network = [ ]; renderers = null; autorun = null; markup = null; threads = null; canvas = null; };   (D105)
#         paidia.site = <a built site>;   (optional)
#         paidia.host = "cloudflare";   (and hostFile, frameAncestors, xFrameOptions, embedAncestors, threads, page)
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
  # The command, and what `paidia site' copies from beside it: the presets, for `element/themes/',
  # and the catalogues the framework ships.
  tools = lib.fileset.toSource {
    root = ../.;
    fileset = lib.fileset.unions (
      import ./_lib/command-files.nix { inherit lib; } [
        "site"
        "verify"
      ]
      ++ [
        ../packages/themes/css
        ../locales
        ../package.json
      ]
    );
  };

  nodejsOf = import ./_lib/nodejs.nix;

  # What the command reads with `--settings': the arguments but for those left out.
  settingsFile =
    pkgs: settings:
    pkgs.writeText "paidia-settings.json" (
      builtins.toJSON (lib.filterAttrsRecursive (_: v: v != null) settings)
    );

  mkPlaygrounds =
    pkgs:
    {
      base ? null,
      compact ? false,
      precompress ? false,
      connect ? [ ],
      messages ? null,
      titles ? null,
      embedPage ? false,
      sandbox ? { },
      packages,
    }:
    withSystem pkgs.stdenv.hostPlatform.system (
      { config, ... }:
      let
        cdn = config.packages.cdn;
        settings = settingsFile pkgs {
          inherit
            base
            compact
            precompress
            connect
            messages
            titles
            embedPage
            sandbox
            ;
          frames = if embedPage then cdn else config.packages.frame;
          element = if embedPage then cdn else config.packages.element;
        };
      in
      pkgs.runCommand "playgrounds"
        {
          nativeBuildInputs = [ (nodejsOf pkgs).nodejs ];
          # Static web files: a copy or a substitution moves the directory alone (D74).
          allowedReferences = [ ];
        }
        ''
          node ${tools}/packages/build/cli.ts site --settings ${settings} \
            $out ${
              lib.escapeShellArgs (if compact then map (self.lib.compactPackage pkgs) packages else packages)
            }
        ''
    );

  # `paidia verify` with these arguments, as a check, `before' run where it is.
  verify =
    pkgs: name: args: before:
    withSystem pkgs.stdenv.hostPlatform.system (
      { config, ... }:
      pkgs.runCommand name { nativeBuildInputs = [ (nodejsOf pkgs).nodejs ]; } ''
        # The parser of pages is an npm package, which ES modules find beside them.
        cp -r ${tools} kit
        chmod -R u+w kit
        ln -s ${config.packages.node-modules}/node_modules kit/node_modules
        ${before}
        node kit/packages/build/cli.ts verify ${args}
        touch $out
      ''
    );

  checkPlaygrounds = pkgs: directory: verify pkgs "check-playgrounds" "${directory}" "";

  # The site, as its host serves it.
  checkSite =
    pkgs:
    {
      site,
      base,
      host ? "cloudflare",
      hostFile ? null,
      frameAncestors ? null,
      xFrameOptions ? null,
      embedAncestors ? null,
      threads ? null,
      page ? [ ],
    }:
    let
      settings = settingsFile pkgs {
        inherit
          base
          host
          frameAncestors
          xFrameOptions
          embedAncestors
          threads
          page
          ;
      };
    in
    assert lib.assertMsg
      (
        (hostFile != null) == lib.elem host [
          "vercel"
          "firebase"
        ]
      )
      "lib.checkSite: the hosts vercel and firebase need `hostFile', the site's own file, and no other takes it";
    # Under its usual name, so that the command a failure names is one to run in the site.
    verify pkgs "check-site" "${site} --settings ${settings}" (
      lib.optionalString (hostFile != null) "cp ${hostFile} ${host}.json"
    );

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
          languagePackages = lib.mapAttrs (
            attr: l: (if cfg.compact then self.lib.compactPackage pkgs else lib.id) (packageOf attr l)
          ) enabled;
          # Collections that several modules may add to.
          list = lib.types.listOf lib.types.raw;
          collection = lib.types.either list (lib.types.attrsOf lib.types.raw);
          # A function of the package set that the engine has, and a list beside one as such a function.
          chosen = lib.types.coercedTo list lib.const (lib.types.functionTo list);
          # What `checks.playgrounds-site' is told of the site's header file.
          verified =
            description: type:
            lib.mkOption {
              type = lib.types.nullOr type;
              default = null;
              description = "${description} As the site gave it to `paidia headers`; `checks.playgrounds-site` holds the site to it.";
            };
          collectionOption =
            type: description:
            lib.mkOption {
              type = lib.types.nullOr type;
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
                "vercel"
                "firebase"
                "nginx"
                "caddy"
                "apache"
                "none"
              ];
              default = "cloudflare";
              description = "The host that serves `site`. `none` is a host that sends no headers (GitHub Pages): `checks.playgrounds-site` then checks the pages' and frames' meta policies.";
            };
            hostFile = lib.mkOption {
              type = lib.types.nullOr lib.types.path;
              default = null;
              example = lib.literalExpression "./vercel.json";
              description = "With `host` `vercel` or `firebase`: the site's own file that holds its header rules, with those that `paidia headers --into` joined into it.";
            };
            compact = lib.mkOption {
              type = lib.types.bool;
              default = false;
              description = "Store the languages' files compressed, which takes less than half the space: for a host that limits the size of a site, such as GitHub Pages (1 GB), or that compresses nothing. The page unpacks them. `languagePackages` has the packages in that form, which a remote's engines for the site have to be made of.";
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
            messages = lib.mkOption {
              type = lib.types.nullOr lib.types.path;
              default = null;
              description = "A directory of the site's own texts, `<tag>.json` for each language, over the shipped catalogues.";
            };
            titles = lib.mkOption {
              type = lib.types.nullOr lib.types.path;
              default = null;
              description = "A directory of the site's own titles for what the packages declare, `<package>/<tag>.json`.";
            };
            embedPage = lib.mkOption {
              type = lib.types.bool;
              default = false;
              description = "Also write the framed embed's page, `embed/`, for an `<iframe>` or `embedFrame()`; only at the default sandbox.";
            };
            frameAncestors = verified "Who may embed a frame, as `frame-ancestors` sources (default `'self'`)." lib.types.str;
            xFrameOptions =
              verified
                "`\"detach\"` where the header file removes `X-Frame-Options` from the frames and the embed page."
                (
                  lib.types.enum [
                    "keep"
                    "detach"
                  ]
                );
            embedAncestors = verified "Who may frame the framed embed's page, as `frame-ancestors` sources (default `*`)." lib.types.str;
            threads =
              verified
                "`\"off\"` where the header file isolates no frame, though the directory has frames for it. `sandbox.threads` is the page's own setting."
                (lib.types.enum [ "off" ]);
            page = lib.mkOption {
              type = lib.types.listOf lib.types.str;
              default = [ ];
              example = [ "play/index.html" ];
              description = "Pages of `site` on which only a script makes the playgrounds, each by its file's path: `checks.playgrounds-site` judges their policies too.";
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
                      aliases = collectionOption list "Other names that select it (they replace the engine's own).";
                      libraries = collectionOption (lib.types.either collection chosen) "Libraries to build in, as the engine takes them: a list, names, or a function of a package set.";
                      sources = collectionOption collection "The site's own code, by name: a file or a directory, for an engine that takes it.";
                      extensions = collectionOption list "Language extensions on by default, for an engine that takes them.";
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
                  compact
                  precompress
                  connect
                  messages
                  titles
                  embedPage
                  sandbox
                  ;
              };
              checks.playgrounds = checkPlaygrounds pkgs config.packages.playgrounds;
            })
            (lib.mkIf (cfg.languages != { } && cfg.site != null) {
              checks.playgrounds-site = checkSite pkgs {
                inherit (cfg)
                  site
                  host
                  hostFile
                  frameAncestors
                  xFrameOptions
                  embedAncestors
                  threads
                  page
                  ;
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
