# The functions and forms of `flake.lib' that no package of this repository uses, so that
# they are run here and not first in a language's own repository (docs/plan.md D72):
#
#   checks.native-forms         `mkLanguage's `remote' in its `command' and `lsp' forms (D99), as
#                               one package with a runner and a language server, through a
#                               loopback remote (lib.checkLanguageRemote); the `exec' form is
#                               checks.native-template-conformance. Both forms start the same
#                               program, written on `@paidia/worker' from the node_modules that
#                               `lib.npmWorkerOverrides' gives (D82), as a language's own would be.
#   checks.native-refused       what `mkLanguage's `remote' refuses while Nix evaluates it: `exec' with
#                               `lsp' and no `check', and the other way round (D248), a name it does not know, a
#                               worker that the source lacks
#   checks.native-exec, checks.native-worker
#                               the two packages of docs/guide.md, "A toolchain that runs on a remote",
#                               whose blocks are the files of tests/native (packages/build/guide.test.ts)
#   checks.engines-closure      what the engines of `lib.mkRemoteEngines' let a jail read, one
#                               hosted and one native: no npm, no Corepack
#   checks.template-exercises   `lib.checkExercises' on the TypeScript template: its examples as
#                               cells, and one exercise without tests (`mode = "gaps"')
#   checks.pages                `lib.mkPages' on a page of three playgrounds (docs/plan.md D195): the
#                               notes of one and the outputs of two, one of which only a remote
#                               runs, by one call with `engines'
#   checks.language-module      the module of `lib.mkLanguageModule', imported by a site
#                               (lib.checkFlakeModule)
{ config, lib, ... }:
let
  flakeLib = config.flake.lib;
  native = ../../templates/native;
