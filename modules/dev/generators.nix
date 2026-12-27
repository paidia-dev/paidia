# The generators that docs/generators.md names for playgrounds with a fence's words (docs/plan.md D195),
# with the output they really write: a book of mdBook and a site of Hugo, each with an exercise,
# built here and finished by `lib.mkPages'. Hugo's render hook is the one that the document shows.
#
#   checks.generators           each page has its playgrounds with all their parts, and a solution
#                               is nowhere a block that a reader sees
{ config, lib, ... }:
let
  flakeLib = config.flake.lib;
  # The exercise, each fence its words as the generator takes them.
  fence = info: text: ''
    ```echo ${info}
    ${text}
    ```
  '';
  exercise =
    words:
    lib.concatStringsSep "\n" [
      "# One"
      (fence (words "setup") "echo first")
      (fence (words "hint") ''Say "it" & <b>.'')
      (fence (words "solution") "echo solved")
      (fence (words "expected") "hello, echo first\necho solved")
      (fence (words ''playground id=area title="An area"'') "echo <try>")
      (fence (words "playground untested") "echo last")
      (fence "" "echo plain")
    ];
in
{
  perSystem =
    { config, pkgs, ... }:
    let
      finish =
        site:
        flakeLib.mkPages pkgs {
          inherit site;
          playgrounds = flakeLib.mkPlaygrounds pkgs { packages = [ config.packages.echo ]; };
          args = [
            "--base"
            "/docs/paidia/"
          ];
        };
      book = pkgs.runCommand "book" { nativeBuildInputs = [ pkgs.mdbook ]; } ''
        mkdir -p book/src
        printf '[book]\ntitle = "A book"\n' > book/book.toml
        printf -- '- [One](one.md)\n' > book/src/SUMMARY.md
        cp ${pkgs.writeText "one.md" (exercise lib.id)} book/src/one.md
        mdbook build book --dest-dir $out
      '';
      # Hugo takes a fence's words as attributes in braces: `playground id=area' is
      # `{.playground id=area}'.
      hugo = pkgs.runCommand "hugo-site" { nativeBuildInputs = [ pkgs.hugo ]; } ''
        mkdir -p site/content site/layouts/_default/_markup
        printf 'baseURL = "https://example.org/"\ntitle = "A site"\n' > site/hugo.toml
        echo '<!doctype html><title>{{ .Title }}</title>{{ .Content }}' > site/layouts/_default/single.html
        sed -n '/^```go-html-template$/,/^```$/p' ${../../docs/generators.md} | sed '1d;$d' \
          > site/layouts/_default/_markup/render-codeblock.html
        [ -s site/layouts/_default/_markup/render-codeblock.html ]
        cp ${
          pkgs.writeText "one.md" (
            exercise (words: "{.${lib.replaceStrings [ " untested" ] [ " .untested" ] words}}")
          )
        } site/content/one.md
        hugo --quiet --source site --destination $out
      '';
    in
    {
      checks.generators = pkgs.runCommand "check-generators" { } ''
        for page in ${finish book}/one.html ${finish book}/print.html ${finish hugo}/one/index.html; do
          echo "$page"
          has() { grep -qF -- "$1" $page || { echo "no $1"; cat $page; exit 1; }; }
          [ "$(grep -o '<paidia-playground ' $page | wc -l)" = 2 ] || { cat $page; exit 1; }
          has '<script type="module" src="/docs/paidia/element/define.js"></script>'
          has '<paidia-playground language="echo" base="/docs/paidia/" id="area" title="An area" data-pg-name="Echo">'
          has '<span class="pg-t-keyword">echo</span> &lt;try&gt;'
          has '<template data-setup>echo first</template>'
          has '<template data-hint>Say "it" &amp; &lt;b&gt;.</template>'
          has '<template data-solution>echo solved</template>'
          [ "$(grep -o 'echo solved' $page | wc -l)" = 1 ] || { cat $page; exit 1; }
          if grep -E 'data-build|data-expected|data-meta|language-echo (setup|hint|solution|expected|playground)' $page; then exit 1; fi
        done
        touch $out
      '';
    };
}
