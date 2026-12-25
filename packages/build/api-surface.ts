/**
 * The public surface of the npm packages, held to a committed baseline (docs/plan.md D102): what a
 * user of the packed tarballs gets, so a release that removes or changes a name says so.
 *
 *   node packages/build/api-surface.ts <tarballs-dir> [--update]
 *
 * The surface, one line per name (`api-golden/<file>.txt`, a key, a tab, its value):
 *
 * - for each package of `PACKAGES`, its export map and bin (`export <subpath>`, `bin <name>`), and
 *   for each subpath with types, every exported name with its declaration as the packed `.d.ts`
 *   files state it (`name <subpath> <name>`), resolved through the export map by the TypeScript
 *   compiler as a bundler resolves it; an interface, class, enum or object type gives a line
 *   without its members and one per member (`<name>.<member>`); a class exported as a type alone
 *   is `type class <name>`; a subpath outside the semver
 *   guarantee (`OUTSIDE_SEMVER`, D150) is one line, `subpath <subpath>`, with none of its names;
 * - a type computed from a value's type, one that names a `typeof` (`const METHOD:
 *   Published<typeof ROWS>`, `type Item = Infer<typeof item>`, not generic), is the type the
 *   compiler computes, its unions sorted: its
 *   members are the computed type's, and the value is not recorded, only what its types name; so
 *   a change of the value that leaves the computed type equal is no change;
 * - every declaration those types name that no export gives (`internal <name>`, in the package
 *   that declares it), the same way, and what its own types name; a path inside a package
 *   (`import("../x.ts").T`) is printed as `T`, so moving a file changes no line; where a declaration
 *   names such a one as its file imports it (`import { X as Y }`), `internal Y` says so;
 * - `core-data.txt`: from the core's tarball, the custom elements' attributes, properties, events,
 *   states, parts, slots and CSS properties (`custom-elements.json`, descriptions left out); from
 *   the sources it is built from, the theme tokens every preset sets (`packages/themes`), the
 *   English catalogue's keys (`locales/en.json`), and the attribute tables with their types, words
 *   and the notations of content that may set them (`packages/data/attributes.ts`; the columns
 *   `type`, `values` and `content`, not the shells' own).
 *
 * Without `--update` it prints each added, removed and changed line, a removed or changed one as
 * breaking, and fails on any; `--update` rewrites the baseline. The version is not part of the
 * surface: the bump changes no line.
 */
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import ts from "typescript";
import {
  ATTRIBUTES,
  type AttributeRow,
  CONTROL_ATTRIBUTES,
  GLOBAL_CONTENT,
  OUTPUT_ATTRIBUTES,
  TABS_ATTRIBUTES,
} from "../data/attributes.ts";
import { THEMED } from "../themes/theme.ts";
import {
  names,
  OUTSIDE_SEMVER,
  type PackageId,
  PACKAGES,
  packageOfTarball,
  root,
} from "./npm-common.ts";

/** One file of the baseline: its lines by key. */
export type Surface = Map<string, string>;

export const GOLDEN = join(import.meta.dirname, "api-golden");

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

/** The lines of a surface, sorted by key. */
export function render(surface: Surface): string {
  const keys = [...surface.keys()].sort();
  return keys.map((k) => `${k}\t${surface.get(k)}\n`).join("");
}

export function parse(text: string): Surface {
  const out: Surface = new Map();
  for (const line of text.split("\n")) {
    if (line === "") continue;
    const tab = line.indexOf("\t");
    out.set(line.slice(0, tab), line.slice(tab + 1));
  }
  return out;
}

export interface Difference {
  added: string[];
  removed: string[];
  changed: { key: string; was: string; now: string }[];
}

