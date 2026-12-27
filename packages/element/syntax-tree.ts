import { type ESTree, parseSync } from "vite";

/** The syntax tree of a built module, for the build's own checks. */
export function parsed(code: string): ESTree.Program {
  const { program, errors } = parseSync("module.js", code);
  if (errors[0]) throw new SyntaxError(errors[0].message);
  return program;
}
