import { TRANSACTION_RECORDS_PAGE_SIZE } from './client';
import type {
  RemoteTransactionRecord,
  TransactionRecordRowView,
} from './types';

type NumericText = number | string;

function readFiniteNumber(value: NumericText): number | undefined {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function expandScientificNotation(value: string): string {
  const match = /^(-?)(\d+)(?:\.(\d+))?e([+-]?\d+)$/i.exec(value);
  if (!match) return value;

  const [, sign, whole, fraction = '', exponentText] = match;
  const digits = `${whole}${fraction}`;
  const decimalIndex = whole.length + Number(exponentText);

  if (decimalIndex <= 0) {
    return `${sign}0.${'0'.repeat(-decimalIndex)}${digits}`;
  }
  if (decimalIndex >= digits.length) {
    return `${sign}${digits}${'0'.repeat(decimalIndex - digits.length)}`;
  }
  return `${sign}${digits.slice(0, decimalIndex)}.${digits.slice(decimalIndex)}`;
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
  return records.flatMap<TransactionRecordRowView>((record, index) => [
    {
      id: `${record.hash}:in:${index}`,
      dateTime: record.time,
      symbol: record.outSymbol,
      amount: record.outQuantity,
      direction: 'in',
    },
    {
      id: `${record.hash}:out:${index}`,
      dateTime: record.time,
      symbol: record.inSymbol,
      amount: record.inQuantity,
      direction: 'out',
    },
  ]);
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
  const parsed = readFiniteNumber(value);
  return parsed === undefined ? '--' : formatDecimal(Math.abs(parsed));
}

export function formatRecordRank(value: NumericText): string {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) return '--';

    const unsigned = trimmed.replace(/^[+-]/, '');
    if (/^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(unsigned)) {
      const normalized = unsigned.startsWith('.') ? `0${unsigned}` : unsigned;
      const expanded = expandScientificNotation(normalized);
      const integer = expanded.split('.')[0] ?? '0';
      return integer.replace(/^0+(?=\d)/, '') || '0';
    }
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