/** What changed from `before` to `after`, by file and key. */
export function diff(
  before: ReadonlyMap<string, Surface>,
  after: ReadonlyMap<string, Surface>,
): Difference {
  const d: Difference = { added: [], removed: [], changed: [] };
  const files = new Set([...before.keys(), ...after.keys()]);
  for (const file of [...files].sort()) {
    const was = before.get(file) ?? new Map<string, string>();
    const now = after.get(file) ?? new Map<string, string>();
    for (const [key, value] of now) {
      const old = was.get(key);
      if (old === undefined) d.added.push(`${file}: ${key}`);
      else if (old !== value) d.changed.push({ key: `${file}: ${key}`, was: old, now: value });
    }
    for (const key of was.keys()) if (!now.has(key)) d.removed.push(`${file}: ${key}`);
  }
  return d;
}

/** The report of a difference; empty when there is none. */
export function report(d: Difference): string {
  const out: string[] = [];
  for (const k of d.removed) out.push(`breaking: removed ${k}`);
  for (const c of d.changed)
    out.push(`breaking: changed ${c.key}\n  was: ${c.was}\n  now: ${c.now}`);
  for (const k of d.added) out.push(`added ${k}`);
  return out.join("\n");
}

/** What the baseline says of a name of a subpath outside the semver guarantee (D150). */
export const OUTSIDE = "outside the semver guarantee";

const MODIFIERS = /^(?:export\s+)?(?:default\s+)?(?:declare\s+)?/;
const printer = ts.createPrinter({ removeComments: true });
/** A path inside a package (`import("../model/core-port.ts").X`): moving a file is no change. */
const RELATIVE_IMPORT = /import\("\.{1,2}\/[^"]*"\)\./g;
/** The file a node the compiler built is printed in: it has no text of its own. */
const BUILT = ts.createSourceFile("built.d.ts", "", ts.ScriptTarget.ESNext);

function print(node: ts.Node, file: ts.SourceFile): string {
  return oneLine(printer.printNode(ts.EmitHint.Unspecified, node, file)).replace(
    RELATIVE_IMPORT,
    "",
  );
}

/** Whether a type names a value's type (`typeof x`) anywhere inside it. */
const namesValue = (node: ts.Node): boolean =>
  ts.isTypeQueryNode(node) || (ts.forEachChild(node, namesValue) ?? false);

/**
 * The declared type of a variable, property or type alias that is computed from a value's type:
 * one that names a `typeof` (`Published<typeof ROWS>`, `Infer<typeof item>`, `(typeof
 * STATUSES)[number]`). What a user
 * gets is the type the compiler computes, so that is what the baseline records (D102): a change
 * of the value that leaves the computed type equal changes no line.
 */
function computedType(node: ts.Node): ts.TypeNode | undefined {
  const type =
    ts.isVariableDeclaration(node) ||
    ts.isPropertySignature(node) ||
    ts.isPropertyDeclaration(node) ||
    ts.isTypeAliasDeclaration(node)
      ? node.type
      : undefined;
  // A generic over it, an index into it or its keys; a bare `typeof f` stays as written.
  const computes =
    type !== undefined &&
    (ts.isTypeReferenceNode(type)
      ? (type.typeArguments?.some(namesValue) ?? false)
      : (ts.isIndexedAccessTypeNode(type) || ts.isTypeOperatorNode(type)) && namesValue(type));
  return computes && !generic(node) ? type : undefined;
}

/** Whether a declaration or one it is in takes type parameters: its type is not one type. */
function generic(node: ts.Node | undefined): boolean {
  for (let n = node; n !== undefined; n = n.parent)
    if (
      (ts.isTypeAliasDeclaration(n) || ts.isInterfaceDeclaration(n) || ts.isClassDeclaration(n)) &&
      (n.typeParameters?.length ?? 0) > 0
    )
      return true;
  return false;
}

/**
 * The type the compiler computes for a type node, as a node it built (printed in `BUILT`). The
 * compiler orders a union's members as it first met each, which an unrelated change can move:
 * they are sorted by their text.
 */
