# The custom element (packages/element, docs/plan.md D10):
#
#   packages.element   the elements' directory: define.js, the other entries
#                      and their chunks (packages/element/build.ts)
{
  perSystem =
    { config, lib, ... }:
    {
      packages.element = config.npmTask {
        name = "element";
        sources = lib.fileset.unions [
          config.fileSets.npm
          # Not the remote's server (D71): no page holds it.
          (lib.fileset.difference config.fileSets.packages ../packages/remote)
        ];
        script = "node packages/element/build.ts dist";
        installPhase = "cp -r dist $out";
      };
    };
}
