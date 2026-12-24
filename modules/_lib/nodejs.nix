# The Node.js of every build, check and program, by its place in a package set: `nodejs' with npm,
# `slim' without, for a closure that a jail reads. The one place that names the version: the option
# `nodejs' of modules/node-modules.nix is this one, and so is what the functions of `lib' run, of the
# package set that their caller gives.
pkgs: {
  nodejs = pkgs.nodejs_24;
  slim = pkgs.nodejs-slim_24;
}
