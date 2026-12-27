# `nix run .#brotli-decoder': packages/kernel/brotli/decoder-wasm.ts, brotli's
# decoder as WebAssembly in base64, which a page loads for a file that is
# stored as brotli (docs/plan.md D19). It is compiled from brotli's own sources
# in nixpkgs, with clang and no C library. Run it from the repository's root;
# `checks.brotli-decoder' fails when the committed file is not what it writes,
# as after an update of nixpkgs that moves brotli or clang.
{ lib, ... }:
{
  perSystem =
    { pkgs, ... }:
    let
      src = lib.fileset.toSource {
        root = ../../packages/kernel/brotli;
        fileset = lib.fileset.unions [
          ../../packages/kernel/brotli/decoder.c
          ../../packages/kernel/brotli/include
          ../../packages/kernel/brotli/LICENSE
        ];
      };
      brotli = pkgs.brotli.src;
      printed = pkgs.runCommand "decoder-wasm.ts" { } ''
        ${pkgs.llvmPackages.clang-unwrapped}/bin/clang \
          --target=wasm32 -nostdlib -Os -flto -DNDEBUG \
          -mbulk-memory -msign-ext -mnontrapping-fptoint \
          -I ${src}/include -I ${brotli}/c/include \
          -fuse-ld=${pkgs.lld}/bin/wasm-ld -Wl,--no-entry -Wl,--strip-all \
          -o decoder.wasm ${src}/decoder.c ${brotli}/c/dec/*.c ${brotli}/c/common/*.c
        cmp ${brotli}/LICENSE ${src}/LICENSE
        {
          # REUSE-IgnoreStart
          echo '// SPDX-License-Identifier: (MIT OR Apache-2.0) AND MIT'
          # REUSE-IgnoreEnd
          echo '/**'
          echo ' * Brotli ${pkgs.brotli.version}'"'"'s decoder as WebAssembly, in base64. Printed from ./decoder.c by'
          echo ' * `nix run .#brotli-decoder`: never edited. Brotli is under the licence beside this file (./LICENSE).'
          echo ' */'
          echo 'export const DECODER ='
          echo "  \"$(base64 -w0 decoder.wasm)\";"
        } > $out
      '';
      file = "packages/kernel/brotli/decoder-wasm.ts";
      write = pkgs.writeShellApplication {
        name = "brotli-decoder";
        text = "install -m 644 ${printed} ${file}";
      };
    in
    {
      apps.brotli-decoder = {
        type = "app";
        program = "${write}/bin/brotli-decoder";
        meta.description = "Rewrite ${file} from brotli's sources";
      };

      checks.brotli-decoder = pkgs.runCommand "brotli-decoder-current" { } ''
        cmp ${printed} ${../../packages/kernel/brotli/decoder-wasm.ts} \
          || { echo "${file} is not what brotli's sources give; run nix run .#brotli-decoder" >&2; exit 1; }
        touch $out
      '';
    };
}
