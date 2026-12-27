// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Every use of a deprecated name in the files of a tsconfig, one per line:
 *
 *   node .claude/skills/update-framework/deprecated.ts [tsconfig.json]
 *
 * TypeScript knows them from `@deprecated` in a package's types. An editor strikes them through; `tsc` says nothing.
 */
import { relative } from "node:path";
import ts from "typescript";

const config = process.argv[2] ?? "tsconfig.json";
const project = ts.getParsedCommandLineOfConfigFile(
  config,
  {},
  {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic(problem) {
      throw new Error(ts.flattenDiagnosticMessageText(problem.messageText, " "));
    },
  },
);
if (!project) throw new Error(`${config}: no such file`);

const service = ts.createLanguageService({
  ...ts.sys,
  useCaseSensitiveFileNames: () => ts.sys.useCaseSensitiveFileNames,
  getCompilationSettings: () => project.options,
  getScriptFileNames: () => project.fileNames,
  getScriptVersion: () => "0",
  getScriptSnapshot(file) {
    const text = ts.sys.readFile(file);
    return text === undefined ? undefined : ts.ScriptSnapshot.fromString(text);
  },
  getDefaultLibFileName: ts.getDefaultLibFilePath,
});
for (const name of project.fileNames)
  for (const { file, start, messageText, reportsDeprecated } of service.getSuggestionDiagnostics(
    name,
  ))
    if (reportsDeprecated && file) {
      const { line } = file.getLineAndCharacterOfPosition(start ?? 0);
      const said = ts.flattenDiagnosticMessageText(messageText, " ");
      console.log(`${relative("", name)}:${line + 1}: ${said}`);
    }
