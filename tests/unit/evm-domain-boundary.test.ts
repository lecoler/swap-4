import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { expect, it } from 'vitest';

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(directory, entry.name);
    return entry.isDirectory() ? sourceFiles(file) : /\.tsx?$/.test(file) ? [file] : [];
  });
}

it('keeps EVM domain modules independent of feature and page implementations', () => {
  const root = path.resolve('src/ecosystems/evm');
  const violations: string[] = [];
  for (const file of sourceFiles(path.join(root, 'domains'))) {
    const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
    const visit = (node: ts.Node): void => {
      // Includes dynamic imports and type imports: moving a page must not break a domain.
      if (ts.isStringLiteral(node) && node.text.startsWith('.')) {
        const target = path.relative(root, path.resolve(path.dirname(file), node.text)).replace(/\\/g, '/');
        if (/^(features|pages)\//.test(target)) violations.push(`${path.relative(root, file)} -> ${target}`);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  expect(violations).toEqual([]);
});
