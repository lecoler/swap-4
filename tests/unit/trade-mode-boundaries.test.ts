import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';

const modeRoot = path.resolve('src/ecosystems/evm/features/swap/modes');

it('keeps mode implementations independent of private page state and other modes', () => {
  for (const mode of ['unified', 'routefi', 'swap-aggregator']) {
    for (const name of readdirSync(path.join(modeRoot, mode))) {
      if (!/\.tsx?$/.test(name)) continue;
      const source = readFileSync(path.join(modeRoot, mode, name), 'utf8');
      const imports = [...source.matchAll(/(?:from\s*|import\s*\()\s*['"]([^'"]+)['"]/g)].map((match) => match[1]);
      expect(imports.filter((specifier) => /\/page\/|\/modes\/(?:unified|routefi)\/|\.\.\/(?:unified|routefi)\//.test(specifier)), `${mode}/${name}`).toEqual([]);
    }
  }
  const page = readFileSync(path.resolve(modeRoot, '../page/SwapPage.tsx'), 'utf8');
  expect(page).not.toMatch(/isUnifiedV7RawQuote|buildUnifiedDynamicSlippageRequest|buildAccountAwareOutputRequest/);
});