function computedNode(checker: ts.TypeChecker, type: ts.TypeNode): ts.TypeNode | undefined {
  const built = checker.typeToTypeNode(
    checker.getTypeFromTypeNode(type),
    type,
    ts.NodeBuilderFlags.NoTruncation |
      ts.NodeBuilderFlags.InTypeAlias |
      ts.NodeBuilderFlags.IgnoreErrors,
  );
  if (built === undefined) return undefined;
  const f = ts.factory;
  const text = (n: ts.Node) => print(n, BUILT);
  const [sorted] = ts.transform<ts.TypeNode>(built, [
    (context) => {
      const visit = (n: ts.Node): ts.Node => {
        const v = ts.visitEachChild(n, visit, context);
        if (!ts.isUnionTypeNode(v)) return v;
        const types = [...v.types].sort((a, b) => {
          const [x, y] = [text(a), text(b)];
          return x < y ? -1 : x > y ? 1 : 0;
        });
        return f.updateUnionTypeNode(v, f.createNodeArray(types));
      };
      return (root) => visit(root) as ts.TypeNode;
    },
  ]).transformed;
  return sorted;
}

/** A declaration with its type replaced. */
function withType(node: ts.Node, type: ts.TypeNode): ts.Node {
  const f = ts.factory;
  if (ts.isVariableDeclaration(node))
    return f.updateVariableDeclaration(node, node.name, node.exclamationToken, type, undefined);
  if (ts.isPropertySignature(node))
    return f.updatePropertySignature(node, node.modifiers, node.name, node.questionToken, type);
  if (ts.isPropertyDeclaration(node))
    return f.updatePropertyDeclaration(
      node,
      node.modifiers,
      node.name,
      node.questionToken ?? node.exclamationToken,
      type,
      undefined,
    );
  if (ts.isTypeAliasDeclaration(node))
    return f.updateTypeAliasDeclaration(node, node.modifiers, node.name, node.typeParameters, type);
  return node;
}

/** `const`, `let` or `var`, for a variable's declaration. */
function keywordOf(decl: ts.VariableDeclaration): string {
  const list = decl.parent;
  if (!ts.isVariableDeclarationList(list)) return "var";
  return list.flags & ts.NodeFlags.Const ? "const" : list.flags & ts.NodeFlags.Let ? "let" : "var";
}

type Member = ts.TypeElement | ts.ClassElement | ts.EnumMember;

/**
 * The object type a type is, holds as an array's element (`{ … }[]`), or passes as the one object
 * argument of a generic (`Readonly<{ … }>`, `Schema<{ … }>`), nested: the type with that object
 * emptied, and its members.
 */
function objectIn(
  type: ts.TypeNode | undefined,
): { emptied: ts.TypeNode; members: readonly ts.TypeElement[] } | undefined {
  const f = ts.factory;
  if (type === undefined) return undefined;
  if (ts.isTypeLiteralNode(type))
    return { emptied: f.createTypeLiteralNode([]), members: type.members };
  if (ts.isArrayTypeNode(type) || ts.isParenthesizedTypeNode(type)) {
    const o = objectIn(ts.isArrayTypeNode(type) ? type.elementType : type.type);
    if (o === undefined) return undefined;
    return {
      emptied: ts.isArrayTypeNode(type)
        ? f.updateArrayTypeNode(type, o.emptied)
        : f.updateParenthesizedType(type, o.emptied),
      members: o.members,
    };
  }
  // `Schema<{ … }>`, or as the compiler prints a name out of scope, `import("…").Schema<{ … }>`.
  if (!(ts.isTypeReferenceNode(type) || ts.isImportTypeNode(type)) || !type.typeArguments)
    return undefined;
  const inner = type.typeArguments.map((a) => objectIn(a));
  const found = inner.filter((x) => x !== undefined);
  if (found.length !== 1) return undefined;
  const at = inner.findIndex((x) => x !== undefined);
  const [only] = found;
  if (only === undefined) return undefined;
  const args = f.createNodeArray(type.typeArguments.map((a, k) => (k === at ? only.emptied : a)));
  return {
    emptied: ts.isTypeReferenceNode(type)
      ? f.updateTypeReferenceNode(type, type.typeName, args)
      : f.updateImportTypeNode(
          type,
          type.argument,
          type.attributes,
          type.qualifier,
          args,
          type.isTypeOf,
        ),
    members: only.members,
  };
}