in
{
  perSystem =
    { config, pkgs, ... }:
    let
      version = "0.0.0";
      scoped = {
        "@paidia/protocol" = "*";
        "@paidia/worker" = "*";
      };
      package = {
        name = "native-forms";
        inherit version;
        dependencies = scoped;
      };
      packageLock = {
        inherit (package) name version;
        lockfileVersion = 3;
        requires = true;
        packages = {
          "" = package;
        }
        // lib.mapAttrs' (name: _: lib.nameValuePair "node_modules/${name}" { inherit version; }) scoped;
      };
      overrides = flakeLib.npmWorkerOverrides pkgs;
      nodeModules = pkgs.importNpmLock.buildNodeModules {
        inherit package packageLock;
        inherit (config) nodejs;
        derivationArgs = {
          npmDeps = pkgs.importNpmLock {
            inherit package packageLock;
            inherit (overrides) packageSourceOverrides;
          };
          inherit (overrides) env;
        };
      };
      program = pkgs.writeTextDir "server.mjs" ''
        import { serve, stdioEndpoint } from "@paidia/worker";
        serve(
          {
            name: "native-forms",
            outputs: [{ id: "run", title: "Output", triggers: ["run"], kinds: ["text/plain"] }],
            hover: (document) => `''${new URL(document.uri).protocol} ''${document.text.length} characters`,
            produce: { run: ({ document }) => ({ status: "ok", items: [{ kind: "text/plain", data: document.text }] }) },
          },
          stdioEndpoint(),
        );
      '';
      server = pkgs.runCommand "native-forms-server" { } ''
        cp -r ${program} $out
        chmod u+w $out
        ln -s ${nodeModules}/node_modules $out/node_modules
      '';
      command = [
        "${(import ../_lib/nodejs.nix pkgs).slim}/bin/node"
        "${server}/server.mjs"
      ];
      closure = [ server ];
      grammar = "native-template.tmLanguage.json";
      example = "examples/identity.lam";
      native-forms = nativeForms {
        runner = { inherit command closure; };
        server = {
          lsp = command;
          inherit closure;
        };
      };
      nativeForms =
        remote:
        flakeLib.mkLanguage pkgs {
          inherit remote;
          id = "native-forms";
          src = lib.fileset.toSource {
            root = native;
            fileset = lib.fileset.unions [
              (native + "/${grammar}")
              (native + "/${example}")
            ];
          };
          source = {
            name = "Native forms";
            version = "1.0.0";
            aliases = [ ];
            extensions = [ ".lam" ];
            grammar = {
              scopeName = "source.native-template";
              path = grammar;
            };
            workers = [
              {
                id = "runner";
                serves = [ "outputs" ];
                variants = [ ];
              }
              {
                id = "server";
                serves = [ "lsp" ];
                variants = [ ];
              }
            ];
            outputs = [
              {
                id = "run";
                title = "Output";
                triggers = [ "run" ];
                kinds = [ "text/plain" ];
              }
            ];
            # The runner prints the code back.
            examples = [
              {
                name = "Identity";
                path = example;
                expected = example;
              }
            ];
            license = "0BSD";
          };
        };
      examples = ../../templates/typescript/examples;
      guide = {
        inherit pkgs;
        paidia.lib = flakeLib;
        myTool = pkgs.writeScriptBin "mytool" ''
          #!${lib.getExe config.nodejs}
          ${builtins.readFile ../../tests/native/mytool.cjs}'';
      };
    in
    {
      checks.native-forms = flakeLib.checkLanguageRemote pkgs native-forms {
        # The bridge of the `lsp' form names a document to the server as a file.
        hover = {
          text = "abc";
          line = 0;
          character = 1;
          contains = "file: 3 characters";
        };
      };
      checks.native-exec = (import ../../tests/native/exec.nix guide).checks.my-language;
      checks.native-worker =
        (import ../../tests/native/worker.nix (guide // { inherit nodeModules; })).checks.my-language;
      checks.native-refused =
        let
          exec = more: {
            exec = {
              file = "main.lam";
              steps = [ (step { diagnostics = true; }) ];
            }
            // more;
          };
          step =
            more:
            {
              name = "build";
              argv = [ "x" ];
            }
            // more;
          evaluates = remote: (builtins.tryEval (nativeForms remote).drvPath).success;
          check.check = "build";
        in
        assert evaluates {
          runner = exec { };
          server = exec check;
        };
        assert !evaluates { runner = exec check; };
        assert !evaluates { server = exec { }; };
        assert !evaluates { runner = exec { chekc = "build"; }; };
        assert !evaluates { server = exec { check = "biuld"; }; };
        assert !evaluates { server = lib.recursiveUpdate (exec check) { exec.steps = [ (step { }) ]; }; };
        assert !evaluates { runner = exec { steps = [ (step { diagnostics.units = "utf-16"; }) ]; }; };
        assert evaluates { runner = exec { steps = [ (step { diagnostics.unit = "utf-16"; }) ]; }; };
        assert !evaluates { runer = exec { }; };
        pkgs.runCommand "check-native-refused" { } "touch $out";
      checks.engines-closure =
        let
          engines = flakeLib.mkRemoteEngines pkgs [
            config.packages.echo
            config.packages.native-template
          ];
          closure = pkgs.closureInfo { rootPaths = [ engines ]; };
        in
        pkgs.runCommand "check-engines-closure" { } ''
          grep -q -- '-nodejs-slim-' ${closure}/store-paths
          if grep -E -- '-(npm|corepack)$|-nodejs-[0-9]' ${closure}/store-paths; then
            echo 'a jail could read the packages above' >&2
            exit 1
          fi
          touch $out
        '';
      checks.pages =
        let
          pages = flakeLib.mkPages pkgs {
            site = pkgs.writeTextDir "docs/index.html" ''
              <!doctype html>
              <paidia-playground language="echo" precompute>here</paidia-playground>
              <paidia-playground language="native-template" precompute>\x. x</paidia-playground>
              <paidia-playground language="echo" notes><pre>abc
              </pre><template data-notes>[{"kind":"hover","range":{"start":{"line":0,"character":1},"end":{"line":0,"character":1}}}]</template></paidia-playground>
            '';
            playgrounds = flakeLib.mkPlaygrounds pkgs {
              packages = [
                config.packages.echo
                config.packages.native-template
              ];
            };
            engines = flakeLib.mkRemoteEngines pkgs [ config.packages.native-template ];
          };
        in
        pkgs.runCommand "check-pages" { } ''
          page=${pages}/docs/index.html
          [ "$(grep -o '<template data-outputs>' $page | wc -l)" = 2 ] || { cat $page; exit 1; }
          grep -q '"text":"echo: 3 characters"' $page || { cat $page; exit 1; }
          touch $out
        '';
      checks.language-module = flakeLib.checkFlakeModule pkgs {
        id = "echo";
        module = flakeLib.mkLanguageModule {
          id = "echo";
          package = config.packages.echo;
        };
      };
      checks.template-exercises = flakeLib.checkExercises pkgs {
        package = config.packages.lambda-template;
        mode = "gaps";
        src = pkgs.runCommand "template-exercises" { } ''
          mkdir -p $out/gap
          cp ${examples}/church.lam ${examples}/identity.lam $out
          cp ${examples}/identity.lam $out/gap/template.lam
          cp ${examples}/church.lam $out/gap/solution.lam
        '';
      };
    };
}
