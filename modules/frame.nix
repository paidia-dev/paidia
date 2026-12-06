# The sandbox frame documents (packages/frame/build.ts, docs/plan.md D6):
#
#   packages.frame   frame/<policy>/<hash>.html for wasm, eval, plain and render
#                    (D68), and frames.json (their paths and their meta and
#                    header policies), which the site build reads
#
# Vite bundles the frame's script, so this runs with node_modules.
{
  perSystem =
    { config, lib, ... }:
    {
      packages.frame = config.npmTask {
        name = "frame";
        sources = lib.fileset.unions [
          config.fileSets.npm
          (lib.fileset.difference ../packages/frame (
            lib.fileset.fileFilter (f: lib.hasSuffix ".test.ts" f.name) ../packages/frame
          ))
          ../packages/protocol
          ../packages/sandbox
        ];
        script = "node packages/frame/build.ts dist";
        installPhase = "cp -r dist $out";
      };
    };
}