/** A declaration with members: the same declaration with none, and its members. */
function split(node: ts.Node): { header: ts.Node; members: readonly Member[] } | undefined {
  const f = ts.factory;
  if (ts.isInterfaceDeclaration(node))
    return {
      header: f.updateInterfaceDeclaration(
        node,
        node.modifiers,
        node.name,
        node.typeParameters,
        node.heritageClauses,
        [],
      ),
      members: node.members,
    };
  if (ts.isClassDeclaration(node))
    return {
      header: f.updateClassDeclaration(
        node,
        node.modifiers,
        node.name,
        node.typeParameters,
        node.heritageClauses,
        [],
      ),
      members: node.members,
    };
  if (ts.isEnumDeclaration(node))
    return {
      header: f.updateEnumDeclaration(node, node.modifiers, node.name, []),
      members: node.members,
    };
  if (ts.isTypeAliasDeclaration(node)) {
    const o = objectIn(node.type);
    return (
      o && {
        header: f.updateTypeAliasDeclaration(
          node,
          node.modifiers,
          node.name,
          node.typeParameters,
          o.emptied,
        ),
        members: o.members,
      }
    );
  }
  if (ts.isVariableDeclaration(node)) {
    const o = objectIn(node.type);
    return (
      o && {
        header: f.updateVariableDeclaration(
          node,
          node.name,
          node.exclamationToken,
          o.emptied,
          node.initializer,
        ),
        members: o.members,
      }
    );
  }
  if (ts.isPropertySignature(node)) {
    const o = objectIn(node.type);
    return (
      o && {
        header: f.updatePropertySignature(
          node,
          node.modifiers,
          node.name,
          node.questionToken,
          o.emptied,
        ),
        members: o.members,
      }
    );
  }
  if (ts.isPropertyDeclaration(node)) {
    const o = objectIn(node.type);
    return (
      o && {
        header: f.updatePropertyDeclaration(
          node,
          node.modifiers,
          node.name,
          node.questionToken ?? node.exclamationToken,
          o.emptied,
          node.initializer,
        ),
        members: o.members,
      }
    );
  }
  return undefined;
}

/** A member's key: its name, or `()`, `new()`, `[]` for a signature. */
function memberKey(m: Member, file: ts.SourceFile): string {
  if (ts.isCallSignatureDeclaration(m)) return "()";
  if (ts.isConstructSignatureDeclaration(m) || ts.isConstructorDeclaration(m)) return "new()";
  if (ts.isIndexSignatureDeclaration(m)) return "[]";
  const name = m.name;
  if (name === undefined) return "?";
  if (ts.isPrivateIdentifier(name)) return name.text;
  return file === BUILT ? print(name, file) : name.getText(file);
}

/**
 * A declaration's lines under `key`: one line, or for an interface, class, enum or object type a
 * line for the declaration without its members and one for each member, nested object types
 * split again (`Name.member.inner`).
 */
function declarationLines(
  checker: ts.TypeChecker,
  decl: ts.Node,
  key: string,
  top: boolean,
  file: ts.SourceFile = decl.getSourceFile(),
): [string, string][] {
  const prefix = top && ts.isVariableDeclaration(decl) ? `${keywordOf(decl)} ` : "";
  const text = (n: ts.Node) => `${prefix}${print(n, file).replace(top ? MODIFIERS : /^/, "")}`;
  let parts = split(decl);
  let members = file;
  if (parts === undefined && file !== BUILT) {
    // A type computed from a value's type: the computed type, its members as an object's.
    const written = computedType(decl);
    const built = written && computedNode(checker, written);
    if (built !== undefined) {
      const o = objectIn(built);
      if (o === undefined) return [[key, text(withType(decl, built))]];
      parts = { header: decl, members: o.members };
      members = BUILT;
    }
  }
  if (parts === undefined) return [[key, text(decl)]];
  const out: [string, string][] = [[key, text(parts.header)]];
  const byKey = new Map<string, Member[]>();
  for (const m of parts.members) {
    const k = memberKey(m, members);
    byKey.set(k, [...(byKey.get(k) ?? []), m]);
  }
  for (const [k, ms] of byKey) {
    const [only] = ms;
    if (ms.length === 1 && only !== undefined)
      out.push(...declarationLines(checker, only, `${key}.${k}`, false, members));
    else out.push([`${key}.${k}`, ms.map((m) => print(m, members)).join(" ; ")]);
  }
  return out;
}

