// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * The English catalogue and the helpers a page's first paint needs (docs/plan.md D103, D130).
 * The checks of a catalogue are in `messages.ts`: a page loads them for a language other than
 * English, and a bundler takes them in for a site that registers words of its own
 * (`registerMessages`, `packages/core/i18n.ts`).
 */
import type { Messages } from "./messages.ts";

/** Whether a catalogue's key is metadata (`$lang`, `@name`, `@dir`), not a text. */
export const isMetaKey = (key: string): boolean => key.startsWith("$") || key.startsWith("@");

/**
 * The tag `Intl`'s formatters take for a language (D103): the tag itself where the runtime has
 * that language, else English. Left to itself, `Intl` takes the runtime's default locale, which
 * follows the reader's system: Latin, which no runtime has, would get Arabic's six plural
 * categories on an Arabic system. Support is asked of `Intl.PluralRules` alone, for every
 * formatter: V8, SpiderMonkey and JavaScriptCore give them one set of ICU locales. Throws a
 * `RangeError` for a string that is no language tag.
 */
export const intlLocale = (tag: string): string =>
  Intl.PluralRules.supportedLocalesOf(tag).length > 0 ? tag : "en";

/** The English catalogue: the one that is always there. Frozen: a text is added here, not at run time. */
export const english: Readonly<Messages> = Object.freeze({
  run: "Run",
  activate: "Activate",
  runOn: "Run on {host}",
  downloadSize: "({size})",
  downloadWords: "{action}: downloads {name}, {size}",
  loadingLanguage: "Loading {name}…",
  loadingLanguageUnnamed: "Loading the language…",
  stop: "Stop",
  reset: "Reset",
  undoReset: "Undo reset",
  undo: "Undo",
  redo: "Redo",
  edit: "Edit",
  examples: "Examples",
  vimKeys: "Vim keys",
  pin: "Pin",
  format: "Format",
  rename: "Rename",
  codeActions: "Code actions",
  stepBack: "Step back",
  step: "Step",
  stepTo: "Step to cursor",
  copy: "Copy",
  copyOutput: "Copy output",
  copied: "Copied",
  download: "Download",
  inputStdin: "Input",
  inputArgv: "Arguments",
  inputWaiting: "Waiting for input",
  inputFrom: "{output}: {prompt}",
  inputEnd: "End of input",
  inputTimed: "The run's time limit counts again while it waits.",
  inputAsks: "Left empty, the program asks while it runs",
  inputCannotPause: "Here a program cannot pause for input: type it before Run.",
  jsFallback: "JavaScript fallback",
  missingFeatures: "This browser lacks {features}",
  degraded: "Here {name} runs without {features}.",
  variantLacks: "Here {name} runs a build that lacks:",
  outputsLabel: "Outputs",
  filesLabel: "Files beside the code",
  exampleN: "Example {n}",

  packageNotLoaded: "The package did not load.",
  downloading: "Downloading {name}…",
  downloadingUnnamed: "Downloading the language…",
  downloadingPercent: "Downloading {name}… {percent}",
  downloadingPercentUnnamed: "Downloading the language… {percent}",
  starting: "Starting {name}…",
  startingUnnamed: "Starting the language…",
  restarting: "Restarting {name}…",
  restartingUnnamed: "Restarting the language…",
  engineFailed: "The engine could not start.",
  noVariant: "This language cannot run here.",
  serverStarting: "Starting the language server…",
  serverFailed: "The language server failed.",
  remoteTitle: "Run on the site's server",
  remoteConsent: "Running this sends your code to {host}, which runs it for this site. Send it?",
  remoteSend: "Send and run",
  remoteCancel: "Cancel",
  remoteCheckTitle: "Check the code on the site's server",
  remoteCheckConsent:
    "Checking your code as you type sends it to {host}, which does the checking for this site. Send it there?",
  remoteCheckSend: "Check code on {host}",
  remoteCheckCancel: "Not now",
  remoteQueued: "Waiting for room on {host}: place {place}…",
  remoteMaintenance: "{host} is down for maintenance. Try again in {seconds} s.",

  running: "Running",
  progress: "{what}…",
  progressTime: "{what}… {time}",
  timedOut: "Stopped: it took too long. The engine was restarted.",
  timedOutOver: "Stopped: it took too long (over {time}). The engine was restarted.",
  timedOutStep: "Stopped: {step} took too long. The engine was restarted.",
  timedOutStepOver: "Stopped: {step} took too long (over {time}). The engine was restarted.",
  couldNotRun: "Could not run.",
  couldNotRunWhy: "Could not run: {message}",
  stopped: "Stopped.",
  outputTooLong: "Stopped: the output was too long.",
  srRunning: "Running…",
  srTimedOut: "Stopped: it ran too long.",
  srError: "Finished with an error.",
  srFinished: "Finished.",
  srReset: "The code was reset. This can be undone.",

  refresh: "Refresh",
  pressRun: "Press Run.",
  nothingToShow: "Nothing to show.",
  layingOutGraph: "Laying out the graph…",
  downloadSvg: "Download SVG",
  graphLabel_one: "A graph of {count} node",
  graphLabel_other: "A graph of {count} nodes",
  passed: "Passed:",
  failed: "Failed:",
  prelude: "prelude",
  needsRenderer: "This output needs a renderer the page does not have ({kind}).",
  couldNotDraw: "This output could not be drawn: {message}",
  imageTooLarge: "Image not shown: too many pixels.",
  compareNone: "No differences.",
  compareWaiting: "Nothing to compare yet: run both outputs, or pin a result and run again.",
  comparePinned: "Pinned",
  goalN: "Goal {n} of {total}",
  noGoals: "No goals.",
  goToDefinition: "Go to definition",
  tagged: "Terms with details",

  editorLabel: "Code",
  editorLabelNamed: "{name} code",
  preludeToggle_one: "Prelude ({count} line)",
  preludeToggle_other: "Prelude ({count} lines)",
  markInserted: "inserted",
  markDeleted: "deleted",
  markMarked: "marked",
  uses: "Uses:",
  keysIndent: "Tab indents; Escape, then Tab, leaves the editor.",
  keysType: "{mod}+I reads the problem or the type at the cursor.",
  keysProblems: "F8 goes to the next problem, {mod}+Shift+M lists them.",
  keysSearch: "{mod}+F searches the code.",
  keysRun: "{mod}+Enter runs the code.",
  lineNote: "Line {line}: {text}.",
  modControl: "Control",
  modCommand: "Command",
  nothingYet: "Nothing yet: the language server is not running.",
  hoverNoServer: "This language has no language server.",
  hoverNothing: "Nothing to say here.",
  hoverServerStarting: "The language server is starting.",
  phraseControlCharacter: "Control character",
  phraseCompletions: "Completions",
  phraseSelectionDeleted: "Selection deleted",
  phraseClose: "close",
  phraseRenameTo: "New name",
  phraseReferences: "References",
  phraseNoReferences: "No references found",
  phraseCodeActions: "Code actions",
  phraseNoCodeActions: "No code actions here",
  phraseError: "Error: {text}",
  phraseWarning: "Warning: {text}",
  phraseInformation: "Information: {text}",
  phraseHint: "Hint: {text}",
  phraseProblems: "Problems",
  phraseNoProblems: "No problems",
  phraseFind: "Find",
  phraseNext: "next",
  phrasePrevious: "previous",
  phraseMatchCase: "match case",
  phraseRegexp: "regexp",
  phraseByWord: "by word",
  phraseReplace: "replace",
  phraseReplaceAll: "replace all",
  phraseCurrentMatch: "current match",
  phraseOnLine: "on line",
  phraseReplacedLine: "replaced match on line {line}",
  phraseReplacedAll: "matches replaced: {n}",

  sessionLabel_one: "Session {name} · {count} run",
  sessionLabel_other: "Session {name} · {count} runs",
  sessionRun: "Run {n}",
  sessionRunEdited: "Run {n} (edited since run)",
  sessionReset: "Reset session",
  sessionLostTimeout: "The session was reset: a run took longer than {time}.",
  sessionLostCrash: "The session was reset: the engine stopped.",
  sessionRerun: "Run all again",

  sizeB: "{n} B",
  sizeKB: "{n} kB",
  sizeMB: "{n} MB",
  durationSeconds: "{s} s",
  durationMinutes: "{m} min {s} s",
} satisfies Messages);

/** Texts by key: a catalogue, the English one, or what an element overrides. */
export type Texts = Readonly<Record<string, string | undefined>>;

/** The text under a key that is data, such as a plural family with its suffix; its own keys only. */
export const textOf = (texts: Texts, key: string): string | undefined =>
  Object.hasOwn(texts, key) ? texts[key] : undefined;
