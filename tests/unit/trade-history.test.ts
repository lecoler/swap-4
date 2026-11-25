import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearTradeHistory,
  readTradeHistory,
  saveTradeRecord,
  tradeHistoryKey,
  type TradeRecord,
} from '../../src/ecosystems/evm/domains/history/trade-history';

const record: TradeRecord = {
  id: 'tx_1',
  chainId: 56,
  wallet: '0x1111111111111111111111111111111111111111',
  status: 'submitted',
  tokenInSymbol: 'BNB',
  tokenOutSymbol: 'USDT',
  amountIn: '1',
  amountOut: '300',
  routeLabel: 'PancakeSwap V3',
  txHash: '0x2222222222222222222222222222222222222222222222222222222222222222',
  riskSeverity: 'low',
  createdAt: 1000,
};

describe('trade history storage', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('builds a chain and wallet scoped storage key', () => {
    expect(tradeHistoryKey(56, '0xABCDEFabcdefABCDEFabcdefABCDEFabcdefABCD')).toBe(
      'w:tx-history:56:0xabcdefabcdefabcdefabcdefabcdefabcdefabcd',
    );
  });

  it('prepends newest records and reads them safely', () => {
    saveTradeRecord(record);
    saveTradeRecord({ ...record, id: 'tx_2', createdAt: 2000 });

    expect(readTradeHistory(56, record.wallet).map((item) => item.id)).toEqual(['tx_2', 'tx_1']);
  });

  it('keeps submitted transactions usable when browser storage access is blocked', () => {
    const storage = vi.spyOn(globalThis, 'localStorage', 'get').mockImplementation(() => {
      throw new DOMException('Storage access denied', 'SecurityError');
    });
    try {
      expect(saveTradeRecord(record)).toEqual([record]);
      expect(readTradeHistory(56, record.wallet)).toEqual([]);
    } finally {
      storage.mockRestore();
    }
  });

  it('stores generic chain action records without swap amounts', () => {
    saveTradeRecord({
      id: 'collect_1',
      chainId: 56,
      wallet: record.wallet,
      status: 'submitted',
      type: 'collect-yield',
      title: '领取收益',
      txHash: record.txHash,
      createdAt: 3000,
    });

    expect(readTradeHistory(56, record.wallet)[0]).toMatchObject({
      id: 'collect_1',
      type: 'collect-yield',
      title: '领取收益',
    });
  });

  it('stores a RouteFi batch id as a structured optional field', () => {
    saveTradeRecord({ ...record, type: 'batch', batchId: 'batch_1' });

    expect(readTradeHistory(56, record.wallet)[0]).toMatchObject({
      id: record.id,
      type: 'batch',
      batchId: 'batch_1',
      tokenInSymbol: 'BNB',
      tokenOutSymbol: 'USDT',
      amountIn: '1',
      amountOut: '300',
      routeLabel: 'PancakeSwap V3',
    });
  });

  it('updates an existing record status by id', () => {
    saveTradeRecord(record);
    saveTradeRecord({ ...record, status: 'success' });

    const history = readTradeHistory(56, record.wallet);
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({
      id: record.id,
      status: 'success',
    });
  });

  it('persists optional execution price data without requiring it on older records', () => {
    saveTradeRecord({
      ...record,
      status: 'success',
      executionPriceTokenSymbol: 'USDT',
      executionPriceSide: 'buy',
      executionPriceUsd: 0.998,
    });

    expect(readTradeHistory(56, record.wallet)[0]).toMatchObject({
      executionPriceTokenSymbol: 'USDT',
      executionPriceSide: 'buy',
      executionPriceUsd: 0.998,
    });
  });

  it('persists route protocols used to render internal pool icons', () => {
    saveTradeRecord({
      ...record,
      routeLabel: 'Internal Market',
      routeProtocols: ['FourMeme'],
    });

    expect(readTradeHistory(56, record.wallet)[0]).toMatchObject({
      routeLabel: 'Internal Market',
      routeProtocols: ['FourMeme'],
    });
  });

  it('limits records to 50 items', () => {
    for (let index = 0; index < 55; index += 1) {
      saveTradeRecord({ ...record, id: `tx_${index}`, createdAt: index });
    }

    const history = readTradeHistory(56, record.wallet);
    expect(history).toHaveLength(50);
    expect(history[0].id).toBe('tx_54');
  });

  it('clears only the selected chain and wallet history', () => {
    saveTradeRecord(record);
    saveTradeRecord({ ...record, chainId: 1, id: 'eth_tx' });

    clearTradeHistory(56, record.wallet);

    expect(readTradeHistory(56, record.wallet)).toEqual([]);
    expect(readTradeHistory(1, record.wallet)).toHaveLength(1);
  });
});