/** The kinds of symbol a declaration names, as against a member or a type parameter. */
const DECLARED =
  ts.SymbolFlags.Class |
  ts.SymbolFlags.Interface |
  ts.SymbolFlags.TypeAlias |
  ts.SymbolFlags.Enum |
  ts.SymbolFlags.Variable |
  ts.SymbolFlags.Function |
  ts.SymbolFlags.Module;

/** The declared symbol behind an alias. */
function target(checker: ts.TypeChecker, s: ts.Symbol): ts.Symbol {
  return s.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(s) : s;
}

/** Whether an export gives a name to types alone (`export type { Cells }`), at any step to its declaration. */
function typeOnly(checker: ts.TypeChecker, s: ts.Symbol): boolean {
  for (let at: ts.Symbol | undefined = s; at && at.flags & ts.SymbolFlags.Alias; ) {
    if (at.declarations?.some(ts.isTypeOnlyImportOrExportDeclaration)) return true;
    at = checker.getImmediateAliasedSymbol(at);
  }
  return false;
}

/** What a symbol is, under `key`: its declarations' lines, merged by key; for a module its names. */
function symbolLines(
  checker: ts.TypeChecker,
  exported: ts.Symbol,
  key: string,
): [string, string][] {
  const symbol = target(checker, exported);
  if (symbol.flags & ts.SymbolFlags.ValueModule && symbol.valueDeclaration !== undefined) {
    const inner = checker.getExportsOfModule(symbol).map((s) => s.name);
    return [[key, `namespace { ${inner.sort().join(", ")} }`]];
  }
  const decls = symbol.declarations ?? [];
  if (decls.length === 0)
    return [
      [
        key,
        checker.typeToString(
          checker.getTypeOfSymbol(symbol),
          undefined,
          ts.TypeFormatFlags.NoTruncation,
        ),
      ],
    ];
  const merged = new Map<string, string[]>();
  for (const d of decls)
    for (const [k, v] of declarationLines(checker, d, key, true))
      merged.set(k, [...(merged.get(k) ?? []), v]);
  return [...merged].map(([k, vs]) => [k, vs.join(" ; ")]);
}

/**
 * The symbols a declaration's types name: references, `extends`, `typeof`, `import("…").X`. A
 * value named inside a computed type (`computedType`) is `through`: the computed type is
 * recorded in its place, and only what the value's own types name is followed.
 */
function referenced(
  checker: ts.TypeChecker,
  decls: readonly ts.Node[],
): { symbol: ts.Symbol; as: string; through: boolean }[] {
  const out: { symbol: ts.Symbol; as: string; through: boolean }[] = [];
  const visit = (n: ts.Node, through: boolean) => {
    let at: ts.Node | undefined;
    if (ts.isTypeReferenceNode(n)) at = n.typeName;
    else if (ts.isExpressionWithTypeArguments(n)) at = n.expression;
    else if (ts.isTypeQueryNode(n)) at = n.exprName;
    else if (ts.isImportTypeNode(n)) at = n.qualifier;
    if (at !== undefined) {
      const name = ts.isQualifiedName(at)
        ? at.right
        : ts.isPropertyAccessExpression(at)
          ? at.name
          : at;
      const s = checker.getSymbolAtLocation(name);
      if (s !== undefined)
        out.push({
          symbol: target(checker, s),
          as: name.getText(),
          through: through && ts.isTypeQueryNode(n),
        });
    }
    const computed = computedType(n);
    ts.forEachChild(n, (child) => visit(child, through || child === computed));
  };
  for (const d of decls) visit(d, false);
  return out;
}

