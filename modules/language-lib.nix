# The functions that make and check a language package, for this flake and
# for any other (docs/plan.md D19, docs/protocol.md):
#
#   lib.mkLanguage pkgs { src, source, id ? source.id, partBytes ? null, compileGrammar ? true,
#                         nodeModules ? <this flake's>, remote ? { } }
#       A package directory, as `paidia package' builds it (packages/build/assemble.ts): `src' (any
#       derivation or path holding the workers' files, the grammar and the examples) with
#       `manifest.json' written from `source' (what `source.json' holds: the manifest without
#       hashes and sizes). It stores a file over `partBytes' (default 16 MiB; Cloudflare Workers
#       static assets accept no file over 25 MiB, and CDNs limit files too) as parts of
#       at most that size, which the host joins. It
#       references no store path (D74): a worker that names one fails the build.
#       It also writes the grammar's compiled form where that gives the same tokens (D121): Shiki is
#       the one npm package it then imports, from `nodeModules' (a derivation with
#       `node_modules/'; by default this flake's `packages.node-modules'). With
#       `compileGrammar = false' the package ships its grammar alone, and its derivation depends on
#       the protocol layer and the builder only (D77).
#   `remote' (D99, for mkLanguage): the workers that run natively on a remote the site
#       operates, an attribute set by worker id: each is `{ exec = { file, steps,
#       check?, maxOutput? }; }` (the reader's code saved as `file`, each step a command whose
#       output becomes items: `paidia worker exec`), `{ lsp = [ command… ]; }` (a native
#       language server behind the wire: `paidia worker lsp`) or `{ command = [ … ]; }`
#       (a program that speaks the protocol on stdio itself), with `closure` (what
#       the jail may read besides Node.js without npm, the framework's worker files and all that the
#       commands and `env` name, which is found by itself: a path that only the program knows),
#       `env`, `limits` and `startMs`. A step is `{ name, argv, diagnostics?, shows? }`; `diagnostics` is
#       `true`, or `{ unit = "utf-16"; }` for a tool whose columns count UTF-16 units, not bytes;
#       `shows` lists the pictures that the step leaves in its directory, by name (`[ "*.svg" ]`).
#       `check' names the step that a pause in typing runs the steps up to, for their diagnostics: it goes with
#       `lsp' in the worker's `serves', and must not run the reader's program.
#       The worker is declared in `source' with `remote = { }`; its entry (command and
#       closure: store paths, so never in the package, D74) goes to `passthru.native`,
#       a file beside the package that `assemble' hashes into the manifest's
#       `remote.build'. `mkRemoteEngines' and `checkLanguageRemote' pass it on.
#   lib.mkLanguageNpm pkgs { package, name, version ? <the manifest's> }
#       A language's built package directory as an npm package (D88), as `paidia package --npm'
#       writes it: `package.json` (version and licence from the manifest), a README, and `cdn/`, a
#       one-package built directory (`index.json` with the manifest's hash, the
#       package, `blobs/`, the framework's frame documents). The same tarball serves
#       `npm install`, `paidia site` and a CDN that mirrors npm.
#   lib.checkLanguage pkgs package { diagnostic?, hover?, completion?, inlayHints?,
#                                    signatureHelp?, definition?, wordCompletion?, invalid? }
#       A derivation that runs the conformance kit (packages/conformance) on
#       `package' under Node.js and fails if anything does (`paidia check`). The
#       options are the kit's (docs/guide.md, "The conformance kit").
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
#   lib.checkExercises pkgs { package, src, output ? null, mode ? "tests" }
#       A derivation that runs a site's cells and exercises under `src' on
#       `package' in every worker variant and fails if one does not behave, or if
#       none ran (`paidia exercises`, docs/plan.md D60, D67, docs/building.md).
#       `output' is the output that answers an exercise's tests, where not those that say so
#       in the manifest (`tests', D193); `mode' is
#       "tests" (the template fails every check, the solution passes them) or
#       "gaps" (no tests file: the template runs, the solution runs clean).
#
#   lib.mkPages pkgs { site, playgrounds, engines ? null, args ? [ ] }
#       The built `site' with the playgrounds of its pages finished (`paidia pages`,
#       docs/plan.md D195, docs/building.md), by the packages of the built directory
#       `playgrounds'. With `engines' (`mkRemoteEngines') the packages they hold run through a
#       loopback remote, such as those with no browser variant. `args' are further options of
#       the command.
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
#   checks.package-command    `paidia package' gives what `lib.mkLanguage' and `lib.mkLanguageNpm' do
#   checks.echo-conformance   the kit on its own hand-written fixture
#   checks.echo-remote-conformance   the same, through a loopback remote
{ lib, withSystem, ... }:
let
  # Only what the builder and the kit import, without tests.
  toolsFiles = [
    ../packages/protocol
    ../packages/data
    ../packages/build
    ../packages/core
    ../packages/kernel
    ../packages/frame/world.ts
    ../packages/sandbox
    ../packages/conformance
    # The module report of `paidia site' and `paidia check' (D124): the table and the size tool.
    ../packages/element/modules.ts
    ../packages/element/sizes.ts
    ../packages/element/chunks.ts
    # The licence texts that `paidia site' puts beside the elements (D235).
    ../packages/element/notices.ts
    # `paidia theme' (D83): the preset code, not the builder page or the generated CSS.
    ../packages/themes/theme.ts
    ../packages/themes/presets.ts
    ../packages/themes/values.ts
  ]
  # The files of the frame that the kernel's browser entry imports, which the session
  # (core/lsp-session.ts) loads.
  ++ importClosure [ ../packages/kernel/index.ts ];
  withoutTests = lib.fileset.unions (
    [
      (lib.fileset.fileFilter (f: lib.hasSuffix ".test.ts" f.name || f.name == "fixtures") ../packages)
    ]
    ++ import ./_lib/repository-tools.nix
  );
  tools = lib.fileset.toSource {
    root = ../.;
    fileset = lib.fileset.difference (lib.fileset.unions toolsFiles) withoutTests;
  };

  nodejsOf = import ./_lib/nodejs.nix;

  # The builder imports no npm package (checks.language-inputs), so this is all it reads.
  importClosure = import ./_lib/import-closure.nix { inherit lib; };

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
  remoteFiles = toolsFiles ++ [
    ../packages/headers
    ../packages/serve
    ../packages/remote
    ../packages/worker
    # The remote reports the train's version (`paidia.version`) in `GET /info`.
    ../package.json
  ];
  remoteTools = lib.fileset.toSource {
    root = ../.;
    fileset = lib.fileset.difference (lib.fileset.unions remoteFiles) withoutTests;
  };

  # What `lib.mkPages' runs. Apart from `tools', so that a change to the static view or the
  # fences checks no language again.
  pagesFiles = [
    ../packages/headers
    ../packages/markdown/fences.ts
    ../packages/markdown/mdx.ts
    ../packages/markdown/option-names.ts
    ../packages/static
  ];
  pagesTools = lib.fileset.toSource {
    root = ../.;
    fileset = lib.fileset.difference (lib.fileset.unions (toolsFiles ++ pagesFiles)) withoutTests;
  };
  remotePagesTools = lib.fileset.toSource {
    root = ../.;
    fileset = lib.fileset.difference (lib.fileset.unions (remoteFiles ++ pagesFiles)) withoutTests;
  };

  # The entries of the workers that run natively (`remote' of mkLanguage, D99), by worker
  # id, as `paidia engines --native' and `assemble --native' read them: the command (its
  # first words are Node and the framework's worker files, then the program's own
  # arguments), the closure a jail may read and the rest. `{engine}' in an argument stands
  # for the build's directory.
  nativeEntries =
    pkgs: id: remote:
    withSystem pkgs.stdenv.hostPlatform.system (
      { config, ... }:
      let
        node = (nodejsOf pkgs).slim;
        cli = "${config.packages.remote-world}/packages/build/native-cli.ts";
        step = s: "${s.name}=${builtins.toJSON s.argv}";
        entry =
          worker: w:
          let
            command =
              if w ? exec then
                [
                  "${node}/bin/node"
                  cli
                  "worker"
                  "exec"
                  "{engine}"
                  worker
                  "--file"
                  w.exec.file
                ]
                ++ lib.concatMap (s: [
                  "--step"
                  (step s)
                ]) w.exec.steps
                ++ lib.concatMap (
                  s:
                  let
                    d = s.diagnostics or false;
                  in
                  # `true', or what the tool's columns count: { unit = "utf-16"; }.
                  lib.optionals (d != false) [
                    "--diagnostics"
                    (if d ? unit then "${s.name}=${d.unit}" else s.name)
                  ]
                ) w.exec.steps
                ++ lib.concatMap (
                  s:
                  lib.optionals (s ? shows) [
                    "--shows"
                    "${s.name}=${builtins.toJSON s.shows}"
                  ]
                ) w.exec.steps
                ++ lib.optionals (w.exec ? check) [
                  "--check"
                  w.exec.check
                ]
                ++ lib.optionals (w.exec ? maxOutput) [
                  "--max-output"
                  (toString w.exec.maxOutput)
                ]
              else if w ? lsp then
                [
                  "${node}/bin/node"
                  cli
                  "worker"
                  "lsp"
                  "{engine}"
                  worker
                  "--"
                ]
                ++ w.lsp
              else
                w.command;
            closure = pkgs.closureInfo {
              rootPaths = [
                node
                config.packages.remote-world
                # Nix finds every store path in it: the programs and what they need.
                (pkgs.writeText "command" (builtins.toJSON plain))
              ]
              ++ (w.closure or [ ]);
            };
            plain = {
              inherit command;
            }
            // lib.optionalAttrs (w ? env) { inherit (w) env; }
            // lib.optionalAttrs (w ? limits) { inherit (w) limits; };
          in
          {
            inherit plain closure;
          };
        entries = lib.mapAttrs entry remote;
      in
      pkgs.runCommand "playground-${id}-native" { nativeBuildInputs = [ pkgs.jq ]; } ''
        echo '{}' > entries.json
        ${lib.concatStringsSep "\n" (
          lib.mapAttrsToList (worker: e: ''
            jq --arg id ${lib.escapeShellArg worker} \
               --argjson entry ${lib.escapeShellArg (builtins.toJSON e.plain)} \
               --rawfile paths ${e.closure}/store-paths \
               '.[$id] = ($entry + {closure: ($paths | split("\n") | map(select(. != "")))})' \
               entries.json > next.json
            mv next.json entries.json
          '') entries
        )}
        cp entries.json $out
      ''
    );

  # The entry `w' of the worker `id' as `mkLanguage' was given it, or what is wrong with it.
  checkedRemote =
    source: id: w:
    let
      worker = lib.findFirst (x: x.id == id) null source.workers;
      lsp = lib.elem "lsp" worker.serves;
      wrong = message: throw "mkLanguage: remote.${id}: ${message}";
      unknown = known: given: lib.concatStringsSep ", " (lib.subtractLists known (lib.attrNames given));
      ways = lib.intersectLists [ "exec" "lsp" "command" ] (lib.attrNames w);
      others = unknown [
        "exec"
        "lsp"
        "command"
        "closure"
        "env"
        "limits"
        "startMs"
      ] w;
      inExec = unknown [
        "file"
        "steps"
        "check"
        "maxOutput"
      ] w.exec;
      inSteps = lib.concatMapStringsSep "" (unknown [
        "name"
        "argv"
        "diagnostics"
        "shows"
      ]) w.exec.steps;
      marked = s: (s.diagnostics or false) != false;
      inDiagnostics = lib.concatMapStringsSep "" (
        s: lib.optionalString (lib.isAttrs (s.diagnostics or false)) (unknown [ "unit" ] s.diagnostics)
      ) w.exec.steps;
      # The steps that a check runs: those up to the one that `check' names.
      names = map (s: s.name) w.exec.steps;
      checked = lib.take (1 + lib.lists.findFirstIndex (n: n == w.exec.check) (-1) names) w.exec.steps;
    in
    if worker == null then
      wrong "the source has no worker of this name"
    else if others != "" then
      wrong "unknown: ${others}"
    else if lib.length ways != 1 then
      wrong "give one of `exec', `lsp' and `command'"
    else if !(w ? exec) then
      w
    else if inExec != "" then
      wrong "exec: unknown: ${inExec}"
    else if inSteps != "" then
      wrong "exec: a step: unknown: ${inSteps}"
    else if inDiagnostics != "" then
      wrong "exec: a step: diagnostics: unknown: ${inDiagnostics}"
    else if lsp && !(w.exec ? check) then
      wrong "the worker serves `lsp': name the step that checks the code (exec.check), or leave `lsp' out of `serves'"
    else if !lsp && w.exec ? check then
      wrong "exec.check needs `lsp' in the worker's `serves'"
    else if w.exec ? check && checked == [ ] then
      wrong "exec.check names no step: ${w.exec.check}"
    else if w.exec ? check && !lib.any marked checked then
      wrong "exec.check: neither ${w.exec.check} nor a step before it has `diagnostics'"
    else
      w;

  mkLanguage =
    pkgs:
    {
      src,
      source,
      id ? source.id,
      # A file over this many bytes is stored as parts of at most that size (default 16 MiB).
      partBytes ? null,
      # Whether the package also holds its grammar compiled (D121), and the node_modules with Shiki
      # that compiles it.
      compileGrammar ? true,
      nodeModules ? withSystem pkgs.stdenv.hostPlatform.system (
        { config, ... }: config.packages.node-modules
      ),
      # The workers that run natively on a remote (see the header, D99); none by default.
      remote ? { },
    }:
    let
      native = nativeEntries pkgs id (lib.mapAttrs (checkedRemote source) remote);
      # A worker that runs natively declares it in the manifest (its entry's hash is added
      # by `assemble'); one with no browser variant runs nowhere else.
      declared = source // {
        workers = map (
          w:
          if remote ? ${w.id} then
            w
            // {
              remote =
                (w.remote or { })
                // lib.optionalAttrs (remote.${w.id} ? startMs) { inherit (remote.${w.id}) startMs; };
            }
          else
            w
        ) source.workers;
      };
    in
    pkgs.runCommand "playground-${id}"
      {
        nativeBuildInputs = [ (nodejsOf pkgs).nodejs ];
        # A package directory is static files: a store path in one fails the build (D74).
        allowedReferences = [ ];
        sourceJson = builtins.toJSON (declared // { inherit id; });
        passAsFile = [ "sourceJson" ];
        # The entries hold store paths: beside the package, never in it.
        passthru = lib.optionalAttrs (remote != { }) { inherit native; };
      }
      ''
        ${
          if !compileGrammar then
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
        } ${lib.optionalString (!compileGrammar) "--no-compile-grammar"} ${
          lib.optionalString (remote != { }) "--native ${native}"
        } ${src} $out $sourceJsonPath
      '';

  # What `lib.mkLanguageNpm' runs: the command, and what its `package' imports: the site builder,
  # the headers, the sandbox's switches, the pure data and the protocol layer (packages.echo-npm
  # builds with it).
  npmLanguageTools = lib.fileset.toSource {
    root = ../.;
    fileset = lib.fileset.difference (lib.fileset.unions [
      ../packages/protocol
      ../packages/data
      ../packages/build
      ../packages/headers
      ../packages/sandbox
      # The site builder's names of the licence texts (D235).
      ../packages/element/notices.ts
    ]) withoutTests;
  };

  mkLanguageNpm =
    pkgs:
    {
      package,
      name,
      version ? null,
    }:
    withSystem pkgs.stdenv.hostPlatform.system (
      { config, ... }:
      pkgs.runCommand "playground-npm-${package.name}"
        {
          nativeBuildInputs = [ (nodejsOf pkgs).nodejs ];
          # Static files: a store path in one fails the build (D74).
          allowedReferences = [ ];
        }
        ''
          node ${npmLanguageTools}/packages/build/cli.ts package ${package} $out \
            --frames ${config.packages.frame} \
            --npm ${lib.escapeShellArg (name + lib.optionalString (version != null) "@${version}")}
        ''
    );

  checkLanguage =
    pkgs: package: options:
    withSystem pkgs.stdenv.hostPlatform.system (
      { config, ... }:
      pkgs.runCommand "check-${package.name}"
        {
          nativeBuildInputs = [ (nodejsOf pkgs).nodejs ];
          optionsJson = builtins.toJSON options;
          passAsFile = [ "optionsJson" ];
        }
        ''
          # ES modules find packages beside them, not through NODE_PATH.
          cp -r ${tools} kit
          chmod -R u+w kit
          ln -s ${config.packages.node-modules}/node_modules kit/node_modules
          node kit/packages/build/cli.ts check ${package} $optionsJsonPath
          touch $out
        ''
    );

  checkLanguageRemote =
    pkgs: package: options:
    withSystem pkgs.stdenv.hostPlatform.system (
      { config, ... }:
      pkgs.runCommand "check-remote-${package.name}"
        {
          nativeBuildInputs = [ (nodejsOf pkgs).nodejs ];
          optionsJson = builtins.toJSON options;
          passAsFile = [ "optionsJson" ];
        }
        ''
          cp -r ${remoteTools} kit
          chmod -R u+w kit
          ln -s ${config.packages.node-modules}/node_modules kit/node_modules
          cli=$PWD/kit/packages/build/cli.ts
          node $cli engines ${package} engines --node ${(nodejsOf pkgs).slim}/bin/node --cli $cli ${
            lib.optionalString (package ? native) "--native ${package.native}"
          }
          node $cli check ${package} $optionsJsonPath --engines engines
          touch $out
        ''
    );

  # A directory of engines for a remote (`paidia engines`, D71): each
  # package as `<id>.<build>/`, whose hosted workers run through the world
  # alone (`packages.remote-world`: Node without npm and a few files) and
  # whose jails may read the closure of those two. `passthru.closure` is that
  # closure (`closureInfo`), for engines of another kind.
  mkRemoteEngines =
    pkgs: packages:
    withSystem pkgs.stdenv.hostPlatform.system (
      { config, ... }:
      let
        node = (nodejsOf pkgs).slim;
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
            --closure ${closure}/store-paths ${
              lib.optionalString (package ? native) "--native ${package.native}"
            }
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
    # How it copies the source and replaces the directory it writes (D212).
    "packages/build/output.ts"
    # What it says goes through this one file of `data` (D243).
    "packages/data/printable.ts"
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
        nativeBuildInputs = [ (nodejsOf pkgs).nodejs ];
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
      output ? null,
      mode ? "tests",
    }:
    withSystem pkgs.stdenv.hostPlatform.system (
      { config, ... }:
      pkgs.runCommand "check-exercises-${package.name}"
        { nativeBuildInputs = [ (nodejsOf pkgs).nodejs ]; }
        ''
          cp -r ${tools} kit
          chmod -R u+w kit
          ln -s ${config.packages.node-modules}/node_modules kit/node_modules
          node kit/packages/build/cli.ts exercises ${package} ${src} ${
            lib.optionalString (output != null) "--output ${lib.escapeShellArg output}"
          } --mode ${lib.escapeShellArg mode}
          touch $out
        ''
    );

  mkPages =
    pkgs:
    {
      site,
      playgrounds,
      engines ? null,
      args ? [ ],
    }:
    withSystem pkgs.stdenv.hostPlatform.system (
      { config, ... }:
      pkgs.runCommand "pages" { nativeBuildInputs = [ (nodejsOf pkgs).nodejs ]; } ''
        cp -r ${if engines == null then pagesTools else remotePagesTools} kit
        chmod -R u+w kit
        ln -s ${config.packages.node-modules}/node_modules kit/node_modules
        cp -r ${site} $out
        chmod -R u+w $out
        node kit/packages/build/cli.ts pages $out ${playgrounds} ${
          lib.optionalString (engines != null) "--engines ${engines}"
        } ${lib.escapeShellArgs args}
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
      mkPages
      ;
  };

  config.perSystem =
    { config, pkgs, ... }:
    let
      echoDir = ../packages/conformance/fixtures/echo;
      echo = mkLanguage pkgs {
        src = echoDir;
        source = lib.importJSON (echoDir + "/source.json");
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
        documentContext = {
          text = "include lib/a.echo";
          files = [
            {
              name = "lib/a.echo";
              text = "fine";
            }
          ];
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
        makeWrapper ${(nodejsOf pkgs).nodejs}/bin/node $out/bin/paidia --add-flags $out/lib/packages/build/cli.ts
      '';

      # The echo fixture as an npm package (`lib.mkLanguageNpm`, D88).
      packages.echo-npm = mkLanguageNpm pkgs {
        package = echo;
        name = "echo-language";
      };

      # The kit options for the echo fixture (packages.echo, modules/dev/playgrounds.nix).
      packages.echo-kit-options = pkgs.writeText "echo-kit-options.json" (builtins.toJSON echoOptions);

      # The two ways to a package, without Nix and with it, give the same files (D212).
      checks.package-command =
        pkgs.runCommand "check-package-command" { nativeBuildInputs = [ config.packages.remote-kit ]; }
          ''
            paidia package ${echoDir} package
            diff -r package ${echo}
            paidia package ${echoDir} npm --npm echo-language --frames ${config.packages.frame}
            diff -r npm ${config.packages.echo-npm}
            touch $out
          '';

      checks.echo-conformance = checkLanguage pkgs echo echoOptions;
      checks.echo-remote-conformance = checkLanguageRemote pkgs echo echoOptions;
    };
}
