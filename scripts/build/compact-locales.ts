import ts from 'typescript';
import type { Plugin } from 'vite';
import { localeMessageKey } from '../../src/shared/i18n/message-key';

export function compactLocaleSource(source: string, filename: string, keys = new Map<string, string>()): string {
  const ast = ts.createSourceFile(filename, source, ts.ScriptTarget.Latest, true);
  const replacements: { start: number; end: number; text: string }[] = [];
  let dictionaries = 0;
  function visit(node: ts.Node): void {
    if (ts.isVariableDeclaration(node) && node.type?.getText(ast) === 'LocaleMessages') {
      if (!node.initializer || !ts.isObjectLiteralExpression(node.initializer)) {
        throw new Error(`Expected a literal locale dictionary: ${filename}`);
      }
      dictionaries++;
      for (const property of node.initializer.properties) {
        if (!ts.isPropertyAssignment(property) || !ts.isStringLiteral(property.name)
          || !ts.isStringLiteral(property.initializer)) {
          throw new Error(`Expected literal locale keys and messages: ${filename}`);
        }
        const key = property.name.text;
        const compact = localeMessageKey(key);
        const previous = keys.get(compact);
        if (previous !== undefined && previous !== key) {
          throw new Error(`Locale key collision between ${JSON.stringify(previous)} and ${JSON.stringify(key)}`);
        }
        keys.set(compact, key);
        replacements.push({ start: property.name.getStart(ast), end: property.name.end, text: JSON.stringify(compact) });
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(ast);
  if (dictionaries !== 1) throw new Error(`Expected one locale dictionary: ${filename}`);
  for (const replacement of replacements.sort((a, b) => b.start - a.start)) {
    source = source.slice(0, replacement.start) + replacement.text + source.slice(replacement.end);
  }
  return source;
}

export function createCompactLocalesPlugin(): Plugin {
  const keys = new Map<string, string>();
  return {
    name: 'w-compact-locales',
    apply: 'build',
    enforce: 'pre',
    buildStart() { keys.clear(); },
    transform(source, id) {
      if (!/\/src\/shared\/i18n\/locales\/[^/]+\.ts$/.test(id.replace(/\\/g, '/'))) return null;
      return { code: compactLocaleSource(source, id, keys), map: null };
    },
  };
}
