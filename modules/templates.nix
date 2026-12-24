# The templates for `nix flake init' (docs/plan.md D212): each is a directory of templates/ that builds
# wherever it is put, with a flake of its own. This repository builds them from the same files
# (modules/templates/templates.nix).
#
#   nix flake init -t github:paidia-dev/paidia#typescript   (the default), #rust, #native
{ lib, ... }:
{
  flake.templates =
    let
      templates =
        lib.mapAttrs
          (name: description: {
            path = ../templates + "/${name}";
            inherit description;
            welcomeText = "`README.md` says how to build it. The route from here: https://github.com/paidia-dev/paidia/blob/main/docs/guide.md";
          })
          {
            typescript = "A language for in-browser playgrounds, its server in TypeScript";
            rust = "A language for in-browser playgrounds, its server in Rust built to WebAssembly";
            native = "A language for playgrounds that a command-line tool runs, on a server of yours";
          };
    in
    templates // { default = templates.typescript; };
}
