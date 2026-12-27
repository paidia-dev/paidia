# The `paidia' command as a program (docs/plan.md D67, D212):
#
#   packages.paidia (and packages.default)
#       `nix run <this flake> -- package build dist': the npm package `@paidia/core' with the
#       packages it needs at run time, and Node.js. It has the package's `cdn/', so that
#       `paidia site' and `paidia package --npm' find the frames and the elements by themselves.
#       MIT OR Apache-2.0: the remote (AGPL-3.0-or-later) is not in it, as it is not in
#       `@paidia/core' (packages.remote-kit has both, for machines that run engines).
#   checks.paidia
#       that program, started: its version, a package built and checked by it, a site, the frame
#       documents and an engine each written twice into one directory, and no file of the remote in it
#   checks.paidia-oldest-node
#       the same on Node.js 22, the oldest that the npm packages allow (`engines.node', D150): all else
#       here runs on the newest
{
  perSystem =
    {
      config,
      lib,
      pkgs,
      ...
    }:
    let
      inherit ((lib.importJSON ../package.json).paidia) version;
      echo = ../packages/conformance/fixtures/echo;

      # `paidia' of `program', started.
      started =
        name: program:
        pkgs.runCommand name { nativeBuildInputs = [ program ]; } ''
          [ "$(paidia --version)" = ${version} ]
          paidia package ${echo} package
          diff -r package ${config.packages.echo}
          paidia check package
          paidia package ${echo} npm --npm echo-language
          # Twice: the command's own files and the package are the store's, which nobody may write,
          # and each of these is written again over itself.
          for again in 1 2; do
            paidia site site npm --base /
            paidia frames frames
            paidia engines ${config.packages.echo} engines
          done
          paidia verify site --base / --host none
          remote=$(find ${config.packages.paidia}/ -path '*@paidia/remote*')
          [ -z "$remote" ] || { echo "the remote (AGPL-3.0-or-later) is in the package: $remote" >&2; exit 1; }
          touch $out
        '';
    in
    {
      packages.default = config.packages.paidia;

      packages.paidia =
        pkgs.runCommand "paidia-${version}"
          {
            pname = "paidia";
            inherit version;
            nativeBuildInputs = [
              config.nodejs
              pkgs.makeWrapper
            ];
            meta = {
              description = "Builds, checks and serves language packages and in-browser code playgrounds";
              homepage = "https://github.com/paidia-dev/paidia";
              license = with lib.licenses; [
                mit
                asl20
              ];
              mainProgram = "paidia";
            };
          }
          ''
            modules=$out/lib/node_modules
            mkdir -p $modules/@paidia
            ${lib.concatMapStringsSep "\n" (id: "cp -r ${config.packages."npm-${id}"} $modules/@paidia/${id}") [
              "core"
              "protocol"
              "worker"
            ]}
            chmod -R u+w $modules
            node ${./_command/dependencies.ts} ${config.packages.node-modules}/node_modules $modules @paidia/core
            makeWrapper ${lib.getExe config.nodejs} $out/bin/paidia \
              --add-flags $modules/@paidia/core/dist/build/cli.js
          '';

      checks.paidia = started "check-paidia" config.packages.paidia;
      checks.paidia-oldest-node = started "check-paidia-oldest-node" (
        pkgs.writeShellScriptBin "paidia" ''
          exec ${lib.getExe pkgs.nodejs-slim_22} ${config.packages.paidia}/lib/node_modules/@paidia/core/dist/build/cli.js "$@"
        ''
      );
    };
}
