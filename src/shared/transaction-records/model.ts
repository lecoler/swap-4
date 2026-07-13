import { TRANSACTION_RECORDS_PAGE_SIZE } from './client';
import type {
  RemoteTransactionRecord,
  TransactionRecordAmountView,
  TransactionRecordRowView,
} from './types';

type NumericText = number | string;

const MAX_DECIMAL_OUTPUT_DIGITS = 400;

interface DecimalParts {
  digits: string;
  decimalIndex: number;
}

function readFiniteNumber(value: NumericText): number | undefined {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function expandScientificNotation(value: string): string {
  const match = /^(-?)(\d+)(?:\.(\d*))?e([+-]?\d+)$/i.exec(value);
  if (!match) return value;

  const [, sign, whole, fraction = '', exponentText] = match;
  const digits = `${whole}${fraction}`;
  const decimalIndex = whole.length + Number(exponentText);

  if (decimalIndex <= 0) {
    if (-decimalIndex > MAX_DECIMAL_OUTPUT_DIGITS) return '0';
    return `${sign}0.${'0'.repeat(-decimalIndex)}${digits}`;
  }
  if (decimalIndex >= digits.length) {
    if (decimalIndex > MAX_DECIMAL_OUTPUT_DIGITS) return '--';
    return `${sign}${digits}${'0'.repeat(decimalIndex - digits.length)}`;
  }
  return `${sign}${digits.slice(0, decimalIndex)}.${digits.slice(decimalIndex)}`;
}

function parseFiniteDecimalText(value: string): DecimalParts | undefined {
  const trimmed = value.trim();
  if (!Number.isFinite(Number(trimmed))) return undefined;

  const match = /^[+-]?(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:e([+-]?\d+))?$/i.exec(trimmed);
  if (!match) return undefined;

  const [, wholeMatch, fractionMatch, leadingFraction = '', exponentText = '0'] = match;
  const whole = wholeMatch ?? '0';
  return {
    digits: `${whole}${fractionMatch ?? leadingFraction}`,
    decimalIndex: whole.length + Number(exponentText),
  };
}

function formatDecimalText(value: string): string | undefined {
  const parts = parseFiniteDecimalText(value);
  if (!parts) return undefined;

  const { digits, decimalIndex } = parts;
  if (decimalIndex > MAX_DECIMAL_OUTPUT_DIGITS) return undefined;
  if (decimalIndex < -6) return '0';

  const integer = decimalIndex <= 0
    ? '0'
    : `${digits.slice(0, decimalIndex)}${'0'.repeat(Math.max(0, decimalIndex - digits.length))}`;
  const fraction = decimalIndex <= 0
    ? `${'0'.repeat(-decimalIndex)}${digits}`
    : digits.slice(decimalIndex);
  const retainedFraction = fraction.slice(0, 6).padEnd(6, '0');
  const shouldRoundUp = (fraction[6] ?? '0') >= '5';
  const scaled = BigInt(`${integer}${retainedFraction}`) + (shouldRoundUp ? 1n : 0n);
  const fixedDigits = scaled.toString().padStart(7, '0');
  const roundedInteger = fixedDigits.slice(0, -6).replace(/^0+(?=\d)/, '');
  const roundedFraction = fixedDigits.slice(-6).replace(/0+$/, '');
  return roundedFraction ? `${roundedInteger}.${roundedFraction}` : roundedInteger;
}

function formatIntegerText(value: string): string | undefined {
  const parts = parseFiniteDecimalText(value);
  if (!parts) return undefined;

  const { digits, decimalIndex } = parts;
  if (decimalIndex <= 0) return '0';
  if (decimalIndex > MAX_DECIMAL_OUTPUT_DIGITS) return undefined;
  const integer = `${digits.slice(0, decimalIndex)}${'0'.repeat(Math.max(0, decimalIndex - digits.length))}`;
  return integer.replace(/^0+(?=\d)/, '') || '0';
}

function trimFraction(value: string): string {
  return value.includes('.') ? value.replace(/0+$/, '').replace(/\.$/, '') : value;
}

function formatDecimal(value: number): string {
  return trimFraction(expandScientificNotation(value.toFixed(6)));
}

export function toTransactionRecordRows(
  records: readonly RemoteTransactionRecord[],
): TransactionRecordRowView[] {
  const rowsByTimestamp = new Map<string, TransactionRecordRowView>();

  records.forEach((record, index) => {
    let row = rowsByTimestamp.get(record.time);
    if (!row) {
      row = {
        id: `${index}:${record.time}`,
        dateTime: record.time,
        amounts: [],
      };
      rowsByTimestamp.set(record.time, row);
    }

    const sent: TransactionRecordAmountView = {
      id: `${record.hash}:${index}:out`,
      symbol: record.inSymbol,
      amount: record.inQuantity,
      direction: 'out',
    };
    const received: TransactionRecordAmountView = {
      id: `${record.hash}:${index}:in`,
      symbol: record.outSymbol,
      amount: record.outQuantity,
      direction: 'in',
    };
    row.amounts.push(received, sent);
  });

  rowsByTimestamp.forEach((row) => row.amounts.reverse());
  return [...rowsByTimestamp.values()];
}

export function formatRecordAmount(value: NumericText): string {
  const parsed = readFiniteNumber(value);
  if (parsed === undefined) return '--';

  const amount = Math.abs(parsed);
  if (amount >= 1_000_000_000) return `${formatDecimal(amount / 1_000_000_000)}B`;
  if (amount >= 1_000_000) {
    const millions = formatDecimal(amount / 1_000_000);
    return millions === '1000' ? '1B' : `${millions}M`;
  }
  if (amount >= 1_000) {
    const thousands = formatDecimal(amount / 1_000);
    return thousands === '1000' ? '1M' : `${thousands}K`;
  }
  const plainAmount = formatDecimal(amount);
  return plainAmount === '1000' ? '1K' : plainAmount;
}

export function formatRecordPoints(value: NumericText): string {
  if (typeof value === 'string') return formatDecimalText(value) ?? '--';
  const parsed = readFiniteNumber(value);
  return parsed === undefined ? '--' : formatDecimal(Math.abs(parsed));
}

export function formatRecordRank(value: NumericText): string {
  if (typeof value === 'string') {
    return formatIntegerText(value) ?? '--';
  }

  const parsed = readFiniteNumber(value);
  if (parsed === undefined) return '--';
  return expandScientificNotation(String(Math.trunc(Math.abs(parsed))));
}

export function maxTransactionRecordPage(total: number): number {
  if (!Number.isFinite(total)) return 1;
  return Math.max(
    1,
    Math.ceil(Math.max(0, total) / TRANSACTION_RECORDS_PAGE_SIZE),
  );
}
