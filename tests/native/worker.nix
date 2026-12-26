{
  pkgs,
  paidia,
  myTool,
  nodeModules,
}:
let
  # One file, with the packages that it imports: the jail holds no node_modules.
  worker = pkgs.runCommand "my-language-worker.mjs" { nativeBuildInputs = [ pkgs.esbuild ]; } ''
    cp ${./worker.js} worker.js
    ln -s ${nodeModules}/node_modules .
    esbuild worker.js --bundle --platform=node --format=esm --outfile=$out
  '';
  my-language = paidia.lib.mkLanguage pkgs {
    src = ./playground;
    source = pkgs.lib.importJSON ./playground/source.json // {
      workers = [
        {
          id = "runner";
          serves = [ "outputs" ];
          variants = [ ];
        }
      ];
      readsFiles = false;
      examples = [
        {
          name = "A sum";
          path = "examples/sum.src";
          expected = "examples/steps.expected";
        }
      ];
      outputs = [
        {
          id = "run";
          title = "Output";
          triggers = [ "run" ];
          timeoutMs = 10000;
          kinds = [
            "text/x-ansi"
            "text/plain"
            "application/vnd.playground.trace+json"
          ];
        }
      ];
    };
    remote.runner = {
      command = [
        "${pkgs.nodejs-slim}/bin/node"
        "${worker}"
        "${myTool}/bin/mytool"
      ];
      limits.memoryMiB = 256;
    };
  };
in
{
  packages = { inherit my-language; };
  checks.my-language = paidia.lib.checkLanguageRemote pkgs my-language { endless.text = "endless"; };
}
