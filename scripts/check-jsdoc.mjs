#!/usr/bin/env node
/**
 * JSDoc audit: fails when a top-level declaration in `src/` (exported or not:
 * functions, classes, interfaces, type aliases, enums and exported constants)
 * has no JSDoc block, when a class member that is not private lacks one, or
 * when a file with declarations has no `@author` / `@since` / `@contact` header.
 *
 * Usage: `npm run docs:audit`
 *
 * @author Andres Gutierrez Velez
 * @since 31/12/2026
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';

const ROOT = new URL('..', import.meta.url).pathname;
const SRC = join(ROOT, 'src');
const problems = [];

/** Recursively lists `.ts` files. */
function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return walk(path);
    return entry.name.endsWith('.ts') ? [path] : [];
  });
}

/** Whether the node is preceded by a `/** … *\/` block. */
function hasJsDoc(node, source) {
  const ranges = ts.getLeadingCommentRanges(source.text, node.getFullStart()) ?? [];
  return ranges.some((range) => source.text.slice(range.pos, range.end).startsWith('/**'));
}

function nameOf(node) {
  return node.name && ts.isIdentifier(node.name) ? node.name.text : '(anonymous)';
}

function report(file, source, node, what) {
  const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
  problems.push(`${relative(ROOT, file)}:${line + 1}  ${what} "${nameOf(node)}" has no JSDoc`);
}

const isExported = (node) => (ts.getCombinedModifierFlags(node) & ts.ModifierFlags.Export) !== 0;

for (const file of walk(SRC)) {
  const text = readFileSync(file, 'utf8');
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  let declarations = 0;

  for (const statement of source.statements) {
    const kind = ts.isFunctionDeclaration(statement)
      ? 'function'
      : ts.isClassDeclaration(statement)
        ? 'class'
        : ts.isInterfaceDeclaration(statement)
          ? 'interface'
          : ts.isTypeAliasDeclaration(statement)
            ? 'type'
            : ts.isEnumDeclaration(statement)
              ? 'enum'
              : null;
    if (kind) {
      declarations++;
      if (!hasJsDoc(statement, source)) report(file, source, statement, kind);
    } else if (ts.isVariableStatement(statement) && isExported(statement)) {
      declarations++;
      if (!hasJsDoc(statement, source)) {
        report(file, source, statement.declarationList.declarations[0], 'exported constant');
      }
    }

    if (ts.isClassDeclaration(statement)) {
      for (const member of statement.members) {
        const isPrivate =
          (ts.getCombinedModifierFlags(member) & ts.ModifierFlags.Private) !== 0 ||
          (member.name && ts.isPrivateIdentifier(member.name));
        const documentable =
          ts.isMethodDeclaration(member) ||
          ts.isConstructorDeclaration(member) ||
          ts.isGetAccessorDeclaration(member) ||
          ts.isSetAccessorDeclaration(member);
        if (documentable && !isPrivate && !hasJsDoc(member, source)) {
          report(file, source, member, ts.isConstructorDeclaration(member) ? 'constructor' : 'method');
        }
      }
    }
  }

  if (declarations > 0) {
    for (const tag of ['@author', '@since', '@contact']) {
      if (!text.includes(tag)) problems.push(`${relative(ROOT, file)}  missing ${tag} header`);
    }
  }
}

if (problems.length > 0) {
  console.error(`JSDoc audit failed (${problems.length}):\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log('JSDoc audit passed: every declaration in src/ is documented and every file has its header.');
