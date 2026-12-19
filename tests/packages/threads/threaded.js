// The variant that needs threads: its counter is an ES module that starts module workers, as an
// Emscripten `-pthread` build's is.
importScripts("server.js");
playground.starting(
  import(playground.url("lib/count.mjs")).then(function (module) {
    serveCount(module.count);
  }),
);