/**
 * A file with no exports that augments other modules' types (a framework's JSX or component
 * types): each interface member it declares, by its path (`vue.GlobalComponents."paidia-output"`).
 */
function augmentations(file: ts.SourceFile): [string, string][] {
  const out: [string, string][] = [];
  const walk = (statements: readonly ts.Statement[], path: string) => {
    for (const st of statements) {
      if (ts.isModuleDeclaration(st)) {
        const name = ts.isStringLiteral(st.name) ? st.name.text : st.name.getText(file);
        const inner = `${path}${name}.`;
        if (st.body && ts.isModuleBlock(st.body)) walk(st.body.statements, inner);
      } else if (ts.isInterfaceDeclaration(st)) {
        for (const m of st.members)
          out.push([
            `${path}${st.name.text}.${m.name ? m.name.getText(file) : "[]"}`,
            print(m, file),
          ]);
      } else if (!ts.isImportDeclaration(st)) out.push([`${path}${out.length}`, print(st, file)]);
    }
  };
  walk(file.statements, "");
  return out;
}

/** Where each package's tarball is unpacked: `<work>/node_modules/@paidia/<name>`. */
export function unpack(tarballs: string, work: string): Map<PackageId, string> {
  const dirs = new Map<PackageId, string>();
  for (const file of readdirSync(tarballs).sort()) {
    const id = packageOfTarball(file);
    if (id === undefined) continue;
    const dir = join(work, "node_modules", names[id]);
    mkdirSync(dir, { recursive: true });
    const r = spawnSync("tar", ["-xzf", join(tarballs, file), "-C", dir, "--strip-components=1"], {
      encoding: "utf8",
    });
    if (r.status !== 0) throw new Error(`tar ${file}: ${r.stderr}`);
    dirs.set(id, dir);
  }
  for (const p of PACKAGES)
    if (!dirs.has(p.id)) throw new Error(`no tarball of ${names[p.id]} in ${tarballs}`);
  return dirs;
}

interface Manifest {
  exports?: Record<string, unknown>;
  bin?: Record<string, string> | string;
}

/**
 * Every package's export map and bin, and the names of each typed subpath. `work` holds the
 * unpacked packages (`unpack`); what they import beyond each other (a framework's types, Node's)
 * resolves from a `node_modules` above it.
 */
