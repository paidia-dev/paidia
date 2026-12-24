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
          config.fileSets.site
        ];
        script = "node packages/element/build.ts dist";
        installPhase = "cp -r dist $out";
      };
    };
}
