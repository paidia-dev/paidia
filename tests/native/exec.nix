{
  pkgs,
  paidia,
  myTool,
}:
let
  my-language = paidia.lib.mkLanguage pkgs {
    src = ./playground; # source.json, the grammar and the examples
    source = pkgs.lib.importJSON ./playground/source.json;
    remote.exec = {
      exec = {
        file = "main.src"; # the code is saved as this, in a directory of each run's own
        steps = [
          {
            name = "build";
            argv = [
              "${myTool}/bin/mytool"
              "check"
              "{file}"
            ];
            diagnostics = true; # `main.src:3:5: error: …` is drawn on the code
          }
          {
            name = "run";
            argv = [
              "${myTool}/bin/mytool"
              "run"
              "{file}"
            ];
            shows = [ "*.svg" ]; # pictures that the program leaves in its directory
          }
        ];
        check = "build"; # runs while the reader types, so it must not run the program
      };
      limits.memoryMiB = 256;
    };
  };
in
{
  packages = { inherit my-language; };
  checks.my-language = paidia.lib.checkLanguageRemote pkgs my-language {
    diagnostic.text = "1\ntwo";
    documentContext = {
      text = "include lib/two.src";
      files = [
        {
          name = "lib/two.src";
          text = "2";
        }
      ];
    };
    endless.text = "endless";
  };
}