export function packageSurfaces(
  work: string,
  dirs: ReadonlyMap<PackageId, string>,
): Map<string, Surface> {
  const options: ts.CompilerOptions = {
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    target: ts.ScriptTarget.ESNext,
    strict: true,
    skipLibCheck: true,
    noEmit: true,
    allowJs: false,
    resolveJsonModule: false,
  };
  const host = ts.createCompilerHost(options);
  const from = join(work, "index.ts");
  const surfaces = new Map<string, Surface>();
  const typed: { id: PackageId; subpath: string; file: string }[] = [];

  for (const p of PACKAGES) {
    const dir = dirs.get(p.id);
    if (dir === undefined) continue;
    const manifest = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as Manifest;
    const surface: Surface = new Map();
    surfaces.set(`${p.id}.txt`, surface);
    const bin =
      typeof manifest.bin === "string" ? { [names[p.id]]: manifest.bin } : (manifest.bin ?? {});
    for (const [name, target] of Object.entries(bin)) surface.set(`bin ${name}`, target);
    for (const [subpath, target] of Object.entries(manifest.exports ?? {})) {
      surface.set(`export ${subpath}`, JSON.stringify(target));
      const specifier = subpath === "." ? names[p.id] : `${names[p.id]}${subpath.slice(1)}`;
      const resolved = ts.resolveModuleName(specifier, from, options, host).resolvedModule;
      if (resolved?.extension === ".d.ts" || resolved?.extension === ".d.mts")
        typed.push({ id: p.id, subpath, file: resolved.resolvedFileName });
      else surface.set(`name ${subpath} *`, "no types");
    }
  }

  const program = ts.createProgram(
    typed.map((t) => t.file),
    options,
    host,
  );
  const checker = program.getTypeChecker();
  const roots = [...dirs].map(([id, dir]) => [id, `${realpathSync(dir)}/`] as const);
  const owner = (s: ts.Symbol): PackageId | undefined => {
    for (const d of s.declarations ?? []) {
      const file = d.getSourceFile().fileName;
      for (const [id, dir] of roots) if (file.startsWith(dir)) return id;
    }
    return undefined;
  };
  const queue: { symbol: ts.Symbol; via: string }[] = [];
  const seen = new Set<ts.Symbol>();
  // The values named only inside a computed type: followed, not recorded.
  const passed = new Set<ts.Symbol>();
  for (const t of typed) {
    const surface = surfaces.get(`${t.id}.txt`);
    const file = program.getSourceFile(t.file);
    if (surface === undefined || file === undefined) continue;
    const module = checker.getSymbolAtLocation(file);
    const exported = module === undefined ? [] : checker.getExportsOfModule(module);
    if (exported.length === 0)
      for (const [path, text] of augmentations(file))
        surface.set(`name ${t.subpath} ${path}`, text);
    // A subpath outside the semver guarantee is one line, with none of its names (D150): a
    // change there is no change of the guarantee.
    if (OUTSIDE_SEMVER.some((o) => o.id === t.id && o.subpath === t.subpath)) {
      surface.set(`subpath ${t.subpath}`, OUTSIDE);
      continue;
    }
    for (const s of exported) {
      const symbol = target(checker, s);
      const key = `name ${t.subpath} ${s.name}`;
      for (const [k, v] of symbolLines(checker, s, key)) surface.set(k, v);
      // A class that is exported as a type is no value of the package: no page can make one.
      if (symbol.flags & ts.SymbolFlags.Class && typeOnly(checker, s))
        surface.set(key, `type ${surface.get(key)}`);
      if (!seen.has(symbol))
        queue.push({ symbol, via: `${names[t.id]}${t.subpath.slice(1)} ${s.name}` });
      seen.add(symbol);
    }
  }
  // What the exports' types name but no export gives: `internal <Name>`, in the package that
  // declares it; a name two such declarations share also says which export reached it.
  const internal = new Map<PackageId, Map<string, { symbol: ts.Symbol; via: string }[]>>();
  const exportedSymbols = new Set(seen);
  for (let i = 0; i < queue.length; i++) {
    const { symbol, via } = queue[i] as { symbol: ts.Symbol; via: string };
    for (const { symbol: r, as, through } of referenced(checker, symbol.declarations ?? [])) {
      if (exportedSymbols.has(r) || !(r.flags & DECLARED)) continue;
      const id = owner(r);
      if (id === undefined) continue;
      if (!through && as !== r.name)
        surfaces.get(`${id}.txt`)?.set(`internal ${as}`, `import { ${r.name} as ${as} }`);
      if (seen.has(r)) continue;
      if (!passed.has(r)) queue.push({ symbol: r, via });
      if (through) {
        passed.add(r);
        continue;
      }
      seen.add(r);
      const byName = internal.get(id) ?? new Map<string, { symbol: ts.Symbol; via: string }[]>();
      internal.set(id, byName);
      byName.set(r.name, [...(byName.get(r.name) ?? []), { symbol: r, via }]);
    }
  }
  for (const [id, byName] of internal) {
    const surface = surfaces.get(`${id}.txt`);
    if (surface === undefined) continue;
    for (const [name, found] of byName)
      for (const f of found) {
        const key = found.length === 1 ? `internal ${name}` : `internal ${name} (${f.via})`;
        for (const [k, v] of symbolLines(checker, f.symbol, key)) surface.set(k, v);
      }
  }
  return surfaces;
}

interface Described {
  name: string;
  kind?: string;
  type?: { text: string };
  static?: boolean;
  privacy?: string;
}

interface ElementDeclaration {
  tagName?: string;
  attributes?: Described[];
  members?: Described[];
  events?: Described[];
  cssStates?: Described[];
  cssParts?: Described[];
  slots?: Described[];
  cssProperties?: Described[];
}

