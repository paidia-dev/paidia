// The variant that needs nothing: counts alone.
importScripts("server.js");
serveCount(function () {
  var n = 0;
  for (var i = 0; i < 2000; i++) n++;
  return "one worker counted " + n;
});
