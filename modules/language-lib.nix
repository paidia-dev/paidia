# The functions that make and check a language package, for this flake and
# for any other (docs/plan.md D19, docs/protocol.md):
#
#   lib.mkLanguage pkgs { id, src, source, partBytes ? null, nodeModules ? null }
#       A package directory: `src' (any derivation or path holding the
#       workers' files, the grammar and the examples) with `manifest.json'
#       written from `source' (the manifest without hashes and sizes;
#       packages/build/assemble.ts adds them and validates the result). It
#       stores a file over `partBytes' (default 16 MiB; Cloudflare Workers static
#       assets accept no file over 25 MiB, and CDNs limit files too) as parts of
#       at most that size, which the host joins. It
#       references no store path (D74): a worker that names one fails the build.
#       With `nodeModules' (this flake's `packages.node-modules') `assemble' also
#       writes the grammar's compiled form where it gives the same tokens (D121:
#       Shiki is the one npm package it then imports); without it the package ships
#       its grammar alone, and a derivation depends on the protocol layer and the
#       builder only (D77).
#   lib.mkLanguageNpm pkgs { package, name ? "@paidia/lang-<id>", version ? <the manifest's> }
#       A language's built package directory as an npm package (D88): `package.json`
#       (name, version and licence from the manifest), a README, and `cdn/`, a
#       one-package built directory (`index.json` with the manifest's hash, the
#       package, `blobs/`, the framework's frame documents). The same tarball serves
#       `npm install`, `paidia site` and a CDN that mirrors npm.
#   lib.checkLanguage pkgs package { diagnostic?, hover?, completion?, inlayHints?,
#                                    signatureHelp?, definition?, wordCompletion?, invalid? }
#       A derivation that runs the conformance kit (packages/conformance) on
#       `package' under Node.js and fails if anything does. The options are
#       the kit's (docs/guide.md, "The conformance kit").
#
#   lib.checkLanguageRemote pkgs package { …the kit's options… }
#       The same kit, with every worker hosted by a remote (D71): the package
#       is written as an engine (`paidia engines`), a remote starts on a
#       loopback port over it, and the kit runs the package through that remote
#       (`paidia check --engines`). The remote runs the `unsafeProcess`
#       sandbox, which is fine in a build's own sandbox.
#
#   lib.mkRemoteEngines pkgs [ package… ]
#       A directory of engines for a remote: `<id>.<build>/` for each package,
#       its hosted workers running through `packages.remote-world`, with the
#       closure a jail may read (`passthru.closure`).
#
#   lib.checkLanguageInputs pkgs [ package… ]
#       A derivation that fails if one of the packages (or anything they are
#       built from) depends on a file of this framework outside the protocol
#       layer, the worker library and the builder (D77): a change to the core's
#       UI, the element, a wrapper or the stylesheet must leave a language
#       package's derivation, and so its binary-cache entry, as it was.
#       Evaluation and a read of derivation files; nothing is built.
#
#   lib.checkExercises pkgs { package, src, output ? "check", mode ? "tests" }
#       A derivation that runs a site's cells and exercises under `src' on
#       `package' in every worker variant and fails if one does not behave
#       (packages/conformance/exercises.ts, docs/plan.md D60, D67, docs/guide.md).
#       `output' is the output that answers an exercise's tests; `mode' is
#       "tests" (the template fails every check, the solution passes them) or
#       "gaps" (no tests file: the template runs, the solution runs clean).
#
# `flake.lib' is declared here as an attribute set that every module may add
# to (modules/engine-lib.nix and modules/playgrounds.nix add to it).
#
# Both run Node.js on this repo's TypeScript (Node strips the types). The
# builder imports nothing from npm; the kit highlights each example with the
# grammar under Shiki's JavaScript regex engine, as pages do, so it runs with
# this flake's node_modules beside it.
#
#   packages.echo-npm         the echo fixture through `lib.mkLanguageNpm`
#   checks.echo-conformance   the kit on its own hand-written fixture
#   checks.echo-remote-conformance   the same, through a loopback remote
{ lib, withSystem, ... }:
let
  # Only what the builder and the kit import, without tests.
  toolsFiles = [
    ../packages/protocol
    ../packages/build
    ../packages/core
    ../packages/kernel
    ../packages/frame/world.ts
    ../packages/sandbox
    # The kernel's browser entry, which the session (core/lsp-session.ts) imports, loads these.
    ../packages/frame/messages.ts
    ../packages/frame/render.ts
    ../packages/conformance
    # The module report of `paidia site' and `paidia check' (D124): the table and the size tool.
    ../packages/element/modules.ts
    ../packages/element/sizes.ts
    ../packages/element/chunks.ts
    # `paidia theme' (D83): the preset code, not the builder page or the generated CSS.
    ../packages/themes/theme.ts
    ../packages/themes/presets.ts
    ../packages/themes/values.ts
  ];
  withoutTests = lib.fileset.fileFilter (
    f: lib.hasSuffix ".test.ts" f.name || f.name == "fixtures"
  ) ../packages;
  tools = lib.fileset.toSource {
    root = ../.;
    fileset = lib.fileset.difference (lib.fileset.unions toolsFiles) withoutTests;
  };

  # The files that `entries' import, themselves included, read from their
  # relative imports (`from "./x.ts"', `import("./x.ts")', `import "./x.ts"'):
  # a list that cannot rot, since it is the imports. A comment that quotes an
  # import counts as one (the closure errs wide). Bare specifiers are not
  # followed: the builder imports no npm package (checks.language-inputs).
  importClosure =
    entries:
    let
      importsOf =
        file:
        let
          found = builtins.filter builtins.isList (
            builtins.split ''(from|import)[[:space:]]*\(?[[:space:]]*"(\.[^"]*)"'' (builtins.readFile file)
          );
          resolved = map (m: dirOf file + "/${builtins.elemAt m 1}") found;
        in
        builtins.filter builtins.pathExists resolved;
    in
    map (x: x.key) (
      builtins.genericClosure {
        startSet = map (key: { inherit key; }) entries;
        operator = x: map (key: { inherit key; }) (importsOf x.key);
      }
    );

  # What `lib.mkLanguage' runs (D77): the builder and what it imports, which is
  # the protocol layer. A change to the core, the frame, the element or the
  # stylesheet leaves every package it makes (and its binary-cache entry) as it was.
  builder = lib.fileset.toSource {
    root = ../.;
    fileset = lib.fileset.unions (importClosure [ ../packages/build/assemble.ts ]);
  };

  # `tools', and the remote (AGPL-3.0-or-later) with the worker library its
  # fixtures use: only what a hosted check starts. It runs the `paidia`
  # command, which imports the headers and the server of a built directory.
  remoteTools = lib.fileset.toSource {
    root = ../.;
    fileset = lib.fileset.difference (lib.fileset.unions (
      toolsFiles
      ++ [
        ../packages/headers
        ../packages/serve
        ../packages/remote
        ../packages/worker
      ]
    )) withoutTests;
  };

  mkLanguage =
    pkgs:
    {
      id,
      src,
      source,
      # A file over this many bytes is stored as parts of at most that size (default 16 MiB).
      partBytes ? null,
      # `packages.node-modules' of this flake: lets `assemble' compile the grammar (D121).
      nodeModules ? null,
    }:
    pkgs.runCommand "playground-${id}"
      {
        nativeBuildInputs = [ pkgs.nodejs_24 ];
        # A package directory is static files: a store path in one fails the build (D74).
        allowedReferences = [ ];
        sourceJson = builtins.toJSON (source // { inherit id; });
        passAsFile = [ "sourceJson" ];
      }
      ''
        cp -r ${src} $out
        chmod -R u+w $out
        ${
          if nodeModules == null then
            "builder=${builder}"
          else
            ''
              cp -r ${builder} builder
              chmod -R u+w builder
              ln -s ${nodeModules}/node_modules builder/node_modules
              builder=$PWD/builder
            ''
        }
        node $builder/packages/build/assemble.ts ${
          lib.optionalString (partBytes != null) "--part-bytes ${toString partBytes}"
        } $out $sourceJsonPath
      '';

  # What `lib.mkLanguageNpm' runs: the site builder, the headers it imports and the protocol layer.
  npmLanguageTools = lib.fileset.toSource {
    root = ../.;
    fileset = lib.fileset.difference (lib.fileset.unions [
      ../packages/protocol
      ../packages/build
      ../packages/headers
    ]) withoutTests;
  };

  mkLanguageNpm =
    pkgs:
    {
      package,
      name ? null,
      version ? null,
    }:
    withSystem pkgs.stdenv.hostPlatform.system (
      { config, ... }:
      pkgs.runCommand "playground-npm-${package.name}"
        {
          nativeBuildInputs = [ pkgs.nodejs_24 ];
          # Static files: a store path in one fails the build (D74).
          allowedReferences = [ ];
        }
        ''
          node ${npmLanguageTools}/packages/build/npm-language.ts $out ${package} ${config.packages.frame} \
            ${lib.optionalString (name != null) "--name ${lib.escapeShellArg name}"} \
            ${lib.optionalString (version != null) "--version ${lib.escapeShellArg version}"}
        ''
    );

  checkLanguage =
    pkgs: package: options:
    withSystem pkgs.stdenv.hostPlatform.system (
      { config, ... }:
      pkgs.runCommand "check-${package.name}"
        {
          nativeBuildInputs = [ pkgs.nodejs_24 ];
          optionsJson = builtins.toJSON options;
          passAsFile = [ "optionsJson" ];
        }
        ''
          # ES modules find packages beside them, not through NODE_PATH.
          cp -r ${tools} kit
          chmod -R u+w kit
          ln -s ${config.packages.node-modules}/node_modules kit/node_modules
          node kit/packages/conformance/cli.ts ${package} $optionsJsonPath
          touch $out
        ''
    );

  checkLanguageRemote =
    pkgs: package: options:
    withSystem pkgs.stdenv.hostPlatform.system (
      { config, ... }:
      pkgs.runCommand "check-remote-${package.name}"
        {
          nativeBuildInputs = [ pkgs.nodejs_24 ];
          optionsJson = builtins.toJSON options;
          passAsFile = [ "optionsJson" ];
        }
        ''
          cp -r ${remoteTools} kit
          chmod -R u+w kit
          ln -s ${config.packages.node-modules}/node_modules kit/node_modules
          cli=$PWD/kit/packages/build/cli.ts
          node $cli engines ${package} engines --node ${pkgs.nodejs_24}/bin/node --cli $cli
          node $cli check ${package} $optionsJsonPath --engines engines
          touch $out
        ''
    );

  # A directory of engines for a remote (`paidia engines`, D71): each
  # package as `<id>.<build>/`, whose hosted workers run through the world
  # alone (`packages.remote-world`: Node and a few files, no npm packages) and
  # whose jails may read the closure of those two. `passthru.closure` is that
  # closure (`closureInfo`), for engines of another kind.
  mkRemoteEngines =
    pkgs: packages:
    withSystem pkgs.stdenv.hostPlatform.system (
      { config, ... }:
      let
        node = pkgs.nodejs_24;
        world = config.packages.remote-world;
        closure = pkgs.closureInfo {
          rootPaths = [
            node
            world
          ];
        };
      in
      pkgs.runCommand "paidia-engines" { passthru = { inherit closure; }; } ''
        mkdir $out
        ${lib.concatMapStringsSep "\n" (package: ''
          ${config.packages.remote-kit}/bin/paidia engines ${package} $out \
            --node ${node}/bin/node --cli ${world}/packages/conformance/world-cli.ts \
            --closure ${closure}/store-paths
        '') packages}
      ''
    );

  # What a language package may depend on (D77): the protocol layer and the
  # worker library (the workers' node_modules: the scoped packages), the builder
  # `mkLanguage' runs, and the scripts that pack those packages.
  languageInputs = [
    "packages/protocol/"
    "packages/worker/"
    "packages/build/assemble.ts"
    # `assemble' compiles the grammar when it has Shiki beside it (D121): these two and the protocol.
    "packages/build/grammar-compile.ts"
    "packages/core/grammar-engine.ts"
    "packages/build/npm-common.ts"
    "packages/build/npm-scoped.ts"
  ];

  checkLanguageInputs =
    pkgs: packages:
    pkgs.runCommand "check-language-inputs"
      {
        nativeBuildInputs = [ pkgs.nodejs_24 ];
        # The derivation files, not their outputs: nothing is built.
        DRVS = lib.concatMapStringsSep " " (p: builtins.unsafeDiscardOutputDependency p.drvPath) packages;
        allowed = builtins.toJSON languageInputs;
        passAsFile = [ "allowed" ];
      }
      ''
        node ${./language-inputs.ts} $allowedPath
        touch $out
      '';

  checkExercises =
    pkgs:
    {
      package,
      src,
      output ? "check",
      mode ? "tests",
    }:
    withSystem pkgs.stdenv.hostPlatform.system (
      { config, ... }:
      pkgs.runCommand "check-exercises-${package.name}" { nativeBuildInputs = [ pkgs.nodejs_24 ]; } ''
        cp -r ${tools} kit
        chmod -R u+w kit
        ln -s ${config.packages.node-modules}/node_modules kit/node_modules
        node kit/packages/conformance/exercises.ts ${package} ${src} --output ${lib.escapeShellArg output} --mode ${lib.escapeShellArg mode}
        touch $out
      ''
    );
in
{
  options.flake.lib = lib.mkOption {
    type = lib.types.lazyAttrsOf lib.types.raw;
    default = { };
    description = "Functions this flake offers to others, as its `lib' output.";
  };

  config.flake.lib = {
    inherit
      mkLanguage
      mkLanguageNpm
      checkLanguage
      checkLanguageRemote
      mkRemoteEngines
      checkLanguageInputs
      checkExercises
      ;
  };

  config.perSystem =
    { config, pkgs, ... }:
    let
      echoDir = ../packages/conformance/fixtures/echo;
      echo = mkLanguage pkgs {
        id = "echo";
        src = echoDir;
        source = lib.importJSON (echoDir + "/source.json");
        nodeModules = config.packages.node-modules;
      };
      echoOptions = {
        diagnostic.text = "fine\n!wrong";
        invalid.text = "fine\n!wrong";
        hover = {
          text = "abc";
          line = 0;
          character = 1;
          contains = "3 characters";
        };
        completion = {
          text = "";
          line = 0;
          character = 0;
          label = "shout";
        };
        inlayHints = {
          text = "the keys";
          contains = ": 8";
        };
        signatureHelp = {
          text = "echo(";
          line = 0;
          character = 5;
          contains = "echo(text)";
        };
        definition = {
          text = "a\nb";
          line = 1;
          character = 0;
          target.line = 0;
        };
        wordCompletion = {
          text = "echo-ba";
          line = 0;
          character = 7;
          label = "echo-back";
        };
      };
    in
    {
      # The kit and the build tools as a command, with their npm packages, for
      # a machine that runs `paidia check --remote` (checks.remote-vm).
      packages.remote-kit = pkgs.runCommand "paidia-kit" { nativeBuildInputs = [ pkgs.makeWrapper ]; } ''
        mkdir -p $out/lib
        cp -r ${remoteTools}/. $out/lib/
        chmod -R u+w $out/lib
        ln -s ${config.packages.node-modules}/node_modules $out/lib/node_modules
        makeWrapper ${pkgs.nodejs_24}/bin/node $out/bin/paidia --add-flags $out/lib/packages/build/cli.ts
      '';

      # The echo fixture as an npm package (`lib.mkLanguageNpm`, D88).
      packages.echo-npm = mkLanguageNpm pkgs {
        package = echo;
        name = "echo-language";
      };

      # The kit options for the echo fixture (packages.echo, modules/dev/playgrounds.nix).
      packages.echo-kit-options = pkgs.writeText "echo-kit-options.json" (builtins.toJSON echoOptions);

      checks.echo-conformance = checkLanguage pkgs echo echoOptions;
      checks.echo-remote-conformance = checkLanguageRemote pkgs echo echoOptions;
    };
}