/** The attribute tables (`packages/data/attributes.ts`), by their names. */
const TABLES = {
  ATTRIBUTES,
  CONTROL_ATTRIBUTES,
  GLOBAL_CONTENT,
  OUTPUT_ATTRIBUTES,
  TABS_ATTRIBUTES,
};

/**
 * The elements, from the core's tarball, and the theme tokens, the catalogue's keys and the
 * attribute tables, from the sources the core is built from.
 */
export function coreData(core: string): Surface {
  const surface: Surface = new Map();
  const manifest = JSON.parse(
    readFileSync(join(core, "dist", "element", "custom-elements.json"), "utf8"),
  ) as { modules: { declarations?: ElementDeclaration[] }[] };
  for (const m of manifest.modules)
    for (const d of m.declarations ?? []) {
      if (d.tagName === undefined) continue;
      const parts = [
        ["attribute", d.attributes],
        ["member", d.members?.filter((x) => x.privacy !== "private")],
        ["event", d.events],
        ["state", d.cssStates],
        ["part", d.cssParts],
        ["slot", d.slots],
        ["css-property", d.cssProperties],
      ] as const;
      for (const [what, list] of parts)
        for (const x of list ?? []) {
          const value = [x.kind, x.static ? "static" : undefined, x.type?.text ?? ""]
            .filter((v) => v !== undefined)
            .join(" ");
          surface.set(`element ${d.tagName} ${what} ${x.name || "(default)"}`, oneLine(value));
        }
    }

  for (const token of THEMED) surface.set(`token --pg-${token}`, "themed");
  const english = JSON.parse(readFileSync(join(root, "locales", "en.json"), "utf8")) as object;
  for (const key of Object.keys(english)) surface.set(`catalogue ${key}`, "key");
  // Each row by the columns a user relies on; `live`, `property` and `option` are the shells' (D150).
  for (const [table, rows] of Object.entries(TABLES))
    for (const [name, row] of Object.entries(rows)) {
      const { type, values, content } = row as AttributeRow;
      surface.set(`attribute ${table} ${name}`, JSON.stringify({ type, values, content }));
    }
  return surface;
}

/** The whole surface of the tarballs in `tarballs`, by baseline file. */
export function surfaceOf(tarballs: string): Map<string, Surface> {
  // Below the repository's root, so a framework's types and Node's resolve from its node_modules.
  mkdirSync(join(root, ".cache"), { recursive: true });
  const work = mkdtempSync(join(root, ".cache", "api-surface-"));
  try {
    const dirs = unpack(tarballs, work);
    const surfaces = packageSurfaces(work, dirs);
    const core = dirs.get("core");
    if (core !== undefined) surfaces.set("core-data.txt", coreData(core));
    return surfaces;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/** The committed baseline. */
export function readGolden(dir = GOLDEN): Map<string, Surface> {
  const out = new Map<string, Surface>();
  if (!existsSync(dir)) return out;
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".txt")))
    out.set(f, parse(readFileSync(join(dir, f), "utf8")));
  return out;
}

export function writeGolden(surfaces: ReadonlyMap<string, Surface>, dir = GOLDEN) {
  mkdirSync(dir, { recursive: true });
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".txt")))
    if (!surfaces.has(f)) rmSync(join(dir, f));
  for (const [f, s] of surfaces) writeFileSync(join(dir, f), render(s));
}

if (import.meta.main) {
  const [tarballArg] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  if (!tarballArg) {
    console.error("usage: api-surface.ts <tarballs-dir> [--update]");
    process.exit(2);
  }
  const surfaces = surfaceOf(resolve(tarballArg));
  if (process.argv.includes("--update")) {
    writeGolden(surfaces);
    console.log(`api-surface: wrote ${surfaces.size} files to ${GOLDEN}`);
  } else {
    const text = report(diff(readGolden(), surfaces));
    if (text !== "") {
      console.error(text);
      console.error(
        "api-surface: the public surface differs from packages/build/api-golden/; if that is meant, run with --update and read the diff",
      );
      process.exit(1);
    }
    console.log("api-surface: the public surface equals the baseline");
  }
}
