# The λ-calculus as a native command-line tool, the native template (templates/native,
# docs/plan.md D99): how a site wraps a compiler it cannot port to a browser. The tool is
# the Rust template's crate as a program (`lambda check|run <file>`, packages.lambda-template-rust-cli),
# which prints its errors as `file:line:col: error: message`, as a compiler does; the reader's
# code is checked and run by it on a remote the site operates, in its jail, by
# `paidia worker exec`. A language with a tool of its own starts from a copy of templates/native
# and of this file: replace the two commands and the closure.
#
#   packages.native-template            the package, built by lib.mkLanguage: no browser
#                                       variant, one worker that declares `remote`; its entry
#                                       (the commands, the tool's closure) is
#                                       `passthru.native`, beside the package and never in it
#   checks.native-template-conformance  the conformance kit on the package, every worker
#                                       through a loopback remote (lib.checkLanguageRemote)
#
# The tool is this repository's own, so the template needs no third-party toolchain: its
# closure is the binary, the C library and the compiler's runtime (7 store paths with Node and
# the worker files). A jail binds exactly those, read-only (docs/remote.md).
{ config, lib, ... }:
let
  inherit (config.flake.lib) mkLanguage checkLanguageRemote;
in
{
  perSystem =
    { config, pkgs, ... }:
    let
      dir = ../../templates/native;
      lambda = config.packages.lambda-template-rust-cli;
      native-template = mkLanguage pkgs {
        id = "native-template";
        src = dir;
        source = lib.importJSON (dir + "/source.json");
        nodeModules = config.packages.node-modules;
        remote.exec = {
          # The reader's code is saved as main.lam in the jail's working directory.
          exec = {
            file = "main.lam";
            steps = [
              {
                name = "build";
                # The checker: its `main.lam:3:4: error: …` lines become diagnostics on the code.
                argv = [
                  "${lambda}/bin/lambda"
                  "check"
                  "{file}"
                ];
                diagnostics = true;
              }
              {
                name = "run";
                argv = [
                  "${lambda}/bin/lambda"
                  "run"
                  "{file}"
                ];
              }
            ];
          };
          closure = [ lambda ];
          limits = {
            memoryMiB = 256;
            cpuSeconds = 20;
          };
        };
      };
    in
    {
      packages.native-template = native-template;
      checks.native-template-conformance = checkLanguageRemote pkgs native-template { };
    };
}
