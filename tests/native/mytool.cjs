// SPDX-License-Identifier: MIT OR Apache-2.0
// The tool that the examples of docs/guide.md, "A toolchain that runs on a remote", wrap: a language whose
// program is a number to add on each line. `include <file>` reads another program, `plot` draws the sums as
// plot.svg, `endless` prints and has no end.
//
//   mytool check <file>     what is wrong, as `file:line:column: error: message` on stderr
//   mytool run <file>       prints the sum
//   mytool steps <file>     as run, and writes each line's number and sum to the file descriptor 3, as JSON
const { readFileSync, writeFileSync, writeSync } = require("node:fs");

const [command, main] = process.argv.slice(2);
const sums = [];
let wrong = false;

function read(file) {
  for (const [i, text] of readFileSync(file, "utf8").split("\n").entries()) {
    const [, blank, line] = /^(\s*)(.*?)\s*$/.exec(text);
    const fail = (message) => {
      console.error(`${file}:${i + 1}:${blank.length + 1}: error: ${message}`);
      wrong = true;
    };
    if (line === "" || line.startsWith("#")) continue;
    if (line.startsWith("include ")) {
      try {
        read(line.slice(8));
      } catch {
        fail(`there is no ${line.slice(8)}`);
      }
    } else if (line === "plot" && command !== "check") {
      const points = sums.map((sum, x) => `${x * 10},${100 - sum}`).join(" ");
      writeFileSync(
        "plot.svg",
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><title>The sums</title><polyline points="${points}" fill="none" stroke="currentColor"/></svg>`,
      );
    } else if (line === "endless" && command !== "check") for (;;) writeSync(1, "on and on\n");
    else if (/^-?\d+$/.test(line)) {
      sums.push((sums.at(-1) ?? 0) + Number(line));
      if (command === "steps" && file === main)
        writeSync(3, `${JSON.stringify({ line: i, sum: sums.at(-1) })}\n`);
    } else if (line !== "plot" && line !== "endless") fail(`${line} is no number`);
  }
}

read(main);
if (wrong) process.exitCode = 1;
else if (command !== "check") console.log(sums.at(-1) ?? 0);
