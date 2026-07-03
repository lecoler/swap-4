import { describe, expect, it } from 'vitest';
import { SOLANA_RISK_CHECK_DEFINITIONS } from '../../src/ecosystems/solana/domains/risk';
import { solanaRiskFixedRows } from '../../src/ecosystems/solana/components/solana-ui-adapters';

describe('solana risk ui adapters', () => {
  it('adds tooltip descriptions to every fixed Solana risk row', () => {
    const rows = solanaRiskFixedRows();

    expect(rows).toHaveLength(SOLANA_RISK_CHECK_DEFINITIONS.length);
    for (const row of rows) {
      expect(row.description).toBeTruthy();
      expect(row.description).not.toBe(row.label);
    }
    expect(rows.find((row) => row.id === 'externalProgram')?.description).toContain('外部程序');
    expect(rows.find((row) => row.id === 'delegateExtension')?.description).toContain('转移或销毁');
  });
});
