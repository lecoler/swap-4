import { describe, expect, it } from 'vitest';
import {
  formatRecordAmount,
  formatRecordPoints,
  formatRecordRank,
  maxTransactionRecordPage,
  toTransactionRecordRows,
} from '../../src/shared/transaction-records/model';
import type { RemoteTransactionRecord } from '../../src/shared/transaction-records/types';

describe('transaction records model', () => {
  it('expands each remote record into ordered output and input rows', () => {
    const records = [
      {
        hash: '0xrepeat',
        time: '2026-07-13 12:00:00',
        outSymbol: 'BNB',
        outQuantity: '1.25',
        inSymbol: 'USDT',
        inQuantity: '750.50',
      },
      {
        hash: '0xrepeat',
        time: '2026-07-13 12:01:00',
        outSymbol: 'ETH',
        outQuantity: '0.5',
        inSymbol: 'BNB',
        inQuantity: '2',
      },
    ] satisfies RemoteTransactionRecord[];

    expect(toTransactionRecordRows(records)).toEqual([
      {
        id: '0xrepeat:in:0',
        dateTime: '2026-07-13 12:00:00',
        symbol: 'BNB',
        amount: '1.25',
        direction: 'in',
      },
      {
        id: '0xrepeat:out:0',
        dateTime: '2026-07-13 12:00:00',
        symbol: 'USDT',
        amount: '750.50',
        direction: 'out',
      },
      {
        id: '0xrepeat:in:1',
        dateTime: '2026-07-13 12:01:00',
        symbol: 'ETH',
        amount: '0.5',
        direction: 'in',
      },
      {
        id: '0xrepeat:out:1',
        dateTime: '2026-07-13 12:01:00',
        symbol: 'BNB',
        amount: '2',
        direction: 'out',
      },
    ]);
  });

  it.each([
    [154000, '154K'],
    [1500000, '1.5M'],
    [1200000000, '1.2B'],
    [0.12345678, '0.123457'],
    [0, '0'],
    [0.00000001, '0'],
    [-154000, '154K'],
    ['-0.12345678', '0.123457'],
  ])('formats record amount %s as %s', (value, expected) => {
    expect(formatRecordAmount(value)).toBe(expected);
    expect(formatRecordAmount(value)).not.toMatch(/[eE][+-]?\d+/);
  });

  it.each([
    [999.999999, '999.999999'],
    [999.9999999, '1K'],
    [1000, '1K'],
    [999999, '999.999K'],
    [999999.9999999, '1M'],
    [1000000, '1M'],
    [999999999, '999.999999M'],
    [999999999.9999999, '1B'],
    [1000000000, '1B'],
  ])('promotes rounded record amount %s across magnitude boundaries', (value, expected) => {
    const formatted = formatRecordAmount(value);

    expect(formatted).toBe(expected);
    expect(formatted).not.toMatch(/^1000[KM]$/);
  });

  it('expands scientific notation when formatting a large record amount', () => {
    const formatted = formatRecordAmount('1e30');

    expect(formatted).toBe('1000000000000000000000B');
    expect(formatted).not.toMatch(/[eE][+-]?\d+/);
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 'invalid'])(
    'formats invalid record amount %s as a placeholder',
    (value) => {
      expect(formatRecordAmount(value)).toBe('--');
    },
  );

  it.each([
    ['16435.316100', '16435.3161'],
    [-16435.3161, '16435.3161'],
    [0, '0'],
    [0.00000001, '0'],
  ])('formats record points %s as %s without magnitude suffixes', (value, expected) => {
    expect(formatRecordPoints(value)).toBe(expected);
    expect(formatRecordPoints(value)).not.toMatch(/[KMB]|[eE][+-]?\d+/);
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 'invalid'])(
    'formats invalid record points %s as a placeholder',
    (value) => {
      expect(formatRecordPoints(value)).toBe('--');
    },
  );

  it('expands scientific notation when formatting record points', () => {
    const formatted = formatRecordPoints('1.25e21');

    expect(formatted).toBe('1250000000000000000000');
    expect(formatted).not.toMatch(/[eE][+-]?\d+/);
  });

  it.each([
    ['9007199254740993', '9007199254740993'],
    ['9007199254740993.125', '9007199254740993.125'],
  ])('preserves record points precision for large decimal text: %s', (value, expected) => {
    expect(formatRecordPoints(value)).toBe(expected);
  });

  it.each([
    ['9007199254740993.1234567', '9007199254740993.123457'],
    ['9007199254740993.9999999', '9007199254740994'],
  ])('rounds large record points text to six decimal places: %s', (value, expected) => {
    expect(formatRecordPoints(value)).toBe(expected);
  });

  it('truncates a finite record rank to an integer', () => {
    expect(formatRecordRank(149723.9)).toBe('149723');
    expect(formatRecordRank('42.9')).toBe('42');
  });

  it('preserves integer precision when formatting decimal record rank text', () => {
    expect(formatRecordRank('9007199254740993')).toBe('9007199254740993');
    expect(formatRecordRank('9007199254740993.987')).toBe('9007199254740993');
  });

  it('expands scientific record rank text before truncating it', () => {
    expect(formatRecordRank('9.007199254740993e15')).toBe('9007199254740993');
  });

  it.each([
    ['1.e2', '100'],
    ['10.e-1', '1'],
  ])('expands scientific record rank text with a trailing decimal point: %s', (value, expected) => {
    expect(formatRecordRank(value)).toBe(expected);
  });

  it.each([
    ['1e-1000000000', '0'],
    ['1e1000000000', '--'],
  ])('bounds scientific record rank expansion for %s', (value, expected) => {
    expect(formatRecordRank(value)).toBe(expected);
  });

  it('formats negative record ranks as absolute integers', () => {
    expect(formatRecordRank(-42.9)).toBe('42');
    expect(formatRecordRank('-9007199254740993.987')).toBe('9007199254740993');
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 'invalid'])(
    'formats invalid record rank %s as a placeholder',
    (value) => {
      expect(formatRecordRank(value)).toBe('--');
    },
  );

  it.each([
    [0, 1],
    [10, 1],
    [11, 2],
    [-1, 1],
  ])('calculates %s records as %s page(s)', (total, expected) => {
    expect(maxTransactionRecordPage(total)).toBe(expected);
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
    'returns one page for non-finite total %s',
    (total) => {
      expect(maxTransactionRecordPage(total)).toBe(1);
    },
  );
});
