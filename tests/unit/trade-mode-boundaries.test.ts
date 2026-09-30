import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';

const modeRoot = path.resolve('src/ecosystems/evm/features/swap/modes');

it('keeps market reading and legacy tax interpretation out of public details', () => {
  for (const relative of ['src/ecosystems/evm/components/QuoteDetails.tsx',
    'src/ecosystems/evm/features/swap/page/use-market-details.ts']) {
    const source = readFileSync(path.resolve(relative), 'utf8');
    expect(source, relative).not.toMatch(/loadBsc|fourmeme|openfour|resolveInternalTradeTax|InternalQuoteDetails|taxRateText/);
  }
  const page = readFileSync(path.resolve(modeRoot, '../page/SwapPage.tsx'), 'utf8');
  expect(page).not.toMatch(/resolveInternalTradeTax|currentInternalDetails|internalDetailsState/);
  expect(page).toContain('taxes={marketTaxes}');
});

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

it('keeps protocol decoding and configuration out of the advanced route view', () => {
  const source = readFileSync(path.resolve('src/ecosystems/evm/components/OnchainAdvancedRouteDialog.tsx'), 'utf8');
  expect(source).not.toMatch(/domains\/(?:routefi|unified|swap-aggregator)|decodeAbi|adapterData|useEffect/);
  const page = readFileSync(path.resolve(modeRoot, '../page/SwapPage.tsx'), 'utf8');
  expect(page).not.toContain('getOnchainRouteFromQuoteResult');
  expect(page).toContain('preview?.route?.advancedDetails');
});

it('keeps new engine decisions in mode assembly rather than public page helpers', () => {
  for (const name of ['allowance-preload-runtime.ts', 'selection-orchestrator-runtime.ts', 'use-handler-tax-effect.ts',
    'swap-display-helpers.ts', 'swap-onchain-submit-runtime.ts', 'onchain-submit-tracking-runtime.ts']) {
    const source = readFileSync(path.resolve(modeRoot, '../page', name), 'utf8');
    expect(source, name).not.toMatch(/swap-aggregator|isAggregatorChain|getAggregatorDeployment|getKnownAggregatorDeployment/);
  }
  for (const name of readdirSync(modeRoot).filter((name) => /\.tsx?$/.test(name))) {
    const source = readFileSync(path.join(modeRoot, name), 'utf8');
    expect(source, name).not.toMatch(/(?:from\s*|import\s*\()\s*['"][^'"]*\/page\//);
  }
});
